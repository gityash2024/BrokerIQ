import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import type { Prisma, RentAgreement } from '@prisma/client';
import { formatINR, normalizeIndianPhone, type RentAgreementInput } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { MailService } from '../../core/mail/mail.service';
import type { RequestUser } from '../../common/decorators';
import { registerPdfFonts } from '../../common/pdf';

const ordinalMonths = (n: number) =>
  `${n} (${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] ?? n}) month${n === 1 ? '' : 's'}`;

/**
 * Community features: flatmate / room-share matching, draft 11-month rent agreement PDF,
 * and the move-in services directory (partners added by Super Admin).
 */
@Injectable()
export class CommunityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  // ------------------------------------------------------------------ rent agreement
  async listAgreements(userId: string) {
    const agreements = await this.prisma.rentAgreement.findMany({
      where: { createdById: userId },
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
      take: 50,
      include: { signatures: { select: { party: true, name: true, email: true, signedAt: true } } },
    });
    const viewed = new Set<string>();
    return agreements.map((agreement) => {
      const root = agreement.revisionRootId ?? agreement.id;
      const isLatest = !viewed.has(root);
      viewed.add(root);
      return { ...agreement, isLatest };
    });
  }

  detailAgreement(userId: string, id: string) {
    return this.requireAgreement(this.prisma, userId, id);
  }

  createAgreement(user: RequestUser, input: RentAgreementInput) {
    return this.prisma.$transaction(async (tx) => {
      const agreement = await tx.rentAgreement.create({ data: { ...input, createdById: user.id, organizationId: user.orgId ?? null } });
      await this.saveDraftPdf(tx, agreement);
      return { ...agreement, isLatest: true };
    });
  }

  createAgreementRevision(user: RequestUser, id: string, input: RentAgreementInput) {
    return this.prisma.$transaction(async (tx) => {
      const base = await this.requireAgreement(tx, user.id, id);
      await this.lockAgreement(tx, base);
      const latest = await this.latestAgreement(tx, base);
      if (latest.id !== id) throw new ConflictException('Open the latest version before revising this agreement');
      if (latest.signStatus === 'SIGNING') {
        await tx.rentAgreement.update({ where: { id }, data: { signStatus: 'SUPERSEDED' } });
        await tx.agreementSignature.updateMany({
          where: { agreementId: id, signedAt: null },
          data: { otpHash: null, otpExpiresAt: null, attempts: 0 },
        });
      }
      const draft = await tx.rentAgreement.create({
        data: {
          ...input,
          listingId: latest.listingId,
          createdById: user.id,
          organizationId: latest.organizationId,
          revisionRootId: latest.revisionRootId ?? latest.id,
          version: latest.version + 1,
        },
      });
      await this.saveDraftPdf(tx, draft);
      return { ...draft, isLatest: true };
    });
  }

  async lockAgreement(tx: Prisma.TransactionClient, agreement: Pick<RentAgreement, 'revisionRootId' | 'id'>) {
    const scope = 'rent-agreement:' + (agreement.revisionRootId ?? agreement.id);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope}))`;
  }

  async latestAgreement(tx: Prisma.TransactionClient, agreement: RentAgreement) {
    const id = agreement.revisionRootId ?? agreement.id;
    return tx.rentAgreement.findFirstOrThrow({
      where: { createdById: agreement.createdById, OR: [{ id }, { revisionRootId: id }] },
      orderBy: { version: 'desc' },
    });
  }

  private async requireAgreement(db: Prisma.TransactionClient, userId: string, id: string) {
    const agreement = await db.rentAgreement.findFirst({ where: { id, createdById: userId } });
    if (!agreement) throw new NotFoundException('Agreement not found');
    return agreement;
  }

  async saveDraftPdf(tx: Prisma.TransactionClient, agreement: RentAgreement) {
    const draft = await this.renderAgreement(agreement);
    return tx.rentAgreementPdf.create({ data: { agreementId: agreement.id, draft: Uint8Array.from(draft) } });
  }

  async agreementPdf(id: string, userId?: string): Promise<Buffer> {
    const agreement = userId ? await this.requireAgreement(this.prisma, userId, id) : await this.prisma.rentAgreement.findUnique({ where: { id } });
    if (!agreement) throw new NotFoundException('Agreement not found');
    const artifact = await this.prisma.rentAgreementPdf.findUnique({ where: { agreementId: id } });
    const bytes = artifact?.final ?? artifact?.draft;
    return bytes ? Buffer.from(bytes) : this.renderAgreement(agreement);
  }

  /** `appendix` adds pages at the end (e.g. the e-sign certificate). */
  renderAgreement(a: RentAgreement, appendix?: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
    const start = a.startDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const end = new Date(a.startDate);
    end.setMonth(end.getMonth() + a.months);
    end.setDate(end.getDate() - 1);
    const clauses = [
      `The Licensor hereby grants the Licensee leave and licence to occupy the premises at ${a.propertyAddress} ("the Premises")${a.furnishing ? `, ${a.furnishing.toLowerCase().replace('_', ' ')}` : ''}, for residential use only, for a period of ${ordinalMonths(a.months)} from ${start} to ${end.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.`,
      `The Licensee shall pay a monthly rent of ${formatINR(a.rent)} on or before the 5th day of each English calendar month.${a.maintenance ? ` Maintenance charges of ${formatINR(a.maintenance)} per month shall be paid by the Licensee.` : ''}`,
      `The Licensee has paid an interest-free refundable security deposit of ${formatINR(a.deposit)}, to be refunded at the end of the term after deducting any unpaid dues and costs of damage beyond normal wear and tear.`,
      a.lockInMonths > 0
        ? `There is a lock-in period of ${ordinalMonths(a.lockInMonths)}, during which neither party may terminate this agreement except for breach.`
        : null,
      `Either party may terminate this agreement by giving ${ordinalMonths(a.noticeMonths)} written notice to the other party.`,
      a.escalationPct > 0 ? `On renewal, the rent shall be increased by ${a.escalationPct}%.` : null,
      'Electricity, water and other utility charges shall be paid by the Licensee as per actual consumption.',
      'The Licensee shall not sublet, assign or part with possession of the Premises, and shall not carry out structural changes without the written consent of the Licensor.',
      'The Licensee shall keep the Premises in good condition and allow the Licensor to inspect them at reasonable times with prior notice.',
      'The Licensee shall comply with the rules of the society / building and shall not use the Premises for any illegal purpose.',
      'The Licensee has submitted identity proof and shall cooperate in tenant police verification as required by local law.',
      ...a.extraClauses.filter(Boolean),
    ].filter(Boolean) as string[];
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 56 });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.once('error', reject);
      registerPdfFonts(doc);
      doc.font('B').fontSize(16).text('LEAVE AND LICENCE (RENT) AGREEMENT', { align: 'center' });
      doc
        .moveDown(0.3)
        .font('R')
        .fontSize(9)
        .fillColor('#64748b')
        .text('DRAFT — to be printed on e-stamp paper of the applicable value and signed by both parties with two witnesses.', { align: 'center' });
      if (a.revisionRootId) doc.moveDown(0.3).text('Version ' + a.version, { align: 'center' });
      doc.moveDown().fillColor('#0f172a').fontSize(10.5);
      doc.text(
        `This agreement is made on ${a.createdAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })} at Gurugram, Haryana, between:`,
      );
      doc
        .moveDown(0.5)
        .font('B')
        .text(`${a.landlordName}`, { continued: true })
        .font('R')
        .text(
          `${a.landlordAddress ? `, residing at ${a.landlordAddress}` : ''}${a.landlordPhone ? ` (Ph: ${a.landlordPhone})` : ''}, hereinafter called the "Licensor"; and`,
        );
      doc
        .moveDown(0.5)
        .font('B')
        .text(`${a.tenantName}`, { continued: true })
        .font('R')
        .text(
          `${a.tenantAddress ? `, permanent address ${a.tenantAddress}` : ''}${a.tenantPhone ? ` (Ph: ${a.tenantPhone})` : ''}, hereinafter called the "Licensee".`,
        );
      doc.moveDown().font('B').text('Terms');
      doc.font('R');
      clauses.forEach((c, i) => doc.moveDown(0.4).text(`${i + 1}. ${c}`, { align: 'justify' }));
      doc.moveDown(2);
      const y = doc.y;
      doc.text('Licensor', 56, y).text('Licensee', 330, y);
      doc
        .moveDown(3)
        .text('Signature: ____________________', 56)
        .text('Signature: ____________________', 330, doc.y - 12);
      doc
        .moveDown(2)
        .text('Witness 1: ____________________', 56)
        .text('Witness 2: ____________________', 330, doc.y - 12);
      doc
        .moveDown(2)
        .fontSize(8)
        .fillColor('#94a3b8')
        .text('Generated with BrokerIQ. This is a template, not legal advice — consult a lawyer for your situation.', 56, doc.y, { align: 'center' });
      appendix?.(doc);
      doc.end();
    });
  }

  // ------------------------------------------------------------------ move-in services
  partners(category?: string, localityId?: string) {
    return this.prisma.servicePartner.findMany({
      where: {
        isActive: true,
        ...(category ? { category } : {}),
        ...(localityId ? { OR: [{ localityIds: { isEmpty: true } }, { localityIds: { has: localityId } }] } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, category: true, name: true, logoUrl: true, description: true, offer: true, website: true },
    });
  }

  async requestService(
    user: RequestUser,
    body: { partnerId: string; listingId?: string | null; name: string; phone: string; preferredDate?: Date | null; notes?: string | null },
  ) {
    const p = await this.prisma.servicePartner.findFirst({ where: { id: body.partnerId, isActive: true } });
    if (!p) throw new NotFoundException('Partner नहीं मिला');
    const phone = normalizeIndianPhone(body.phone) ?? body.phone;
    const r = await this.prisma.serviceRequest.create({
      data: {
        partnerId: p.id,
        userId: user.id,
        listingId: body.listingId ?? null,
        name: body.name,
        phone,
        preferredDate: body.preferredDate ?? null,
        notes: body.notes ?? null,
      },
    });
    if (p.email) {
      await this.mail
        .send({
          to: p.email,
          subject: `BrokerIQ: नया customer — ${body.name}`,
          html: `<p>BrokerIQ से नई request (${p.category}):</p><p><b>${body.name}</b><br/>📞 ${phone}${body.preferredDate ? `<br/>Date: ${body.preferredDate.toLocaleDateString('en-IN')}` : ''}${body.notes ? `<br/>${body.notes.replace(/</g, '&lt;')}` : ''}</p>`,
        })
        .catch(() => undefined);
    }
    const admins = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' }, select: { id: true } });
    await this.notifications.notify(
      admins.map((a) => a.id),
      { kind: 'SERVICE_REQUEST', title: `Move-in service request: ${p.name}`, body: `${body.name} · ${phone}`, link: '/admin/services', push: false },
    );
    return r;
  }
}
