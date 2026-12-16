import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { Prisma, type TenancyInspection } from '@prisma/client';
import type { InspectionInput } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../core/mail/mail.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { randomToken } from '../../common/utils';
import { pdfImage, pdfMoney, pdfTable, pdfText, renderPdf } from '../../common/pdf';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { EventsService } from '../../core/events/events.service';
import { env } from '../../config/env';
import { issueOtp, maskContact, otpRequestCode, samePhone, sendOtpOnWhatsApp, verifyOtp, type OtpState } from './otp';

type Party = 'LANDLORD' | 'TENANT';
type Disputes = Partial<Record<Party, { reason: string; at: string }>>;
const disputeState = (i: TenancyInspection) => (i.disputes as Disputes | null) ?? {};
const state = (i: TenancyInspection) => ({ ...i, otp: undefined, confirmMeta: undefined });
const confirmed = (i: TenancyInspection, p: Party) => (p === 'LANDLORD' ? i.landlordConfirmedAt : i.tenantConfirmedAt);
const context = (i: TenancyInspection, p: Party) => `insp:${i.id}:${p}${i.version > 1 ? `:${i.version}` : ''}`;
type Room = { name: string; items: { name: string; condition: string; note?: string | null }[] };
const web = () => env().PUBLIC_WEB_URL.replace(/\/$/, '');
const api = () => env().PUBLIC_API_URL.replace(/\/$/, '');
const KIND_LABEL = { MOVE_IN: 'Move-in', MOVE_OUT: 'Move-out' } as const;

const INSPECTION_INCLUDE = {
  tenancy: {
    include: {
      owner: { select: { name: true, email: true, phone: true } },
      listing: { select: { title: true, societyName: true, address: true, locality: { select: { name: true } } } },
      organization: { select: { name: true } },
    },
  },
} satisfies Prisma.TenancyInspectionInclude;
type LoadedInspection = Prisma.TenancyInspectionGetPayload<{ include: typeof INSPECTION_INCLUDE }>;

/** Move-in / move-out condition record with deposit settlement; landlord and tenant confirm by OTP. */
@Injectable()
export class InspectionService implements OnModuleInit {
  private readonly logger = new Logger(InspectionService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly wa: WhatsAppService,
    private readonly store: LocalStorageService,
    private readonly events: EventsService,
  ) {}

  onModuleInit() {
    this.events.on('whatsapp.otp_request', (p) => this.relayOtp(p));
  }

  private links(i: Pick<TenancyInspection, 'token'>) {
    return {
      url: `${web()}/i/${i.token}`,
      pdfUrl: `${api()}/api/public/inspections/${i.token}/pdf`,
    };
  }

  async list(orgId: string, tenancyId: string) {
    const t = await this.prisma.tenancy.findFirst({
      where: { id: tenancyId, organizationId: orgId },
      include: {
        inspections: { include: { revisions: { orderBy: { version: 'desc' }, select: { version: true, archivedAt: true } } } },
      },
    });
    if (!t) throw new NotFoundException('Lease नहीं मिला');
    return t.inspections.map((i) => ({ ...state(i), ...this.links(i) }));
  }

  async revision(orgId: string, tenancyId: string, inspectionId: string, version: number) {
    const record = await this.prisma.tenancyInspectionRevision.findFirst({
      where: { inspectionId, version, inspection: { tenancyId, organizationId: orgId } },
      select: { version: true, archivedAt: true, snapshot: true },
    });
    if (!record) throw new NotFoundException('Checklist version नहीं मिला');
    const snapshot = record.snapshot as Record<string, Prisma.JsonValue>;
    const { confirmMeta: _, ...details } = snapshot;
    return { ...record, snapshot: details };
  }

  async save(orgId: string, userId: string, tenancyId: string, input: InspectionInput) {
    const deductions = input.deductions ?? [];
    const deposit = input.depositAmount == null ? null : Math.round(input.depositAmount * 100);
    const deducted = deductions.reduce((total, item) => total + Math.round(item.amount * 100), 0);
    const refundAmount = input.kind === 'MOVE_OUT' && deposit != null ? Math.max(0, deposit - deducted) / 100 : null;
    const entry = await this.prisma.$transaction(async (tx) => {
      const lease = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Tenancy" WHERE id=${tenancyId} AND "organizationId"=${orgId} FOR UPDATE`;
      if (!lease.length) throw new NotFoundException('Lease नहीं मिला');
      await tx.$queryRaw`SELECT id FROM "TenancyInspection" WHERE "tenancyId"=${tenancyId} AND kind=${input.kind}::"InspectionKind" FOR UPDATE`;
      const where = { tenancyId_kind: { tenancyId, kind: input.kind } };
      const previous = await tx.tenancyInspection.findUnique({ where });
      if (input.version !== undefined && input.version !== (previous?.version ?? 0)) {
        throw new ConflictException('Checklist updated. Reload the current version before saving.');
      }
      const moveIn =
        input.kind === 'MOVE_OUT'
          ? await tx.tenancyInspection.findUnique({
              where: { tenancyId_kind: { tenancyId, kind: 'MOVE_IN' } },
              select: { rooms: true, meters: true, keys: true, createdAt: true, version: true },
            })
          : null;
      const data = {
        rooms: input.rooms as Prisma.InputJsonValue,
        ...(input.meters === undefined ? {} : { meters: input.meters === null ? Prisma.DbNull : input.meters }),
        keys: input.keys ?? null,
        photos: input.photos,
        notes: input.notes ?? null,
        depositAmount: deposit === null ? null : deposit / 100,
        deductions: deductions as Prisma.InputJsonValue,
        refundAmount,
        moveInSnapshot: moveIn ? (JSON.parse(JSON.stringify(moveIn)) as Prisma.InputJsonValue) : {},
      };
      if (!previous)
        return tx.tenancyInspection.create({
          data: { ...data, tenancyId, organizationId: orgId, kind: input.kind, token: randomToken(18), createdById: userId },
        });
      const snapshot = { ...state(previous), token: undefined, confirmMeta: previous.confirmMeta };
      await tx.tenancyInspectionRevision.create({
        data: { inspectionId: previous.id, version: previous.version, snapshot: JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue },
      });
      return tx.tenancyInspection.update({
        where,
        data: {
          ...data,
          version: { increment: 1 },
          createdById: userId,
          landlordConfirmedAt: null,
          tenantConfirmedAt: null,
          otp: {},
          disputes: Prisma.DbNull,
          confirmMeta: Prisma.DbNull,
        },
      });
    });
    return { ...state(entry), ...this.links(entry) };
  }

  private async load(token: string, db: Prisma.TransactionClient = this.prisma) {
    const i = await db.tenancyInspection.findUnique({ where: { token }, include: INSPECTION_INCLUDE });
    if (!i) throw new NotFoundException('Link गलत है');
    return i;
  }

  private async locked<T>(token: string, write: (tx: Prisma.TransactionClient, i: LoadedInspection) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "TenancyInspection" WHERE token=${token} FOR UPDATE`;
      return write(tx, await this.load(token, tx));
    });
  }

  private validateResponse(i: LoadedInspection, party: Party, version?: number) {
    if (version !== undefined && version !== i.version) throw new ConflictException('Checklist updated. Review its current version first.');
    if (confirmed(i, party) || disputeState(i)[party]) throw new BadRequestException('इस version का जवाब पहले दर्ज है');
  }

  private contact(i: LoadedInspection, party: Party) {
    const t = i.tenancy;
    return party === 'LANDLORD'
      ? { name: t.owner?.name ?? 'Landlord', email: t.owner?.email ?? null, phone: t.owner?.phone ?? null }
      : { name: t.tenantName, email: t.tenantEmail, phone: t.tenantPhone };
  }

  async view(token: string) {
    const i = await this.load(token);
    const t = i.tenancy;
    type Baseline = Pick<TenancyInspection, 'rooms' | 'meters' | 'keys' | 'createdAt' | 'version'>;
    const moveIn = i.kind === 'MOVE_OUT' ? (i.moveInSnapshot as Baseline | null) : null;
    const mask = (p: Party) => {
      const c = this.contact(i, p);
      return { name: c.name, reachableAt: c.email ? maskContact(c.email) : c.phone ? maskContact(c.phone) : null };
    };
    return {
      kind: i.kind,
      version: i.version,
      disputes: disputeState(i),
      property: [t.listing?.societyName, t.listing?.address, t.listing?.locality.name].filter(Boolean).join(', ') || t.listing?.title || '',
      firm: t.organization.name,
      landlord: mask('LANDLORD'),
      tenant: mask('TENANT'),
      rooms: i.rooms,
      meters: i.meters,
      keys: i.keys,
      photos: i.photos,
      notes: i.notes,
      depositAmount: i.depositAmount,
      deductions: i.deductions,
      refundAmount: i.refundAmount,
      landlordConfirmedAt: i.landlordConfirmedAt,
      tenantConfirmedAt: i.tenantConfirmedAt,
      updatedAt: i.updatedAt,
      moveIn: moveIn?.rooms ? moveIn : null,
      pdfUrl: this.links(i).pdfUrl,
    };
  }

  async requestOtp(token: string, party: Party, version?: number) {
    const { i, c, otp, text } = await this.issue(token, party, version);
    if (c.email) await this.mail.send({ to: c.email, subject: `OTP ${otp} — ${KIND_LABEL[i.kind]} checklist`, html: `<p>${text}</p>` });
    else await sendOtpOnWhatsApp(this.wa, i.organizationId, { name: c.name, phone: c.phone! }, { text, otp, code: otpRequestCode('insp', i.id, party) });
    return { sentTo: maskContact(c.email ?? c.phone!) };
  }

  private async issue(token: string, party: Party, version?: number, incomingPhone?: string) {
    return this.locked(token, async (tx, i) => {
      this.validateResponse(i, party, version);
      const c = this.contact(i, party);
      if (!c.email && !c.phone) throw new BadRequestException('इस व्यक्ति का email/phone broker के पास नहीं है');
      if (incomingPhone && (c.email || !samePhone(c.phone, incomingPhone))) throw new BadRequestException('Phone बदल गया है');
      const { otp, state } = issueOtp(context(i, party));
      const otps = { ...((i.otp as unknown as Record<string, OtpState>) ?? {}), [party]: state };
      await tx.tenancyInspection.update({ where: { id: i.id }, data: { otp: otps as unknown as Prisma.InputJsonValue } });
      const text = `${KIND_LABEL[i.kind]} checklist v${i.version} के जवाब के लिए OTP: ${otp} (10 मिनट). किसी को न बताएँ।`;
      return { i, c, otp, text };
    });
  }

  /** "BrokerIQ OTP <code>" from a party's own phone: reply with a fresh OTP inside the now-open 24h window. */
  async relayOtp(p: { orgId: string; phone: string; code: string }) {
    const pending = await this.prisma.tenancyInspection.findMany({
      where: { organizationId: p.orgId, OR: [{ landlordConfirmedAt: null }, { tenantConfirmedAt: null }] },
      include: INSPECTION_INCLUDE,
      orderBy: { updatedAt: 'desc' },
      take: 300,
    });
    for (const i of pending)
      for (const party of ['LANDLORD', 'TENANT'] as const) {
        if (confirmed(i, party) || disputeState(i)[party]) continue;
        const c = this.contact(i, party);
        if (c.email || !samePhone(c.phone, p.phone) || otpRequestCode('insp', i.id, party) !== p.code) continue;
        const issued = await this.issue(i.token, party, i.version, p.phone).catch(() => null);
        if (!issued) return;
        const { otp, text } = issued;
        await sendOtpOnWhatsApp(this.wa, p.orgId, { name: c.name, phone: c.phone! }, { text, otp, code: p.code }).catch((e) =>
          this.logger.warn(`OTP relay ${i.id}: ${(e as Error).message}`),
        );
        return;
      }
  }

  async respond(token: string, party: Party, otp: string, meta: { ip?: string; ua?: string }, version?: number, reason?: string) {
    const success = await this.locked(token, async (tx, i) => {
      this.validateResponse(i, party, version);
      const disputes = disputeState(i);
      if (!reason && Object.keys(disputes).length) throw new ConflictException('Broker को issue resolve करके नया version save करना होगा');
      const otps = (i.otp as unknown as Record<string, OtpState>) ?? {};
      const ok = verifyOtp(otps[party], context(i, party), otp);
      if (!ok) {
        otps[party].tries++;
        await tx.tenancyInspection.update({ where: { id: i.id }, data: { otp: otps as unknown as Prisma.InputJsonValue } });
        return false;
      }
      delete otps[party];
      const at = new Date();
      const confirmMeta = {
        ...((i.confirmMeta as Record<string, unknown>) ?? {}),
        [party]: { ip: meta.ip ?? null, ua: meta.ua?.slice(0, 200) ?? null, at: at.toISOString(), action: reason ? 'DISPUTED' : 'CONFIRMED' },
      };
      const response = reason
        ? { disputes: { ...disputes, [party]: { reason, at: at.toISOString() } } }
        : party === 'LANDLORD'
          ? { landlordConfirmedAt: at }
          : { tenantConfirmedAt: at };
      await tx.tenancyInspection.update({
        where: { id: i.id },
        data: {
          ...response,
          otp: otps as unknown as Prisma.InputJsonValue,
          confirmMeta: confirmMeta as Prisma.InputJsonValue,
        },
      });
      return true;
    });
    if (!success) throw new BadRequestException('OTP गलत है');
    return this.view(token);
  }

  async pdf(token: string) {
    const v = await this.view(token);
    const rooms = v.rooms as Room[];
    const before = (v.moveIn?.rooms as Room[] | undefined) ?? null;
    const cond = (rs: Room[] | null, room: string, item: string) => rs?.find((r) => r.name === room)?.items.find((x) => x.name === item)?.condition ?? '-';
    // Photos are the evidence in deposit disputes: print up to 24 of them, 3 per row.
    const photos = (await Promise.all(v.photos.slice(0, 24).map((u) => pdfImage(this.store, u, 480, 360)))).filter((b): b is Buffer => !!b);
    return renderPdf((doc) => {
      doc.font('B').fontSize(16).fillColor('#0f172a').text(`${KIND_LABEL[v.kind]} inspection · v${v.version}`, { align: 'center' });
      doc.moveDown(0.3).font('R').fontSize(9).fillColor('#64748b').text(pdfText(v.property), { align: 'center' });
      doc.moveDown(0.8).fillColor('#0f172a').fontSize(10);
      doc.text(`Landlord: ${pdfText(v.landlord.name)}    Tenant: ${pdfText(v.tenant.name)}    Recorded by: ${pdfText(v.firm)}`);
      doc.moveDown(0.6);
      for (const r of rooms) {
        doc.font('B').fontSize(11).text(pdfText(r.name));
        doc.moveDown(0.2);
        pdfTable(
          doc,
          before ? ['Item', 'At move-in', 'Now', 'Note'] : ['Item', 'Condition', 'Note'],
          r.items.map((x) =>
            before ? [pdfText(x.name), cond(before, r.name, x.name), x.condition, pdfText(x.note)] : [pdfText(x.name), x.condition, pdfText(x.note)],
          ),
          before ? [2, 1, 1, 3] : [2, 1, 3],
        );
      }
      const m = (v.meters ?? {}) as Record<string, string>;
      const mi = (v.moveIn?.meters ?? {}) as Record<string, string>;
      if (Object.keys(m).length) {
        doc.font('B').fontSize(11).text('Meter readings');
        pdfTable(
          doc,
          before ? ['Meter', 'At move-in', 'Now'] : ['Meter', 'Reading'],
          Object.entries(m).map(([k, val]) => (before ? [k, mi[k] ?? '-', val] : [k, val])),
        );
      }
      if (v.keys != null)
        doc
          .font('R')
          .fontSize(10)
          .text(`Keys handed over: ${v.keys}${v.moveIn?.keys != null ? ` (at move-in: ${v.moveIn.keys})` : ''}`);
      if (v.notes) doc.moveDown(0.3).text(`Notes: ${pdfText(v.notes)}`);
      for (const [party, dispute] of Object.entries(v.disputes)) {
        doc.moveDown(0.3).text(`${party === 'LANDLORD' ? 'Landlord' : 'Tenant'} disputed: ${pdfText(dispute.reason)}`);
      }
      if (v.kind === 'MOVE_OUT' && v.depositAmount != null) {
        doc.moveDown(0.6).font('B').fontSize(11).text('Deposit settlement');
        const ded = (v.deductions ?? []) as { reason: string; amount: number }[];
        pdfTable(
          doc,
          ['', 'Amount'],
          [
            ['Security deposit', pdfMoney(v.depositAmount)],
            ...ded.map((d) => [`Less: ${pdfText(d.reason)}`, pdfMoney(d.amount)]),
            ['Refund to tenant', pdfMoney(v.refundAmount)],
          ],
          [3, 1],
        );
      }
      if (photos.length) {
        doc.moveDown(0.6).font('B').fontSize(11).fillColor('#0f172a').text(`Photos (${v.photos.length})`);
        const left = doc.page.margins.left;
        const gap = 8;
        const w = (doc.page.width - left - doc.page.margins.right - gap * 2) / 3;
        const h = w * 0.75;
        photos.forEach((b, i) => {
          if (i % 3 === 0) {
            if (i > 0) doc.y += h + gap;
            if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
          }
          doc.image(b, left + (i % 3) * (w + gap), doc.y, { width: w, height: h });
        });
        doc.y += h + gap;
        doc.x = left;
        if (v.photos.length > photos.length) doc.font('R').fontSize(9).fillColor('#475569').text('More photos on the online link.');
      }
      doc.moveDown(0.8).font('B').fontSize(10).fillColor('#0f172a').text('Confirmations (OTP verified)');
      const conf = (label: string, at: Date | null) =>
        doc.font('R').text(`${label}: ${at ? new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'pending'}`);
      conf(`Landlord (${pdfText(v.landlord.name)})`, v.landlordConfirmedAt);
      conf(`Tenant (${pdfText(v.tenant.name)})`, v.tenantConfirmedAt);
      doc
        .moveDown(1)
        .fontSize(7.5)
        .fillColor('#94a3b8')
        .text('Generated with BrokerIQ. Each confirmation was made with a one-time password sent to that party.');
    });
  }
}
