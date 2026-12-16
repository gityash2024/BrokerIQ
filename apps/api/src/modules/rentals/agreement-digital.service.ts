import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AgreementDigitalSigning, Prisma } from '@prisma/client';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { IntegrationFailedException } from '../../common/exceptions';
import { randomToken, sha256 } from '../../common/utils';
import { SettingsService } from '../../core/settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { CommunityService } from '../community/community.service';
import { EMSIGNER, EmSignerClient } from './emsigner.client';

const run = promisify(execFile);
const active = ['STARTING', 'SENT'];
const terminal = ['completed', 'recalled', 'declined'];
const show = (row: AgreementDigitalSigning) => ({
  provider: EMSIGNER,
  mode: row.mode,
  status: row.status,
  completedAt: row.completedAt,
  documentHash: row.signedPdfHash,
});

/** Verifies certificate-backed signatures and preserves the exact agreement that was sent. */
async function verifySignedPdf(draft: Uint8Array, signed: Buffer) {
  const failure = () => new IntegrationFailedException(EMSIGNER, 'The signed PDF could not be verified. The agreement remains pending.');
  const draftBytes = Buffer.from(draft);
  if (signed.length <= draftBytes.length || !signed.subarray(0, draftBytes.length).equals(draftBytes)) throw failure();
  const directory = await mkdtemp(join(tmpdir(), 'brokeriq-esign-'));
  try {
    const path = join(directory, 'agreement.pdf');
    await writeFile(path, signed, { mode: 0o600 });
    const { stdout } = await run('pdfsig', [path], { timeout: 12_000, maxBuffer: 32768, env: { ...process.env, LC_ALL: 'C' } });
    const signatures = stdout.split(/^Signature #\d+:\s*$/m).slice(1);
    const signers = signatures.map((item) => /^\s*- Signer Certificate (?:Common Name|Distinguished Name):\s*([^\r\n]+)/m.exec(item)?.[1]?.trim());
    const valid = signatures.every(
      (item) =>
        /Signature Validation:\s*Signature is Valid\./.test(item) &&
        /Certificate Validation:\s*Certificate is Trusted\./.test(item) &&
        /Hash Algorithm:\s*SHA(?:-)?(?:256|384|512)\b/.test(item),
    );
    if (
      signatures.length !== 2 ||
      !valid ||
      signers.some((name) => !name) ||
      new Set(signers).size !== 2 ||
      !/^\s*- Total document signed\s*$/m.test(signatures[1]!)
    )
      throw failure();
  } catch {
    throw failure();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

@Injectable()
export class AgreementDigitalService {
  constructor(
    private readonly db: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async available(userId: string) {
    const values = await this.settings.resolve(EMSIGNER);
    if (!values) return { available: false };
    const client = new EmSignerClient(values);
    if (client.mode === 'live') return { available: true };
    const actor = await this.db.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } });
    return { available: !!actor?.emailVerified && actor.email.toLowerCase() === this.sandboxActor(values) };
  }

  private sandboxActor(values: Record<string, unknown>) {
    return String(values.sandboxActorEmail || values.userName).toLowerCase();
  }

  private async provider() {
    const values = await this.settings.require(EMSIGNER);
    const client = new EmSignerClient(values);
    const hash = sha256(JSON.stringify([client.mode, values.appName, values.userName]));
    return { client, hash, sandboxActorEmail: this.sandboxActor(values) };
  }

  private async reconnect(row: AgreementDigitalSigning) {
    const { client, hash } = await this.provider();
    if (row.connectionHash !== hash) throw new ConflictException('Restore the emSigner account and mode used for this agreement.');
    return client.connect();
  }

  async start(community: CommunityService, userId: string, agreementId: string, emails: { landlordEmail: string; tenantEmail: string }) {
    const agreement = await community.detailAgreement(userId, agreementId);
    const existing = await this.db.agreementDigitalSigning.findUnique({ where: { agreementId } });
    if (existing) return show(existing);
    const { client, hash, sandboxActorEmail } = await this.provider();
    if (client.mode === 'sandbox') {
      const actor = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerified: true } });
      if (!actor.emailVerified || actor.email.toLowerCase() !== sandboxActorEmail)
        throw new ForbiddenException('Only the configured test user can start a sandbox signature request.');
    }
    const session = await client.connect();
    let signaturePage = 1;
    const submittedPdf = await community.renderAgreement(
      agreement,
      (doc) => {
        doc.addPage();
        signaturePage = doc.bufferedPageRange().count;
        doc.font('B').fontSize(15).text('Digital signature page');
        doc.moveDown().font('R').fontSize(10).text(`BrokerIQ agreement · Version ${agreement.version}`);
        doc.moveDown().text('Landlord', 56, 150).text('Tenant', 314, 150);
      },
      'digital',
    );
    const created = await this.db.$transaction(async (tx) => {
      await community.lockAgreement(tx, agreement);
      const current = await tx.rentAgreement.findUniqueOrThrow({ where: { id: agreementId } });
      const row = await tx.agreementDigitalSigning.findUnique({ where: { agreementId } });
      if (row) return { row, send: false };
      if ((await community.latestAgreement(tx, current)).id !== agreementId || current.signStatus !== 'DRAFT')
        throw new ConflictException('Use the latest unsigned draft to start digital signing.');
      const rowToSend = await tx.agreementDigitalSigning.create({
        data: {
          agreementId,
          reference: 'BIQ-' + randomToken(18),
          mode: client.mode,
          connectionHash: hash,
          landlordEmail: emails.landlordEmail,
          tenantEmail: emails.tenantEmail,
          submittedPdf: Uint8Array.from(submittedPdf),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: userId,
          organizationId: agreement.organizationId,
          action: 'agreement.digital.consent',
          entity: 'RentAgreement',
          entityId: agreementId,
          meta: { provider: EMSIGNER, mode: client.mode },
        },
      });
      return { row: rowToSend, send: true };
    });
    if (!created.send) return show(created.row);
    const result = await session.initiate(submittedPdf, created.row.reference, [emails.landlordEmail, emails.tenantEmail], signaturePage);
    await this.db.agreementDigitalSigning.updateMany({
      where: { agreementId, status: 'STARTING' },
      data: { status: 'SENT', workflowId: result.id },
    });
    return show(await this.db.agreementDigitalSigning.findUniqueOrThrow({ where: { agreementId } }));
  }

  async refresh(community: CommunityService, userId: string, agreementId: string) {
    const agreement = await community.detailAgreement(userId, agreementId);
    const row = await this.db.agreementDigitalSigning.findUnique({ where: { agreementId } });
    if (!row) throw new NotFoundException('Digital signature request not found');
    if (!active.includes(row.status)) return show(row);
    const session = await this.reconnect(row);
    const remote = await session.workflow(row.reference, row.workflowId ?? undefined);
    let pdf: Buffer | undefined;
    if (remote.status === 'completed') {
      pdf = await session.download(remote, remote.document);
      await verifySignedPdf(row.submittedPdf, pdf);
    }
    return this.db.$transaction(async (tx) => {
      await community.lockAgreement(tx, agreement);
      const current = await tx.agreementDigitalSigning.findUniqueOrThrow({ where: { agreementId } });
      if (!active.includes(current.status)) return show(current);
      if (pdf) {
        const now = new Date();
        const signedPdfHash = sha256(pdf);
        const final = Uint8Array.from(pdf);
        await tx.rentAgreementPdf.update({ where: { agreementId }, data: { final } });
        await tx.rentAgreement.update({
          where: { id: agreementId },
          data: { signStatus: 'SIGNED', signedAt: now, documentHash: sha256(row.submittedPdf), landlordEmail: row.landlordEmail, tenantEmail: row.tenantEmail },
        });
        await tx.auditLog.create({
          data: {
            actorId: userId,
            organizationId: agreement.organizationId,
            action: 'agreement.digital.complete',
            entity: 'RentAgreement',
            entityId: agreementId,
            meta: { provider: EMSIGNER, signedPdfHash, mode: row.mode },
          },
        });
        return show(
          await tx.agreementDigitalSigning.update({
            where: { agreementId },
            data: { status: 'COMPLETED', workflowId: remote.id, signedPdfHash, completedAt: now },
          }),
        );
      }
      const nextStatus = terminal.includes(remote.status) ? remote.status.toUpperCase() : 'SENT';
      return show(await tx.agreementDigitalSigning.update({ where: { agreementId }, data: { status: nextStatus, workflowId: remote.id } }));
    });
  }

  async recallForRevision(tx: Prisma.TransactionClient, agreementId: string) {
    const row = await tx.agreementDigitalSigning.findUnique({ where: { agreementId } });
    if (!row || !active.includes(row.status)) return;
    const session = await this.reconnect(row);
    const remote = await session.workflow(row.reference, row.workflowId ?? undefined);
    if (remote.status === 'completed') throw new ConflictException('Refresh the completed digital signatures before saving a new version.');
    if (remote.status !== 'recalled' && remote.status !== 'declined') await session.recall(remote);
    await tx.agreementDigitalSigning.update({ where: { agreementId }, data: { workflowId: remote.id, status: 'RECALLED' } });
    await tx.rentAgreement.update({ where: { id: agreementId }, data: { signStatus: 'SUPERSEDED' } });
  }
}
