import { DealDocumentsService } from '../leads/deal-documents.service';
import { ModulesService } from '../../core/features/modules.service';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { z } from 'zod';
import QRCode from 'qrcode';
import { InvoiceStatus, Prisma, type ClientInvoice, type Organization } from '@prisma/client';
import {
  formatINR,
  normalizeIndianPhone,
  hasDelegatedAccess,
  invoiceMoney,
  invoiceOutstanding,
  invoiceCommissionRecognized,
  type InvoicePaymentClaim,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../core/mail/mail.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { WhatsAppService, WhatsAppBillingException } from '../whatsapp/whatsapp.service';
import { randomToken, requireOrg } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { invoicePdfLanguage, renderInvoicePdf } from './invoice-pdf';
import { env } from '../../config/env';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { AppException, IntegrationNotConfiguredException, WhatsAppWindowClosedException } from '../../common/exceptions';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export interface InvoiceItem {
  description: string;
  amount: number;
}
export interface InvoiceInput {
  useLeadContactDefaults?: boolean;
  dealId?: string | null;
  leadId?: string | null;
  clientName: string;
  clientPhone?: string | null;
  clientEmail?: string | null;
  items: InvoiceItem[];
  gstPct?: number;
  dueDate?: Date | null;
  notes?: string | null;
}

const MAX_REMINDERS = 3;
const REMINDER_GAP_DAYS = 3;
const UPI_ID = /^[\w.-]{2,256}@[a-zA-Z][\w]{2,64}$/;

/** upi://pay link any UPI app opens with the amount prefilled (no gateway, money goes to the firm). */
export function upiLink(org: Pick<Organization, 'upiId' | 'upiName' | 'name'>, inv: Pick<ClientInvoice, 'total' | 'number'> & { paidAmount?: number }) {
  if (!org.upiId) return null;
  const p = new URLSearchParams({
    pa: org.upiId,
    pn: (org.upiName || org.name).slice(0, 50),
    am: invoiceOutstanding(inv.total, inv.paidAmount ?? 0).toFixed(2),
    cu: 'INR',
    tn: `Invoice ${inv.number}`,
  });
  return `upi://pay?${p.toString()}`;
}

/**
 * Brokerage invoices a firm raises on its clients. Payment happens directly to the firm's UPI
 * (link / QR on the invoice); the broker marks it paid — BrokerIQ never holds the money.
 */
@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly wa: WhatsAppService,
    private readonly store: LocalStorageService,
    private readonly documents: DealDocumentsService,
  ) {}

  publicLink(inv: Pick<ClientInvoice, 'publicToken'>) {
    return `${env().PUBLIC_WEB_URL.replace(/\/$/, '')}/pay/${inv.publicToken}`;
  }

  /** Financial amounts/status stay available; property-private artifacts require every historical scope. */
  private async invoicePrivacy(invoices: Pick<ClientInvoice, 'dealId'>[], user: RequestUser, db: Prisma.TransactionClient = this.prisma) {
    const ids = [...new Set(invoices.flatMap((inv) => (inv.dealId ? [inv.dealId] : [])))];
    const result = new Map<string, boolean>();
    if (!ids.length) return result;
    const deals = await db.deal.findMany({ where: { id: { in: ids }, organizationId: requireOrg(user) } });
    for (const row of await this.documents.presentDeals(deals, user, db)) result.set(row.id, 'privacyRestricted' in row && row.privacyRestricted === true);
    // A broken legacy relationship must not expose private text through an absent scope.
    for (const id of ids) if (!result.has(id)) result.set(id, true);
    return result;
  }
  private async restrictedInvoice(inv: Pick<ClientInvoice, 'dealId'>, user: RequestUser, db: Prisma.TransactionClient = this.prisma) {
    return inv.dealId ? (await this.invoicePrivacy([inv], user, db)).get(inv.dealId) === true : false;
  }
  private async requireInvoiceFull(inv: Pick<ClientInvoice, 'dealId'>, user: RequestUser, db: Prisma.TransactionClient = this.prisma) {
    if (await this.restrictedInvoice(inv, user, db))
      throw new ForbiddenException('Full property access is required for invoice contacts, evidence and sharing');
  }
  private safePaymentMode(mode: string | null) {
    return mode && ['UPI', 'CASH', 'BANK', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS', 'OTHER'].includes(mode.toUpperCase())
      ? mode.toUpperCase()
      : mode
        ? 'OTHER'
        : null;
  }
  private async presentInvoices<T extends ClientInvoice & { link?: string }>(invoices: T[], user: RequestUser, db: Prisma.TransactionClient = this.prisma) {
    const privacy = await this.invoicePrivacy(invoices, user, db);
    return invoices.map((inv) => {
      if (!inv.dealId || !privacy.get(inv.dealId)) return this.withBalance(inv);
      const { publicToken: _token, link: _link, ...visible } = inv;
      return {
        ...this.withBalance(visible),
        clientName: 'Client',
        clientPhone: null,
        clientEmail: null,
        notes: null,
        paidRef: null,
        paidMode: this.safePaymentMode(inv.paidMode),
        items: Array.isArray(inv.items) ? inv.items.map((item) => ({ description: 'Brokerage', amount: (item as { amount: unknown }).amount })) : [],
        privacyRestricted: true,
        maskedFields: ['clientName', 'clientPhone', 'clientEmail', 'notes', 'items.description', 'paidRef', 'customPaymentMode'],
      };
    });
  }
  private async presentInvoice<T extends ClientInvoice & { link?: string }>(inv: T, user: RequestUser, db: Prisma.TransactionClient = this.prisma) {
    return (await this.presentInvoices([inv], user, db))[0];
  }
  private presentPayment(payment: ReturnType<InvoicesService['paymentView']>, restricted: boolean) {
    return restricted
      ? {
          ...payment,
          mode: this.safePaymentMode(payment.mode) ?? 'OTHER',
          reference: null,
          reviewReason: null,
          proofMediaId: null,
          proofUrl: null,
          privacyRestricted: true,
        }
      : payment;
  }

  // ------------------------------------------------------------------ payment settings
  async paymentSettings(orgId: string) {
    const o = await this.prisma.organization.findUniqueOrThrow({
      where: { id: orgId },
      select: { upiId: true, upiName: true, invoicePrefix: true, weeklyReport: true, gstNumber: true },
    });
    return o;
  }

  async updatePaymentSettings(orgId: string, body: { upiId?: string | null; upiName?: string | null; invoicePrefix?: string | null; weeklyReport?: boolean }) {
    if (body.upiId && !UPI_ID.test(body.upiId.trim())) throw new BadRequestException('UPI ID सही नहीं है (जैसे name@okicici)');
    return this.prisma.organization.update({
      where: { id: orgId },
      data: {
        upiId: body.upiId?.trim() || (body.upiId === '' ? null : undefined),
        upiName: body.upiName ?? undefined,
        invoicePrefix:
          body.invoicePrefix
            ?.trim()
            .toUpperCase()
            .replace(/[^A-Z0-9-]/g, '') || undefined,
        weeklyReport: body.weeklyReport,
      },
      select: { upiId: true, upiName: true, invoicePrefix: true, weeklyReport: true },
    });
  }

  // ------------------------------------------------------------------ CRUD
  private agentScope(user: RequestUser) {
    return user.role === 'BROKER_AGENT'
      ? Prisma.sql`AND i."createdById" = ${user.id} AND (
          i."leadId" IS NULL OR EXISTS (
            SELECT 1 FROM "Lead" l
            WHERE l.id = i."leadId" AND l."organizationId" = i."organizationId"
              AND l."assignedToId" = ${user.id} AND l."deletedAt" IS NULL
          )
        )`
      : Prisma.empty;
  }

  async list(user: RequestUser, query: unknown) {
    const q = z
      .object({
        status: z.nativeEnum(InvoiceStatus).optional(),
        paginated: z.enum(['true', 'false']).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .safeParse(query);
    if (!q.success) throw new BadRequestException(q.error.flatten());
    const { status, page, pageSize, paginated } = q.data;
    const where = Prisma.sql`i."organizationId" = ${requireOrg(user)}
      ${status ? Prisma.sql`AND i.status = ${status}::"InvoiceStatus"` : Prisma.empty}
      ${this.agentScope(user)}`;
    if (paginated !== 'true')
      return this.presentInvoices(
        await this.prisma.$queryRaw<ClientInvoice[]>`
      SELECT i.* FROM "ClientInvoice" i WHERE ${where}
      ORDER BY i."createdAt" DESC, i.id DESC LIMIT 300`,
        user,
      );
    return this.prisma.$transaction(
      async (tx) => {
        const items = await tx.$queryRaw<ClientInvoice[]>`
        SELECT i.* FROM "ClientInvoice" i WHERE ${where}
        ORDER BY i."createdAt" DESC, i.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
        const [summary] = await tx.$queryRaw<{ total: number; pendingTotal: number }[]>`
        SELECT COUNT(*)::int AS total, COALESCE(SUM(GREATEST(0, i.total - i."paidAmount")) FILTER (WHERE i.status = 'SENT'), 0)::float8 AS "pendingTotal"
        FROM "ClientInvoice" i WHERE ${where}`;
        return { items: await this.presentInvoices(items, user, tx), ...summary, page, pageSize, totalPages: Math.ceil(summary.total / pageSize) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async findInvoice(user: RequestUser, id: string, db: Prisma.TransactionClient = this.prisma, lock = false) {
    const [inv] = await db.$queryRaw<ClientInvoice[]>`
      SELECT i.* FROM "ClientInvoice" i WHERE i.id = ${id} AND i."organizationId" = ${requireOrg(user)}
      ${this.agentScope(user)}
      ${lock ? Prisma.sql`FOR UPDATE OF i` : Prisma.empty}`;
    if (!inv) throw new NotFoundException();
    if (lock && user.role === 'BROKER_AGENT' && inv.leadId) {
      const [lead] = await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Lead" WHERE id = ${inv.leadId} AND "organizationId" = ${inv.organizationId}
        AND "assignedToId" = ${user.id} AND "deletedAt" IS NULL FOR SHARE`;
      if (!lead) throw new NotFoundException();
    }
    return inv;
  }

  async get(user: RequestUser, id: string) {
    const inv = await this.findInvoice(user, id);
    return this.presentInvoice({ ...inv, link: this.publicLink(inv) }, user);
  }

  async create(user: RequestUser, input: InvoiceInput) {
    const orgId = requireOrg(user);
    if (!input.items.length) throw new BadRequestException('कम से कम एक item डालें');
    const subtotal = Math.round(input.items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    const gstPct = input.gstPct ?? 0;
    const total = Math.round(subtotal * (1 + gstPct / 100) * 100) / 100;
    const inv = await this.prisma.$transaction(async (tx) => {
      const isAgent = user.role === 'BROKER_AGENT';
      const deal = input.dealId
        ? await tx.deal.findFirst({
            where: { id: input.dealId, organizationId: orgId, ...(isAgent ? { agentId: user.id } : {}) },
            select: { leadId: true, status: true },
          })
        : null;
      if (input.dealId && !deal) throw new BadRequestException('Deal नहीं मिली');
      if (deal && input.leadId && input.leadId !== deal.leadId) throw new BadRequestException('Invoice का lead और deal मेल नहीं खाते');
      const leadId = deal?.leadId ?? input.leadId ?? null;
      if (leadId) await tx.$queryRaw`SELECT id FROM "Lead" WHERE id = ${leadId} AND "organizationId" = ${orgId} FOR UPDATE`;
      const lead = leadId
        ? await tx.lead.findFirst({
            where: { id: leadId, organizationId: orgId, deletedAt: null, ...(isAgent ? { assignedToId: user.id } : {}) },
            select: { name: true, phone: true, email: true },
          })
        : null;
      if (leadId && !lead) throw new BadRequestException('Lead नहीं मिला');
      // Receipt verification takes Lead then Deal locks too; keep one order to avoid a create/verify deadlock.
      if (input.dealId) {
        await tx.$queryRaw`SELECT id FROM "Deal" WHERE id = ${input.dealId} AND "organizationId" = ${orgId} FOR SHARE`;
        const currentDeal = await tx.deal.findFirst({
          where: { id: input.dealId, organizationId: orgId, ...(isAgent ? { agentId: user.id } : {}) },
          select: { status: true, leadId: true },
        });
        if (!currentDeal || currentDeal.leadId !== leadId) throw new ConflictException('Deal changed; review the invoice again');
        if (currentDeal.status === 'CANCELLED') throw new ConflictException('Cancelled deals cannot receive invoices');
      }
      const clientName = input.clientName || lead?.name;
      if (!clientName) throw new BadRequestException('Client name ज़रूरी है');
      const clientPhone = input.useLeadContactDefaults === false ? input.clientPhone : (input.clientPhone ?? lead?.phone);
      const org = await tx.organization.update({
        where: { id: orgId },
        data: { invoiceSeq: { increment: 1 } },
        select: { invoiceSeq: true, invoicePrefix: true },
      });
      const number = `${org.invoicePrefix || 'INV'}-${String(org.invoiceSeq).padStart(4, '0')}`;
      const created = await tx.clientInvoice.create({
        data: {
          organizationId: orgId,
          dealId: input.dealId ?? null,
          leadId,
          number,
          clientName,
          clientPhone: clientPhone ? (normalizeIndianPhone(clientPhone) ?? clientPhone) : null,
          clientEmail: (input.useLeadContactDefaults === false ? input.clientEmail : (input.clientEmail ?? lead?.email)) || null,
          items: input.items as unknown as Prisma.InputJsonValue,
          subtotal,
          gstPct,
          total,
          dueDate: input.dueDate ?? null,
          notes: input.notes ?? null,
          publicToken: randomToken(18),
          createdById: user.id,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: orgId,
          action: 'invoice.create',
          entity: 'ClientInvoice',
          entityId: created.id,
          meta: { total },
        },
      });
      return created;
    });
    return this.presentInvoice({ ...inv, link: this.publicLink(inv) }, user);
  }

  async update(
    user: RequestUser,
    id: string,
    patch: {
      expectedUpdatedAt?: string;
      status?: 'SENT' | 'PAID' | 'CANCELLED';
      paidMode?: string | null;
      paidRef?: string | null;
      paidAt?: Date | null;
      dueDate?: Date | null;
      notes?: string | null;
      reason?: string;
    },
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const inv = await this.findInvoice(user, id, tx, true);
      const { reason, expectedUpdatedAt, ...updates } = patch;
      if (expectedUpdatedAt && expectedUpdatedAt !== inv.updatedAt.toISOString())
        throw new ConflictException('Invoice changed; refresh before saving so newer updates are preserved');
      const data: Prisma.ClientInvoiceUpdateInput = { ...updates };
      if (await this.restrictedInvoice(inv, user, tx)) {
        delete data.notes;
        if (inv.status === 'PAID' || patch.status !== 'PAID') {
          delete data.paidRef;
          delete data.paidMode;
        }
      }
      if (inv.status === 'PAID' && patch.status && patch.status !== 'PAID') throw new ConflictException('Paid invoice status cannot be changed');
      if (inv.status === 'CANCELLED') {
        if (patch.status === 'CANCELLED' && Object.keys(patch).length === 1) return this.withBalance(inv);
        throw new ConflictException('Cancelled invoices cannot be changed');
      }
      if (patch.status === 'CANCELLED' && inv.paidAmount > 0) throw new ConflictException('Void verified receipts before cancelling this invoice');
      if (patch.status === 'PAID' && inv.status !== 'PAID') {
        const remaining = invoiceOutstanding(inv.total, inv.paidAmount);
        if (remaining > 0) {
          const payment = await tx.clientInvoicePayment.create({
            data: {
              invoiceId: id,
              amount: remaining,
              mode: patch.paidMode || 'OTHER',
              reference: patch.paidRef,
              status: 'PENDING',
              idempotencyKey: 'legacy-full-payment-' + randomToken(12),
              createdById: user.id,
            },
          });
          await this.verifyLocked(
            tx,
            user,
            { ...inv, status: 'SENT' },
            payment.id,
            reason || 'Existing whole-payment confirmation',
            patch.paidAt ?? new Date(),
          );
        }
        data.paidAmount = inv.total;
        data.paidAt = patch.paidAt ?? new Date();
      }
      const updated = await tx.clientInvoice.update({ where: { id }, data });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: inv.organizationId,
          action: `invoice.${patch.status?.toLowerCase() ?? 'update'}`,
          entity: 'ClientInvoice',
          entityId: id,
          meta: {
            reason: reason || null,
            before: {
              status: inv.status,
              paidAmount: inv.paidAmount,
              paidAt: inv.paidAt?.toISOString() ?? null,
              paidMode: inv.paidMode,
              paidRef: inv.paidRef,
              dueDate: inv.dueDate?.toISOString() ?? null,
              notes: inv.notes,
            },
            after: {
              status: updated.status,
              paidAmount: updated.paidAmount,
              paidAt: updated.paidAt?.toISOString() ?? null,
              paidMode: updated.paidMode,
              paidRef: updated.paidRef,
              dueDate: updated.dueDate?.toISOString() ?? null,
              notes: updated.notes,
            },
          },
        },
      });
      return this.withBalance(updated);
    });
    return this.presentInvoice(result, user);
  }

  private withBalance<T extends Pick<ClientInvoice, 'total' | 'paidAmount'>>(inv: T) {
    return { ...inv, outstandingAmount: invoiceOutstanding(inv.total, inv.paidAmount) };
  }

  private requireReviewer(user: RequestUser) {
    if (
      !['BROKER_ADMIN', 'SUPER_ADMIN'].includes(user.role) ||
      !hasDelegatedAccess({ ...user, role: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role }, 'deals', 'view', 'edit')
    )
      throw new ForbiddenException('Invoice verification requires authorized finance access');
  }

  private paymentView(payment: Prisma.ClientInvoicePaymentGetPayload<{}>) {
    const { proofSha256: _hash, idempotencyKey: _key, commissionDelta: _delta, ...rest } = payment;
    return { ...rest, proofUrl: payment.proofMediaId ? `/broker/invoices/${payment.invoiceId}/payments/${payment.id}/proof` : null };
  }

  async paymentHistory(user: RequestUser, id: string) {
    const inv = await this.findInvoice(user, id);
    const payments = await this.prisma.clientInvoicePayment.findMany({ where: { invoiceId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const restricted = await this.restrictedInvoice(inv, user);
    return {
      items: payments.map((payment) => this.presentPayment(this.paymentView(payment), restricted)),
      privacyRestricted: restricted,
      paidAmount: inv.paidAmount,
      outstandingAmount: invoiceOutstanding(inv.total, inv.paidAmount),
    };
  }

  async proofUpload(user: RequestUser, id: string, contentType: string) {
    const inv = await this.findInvoice(user, id);
    await this.requireInvoiceFull(inv, user);
    if (inv.status !== 'SENT') throw new ConflictException('Only pending invoices accept payment evidence');
    if (!this.store.enabled) throw new IntegrationNotConfiguredException('private_storage');
    const { publicUrl: _publicUrl, key, ...upload } = this.store.presign('paymentproof', contentType, id);
    return { ...upload, proofMediaId: key };
  }

  private async readProof(invoiceId: string, proofMediaId: string) {
    if (!/^paymentproof\/[A-Za-z0-9_-]{1,64}\/\d{6}\/[A-Za-z0-9]{20}$/.test(proofMediaId) || proofMediaId.split('/')[1] !== invoiceId)
      throw new BadRequestException('Payment proof belongs to another invoice');
    const file = await this.store.read(proofMediaId);
    if (file.body.length > 10 * 1024 * 1024) throw new BadRequestException('Payment proof exceeds 10 MB');
    if (file.contentType === 'application/pdf') {
      if (!file.body.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Invalid PDF proof');
    } else {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.contentType)) throw new BadRequestException('Unsupported proof file');
      await sharp(file.body)
        .metadata()
        .catch(() => {
          throw new BadRequestException('Invalid image proof');
        });
    }
    return { ...file, sha256: createHash('sha256').update(file.body).digest('hex') };
  }

  async paymentProof(user: RequestUser, invoiceId: string, paymentId: string) {
    const inv = await this.findInvoice(user, invoiceId);
    await this.requireInvoiceFull(inv, user);
    const payment = await this.prisma.clientInvoicePayment.findFirst({ where: { id: paymentId, invoiceId } });
    if (!payment?.proofMediaId) throw new NotFoundException();
    const proof = await this.readProof(invoiceId, payment.proofMediaId);
    if (proof.sha256 !== payment.proofSha256) throw new ConflictException('Payment proof integrity check failed');
    return proof;
  }

  async claimPayment(user: RequestUser, id: string, input: InvoicePaymentClaim) {
    const result = await this.prisma.$transaction(async (tx) => {
      const inv = await this.findInvoice(user, id, tx, true);
      if (input.proofMediaId) await this.requireInvoiceFull(inv, user, tx);
      const existing = await tx.clientInvoicePayment.findUnique({
        where: { invoiceId_idempotencyKey: { invoiceId: id, idempotencyKey: input.idempotencyKey } },
      });
      if (existing) {
        if (
          existing.createdById !== user.id ||
          existing.amount !== input.amount ||
          existing.mode !== input.mode ||
          (existing.reference ?? null) !== (input.reference || null) ||
          (existing.proofMediaId ?? null) !== (input.proofMediaId || null)
        )
          throw new ConflictException('This request key was used for different payment details');
        return this.paymentView(existing);
      }
      if (inv.status !== 'SENT') throw new ConflictException('Only pending invoices accept payment reports');
      const proof = input.proofMediaId ? await this.readProof(id, input.proofMediaId) : null;
      if (input.proofMediaId && (await tx.clientInvoicePayment.count({ where: { proofMediaId: input.proofMediaId } })))
        throw new ConflictException('Proof already belongs to a payment report');
      const payment = await tx.clientInvoicePayment.create({
        data: {
          invoiceId: id,
          amount: input.amount,
          mode: input.mode,
          reference: input.reference || null,
          proofMediaId: input.proofMediaId || null,
          proofSha256: proof?.sha256,
          idempotencyKey: input.idempotencyKey,
          createdById: user.id,
        },
      });
      await this.paymentAudit(tx, user, id, payment.id, 'reported', { amount: payment.amount });
      return this.paymentView(payment);
    });
    return this.presentPayment(result, await this.restrictedInvoice(await this.findInvoice(user, id), user));
  }

  private async paymentAudit(
    tx: Prisma.TransactionClient,
    user: RequestUser,
    invoiceId: string,
    paymentId: string,
    action: string,
    meta: Record<string, string | number | null> = {},
  ) {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
        organizationId: requireOrg(user),
        action: `invoice.payment.${action}`,
        entity: 'ClientInvoice',
        entityId: invoiceId,
        meta: { paymentId, ...meta },
      },
    });
  }

  private async adjustCommission(tx: Prisma.TransactionClient, inv: ClientInvoice, desiredDelta: number) {
    if (!inv.dealId || !desiredDelta) return 0;
    await tx.$queryRaw`SELECT id FROM "Deal" WHERE id = ${inv.dealId} AND "organizationId" = ${inv.organizationId} FOR UPDATE`;
    const deal = await tx.deal.findFirst({ where: { id: inv.dealId, organizationId: inv.organizationId } });
    if (!deal) return 0;
    const agreed = deal.commissionAmount ?? (deal.commissionPct != null ? invoiceMoney((deal.dealValue * deal.commissionPct) / 100) : null);
    const next = invoiceMoney(
      Math.max(
        0,
        agreed == null || desiredDelta < 0
          ? deal.commissionReceived + desiredDelta
          : Math.max(deal.commissionReceived, Math.min(agreed, deal.commissionReceived + desiredDelta)),
      ),
    );
    await tx.deal.update({ where: { id: deal.id }, data: { commissionReceived: next } });
    return invoiceMoney(next - deal.commissionReceived);
  }

  private async verifyLocked(tx: Prisma.TransactionClient, user: RequestUser, inv: ClientInvoice, paymentId: string, reason?: string, paidAt = new Date()) {
    const payment = await tx.clientInvoicePayment.findFirst({ where: { id: paymentId, invoiceId: inv.id } });
    if (!payment) throw new NotFoundException();
    if (payment.status === 'VERIFIED') return this.paymentView(payment);
    if (payment.status !== 'PENDING' || inv.status !== 'SENT') throw new ConflictException('This payment cannot be verified');
    if (Math.round(payment.amount * 100) > Math.round(invoiceOutstanding(inv.total, inv.paidAmount) * 100))
      throw new ConflictException('Payment exceeds the outstanding invoice balance');
    if (payment.proofMediaId) {
      const proof = await this.readProof(inv.id, payment.proofMediaId);
      if (proof.sha256 !== payment.proofSha256) throw new ConflictException('Payment proof has changed');
    }
    const nextPaid = invoiceMoney(inv.paidAmount + payment.amount);
    const desiredDelta = invoiceMoney(
      invoiceCommissionRecognized(inv.subtotal, inv.total, nextPaid) - invoiceCommissionRecognized(inv.subtotal, inv.total, inv.paidAmount),
    );
    const commissionDelta = await this.adjustCommission(tx, inv, desiredDelta);
    const complete = invoiceOutstanding(inv.total, nextPaid) === 0;
    await tx.clientInvoice.update({
      where: { id: inv.id },
      data: { paidAmount: nextPaid, status: complete ? 'PAID' : 'SENT', paidAt: complete ? paidAt : null, paidMode: payment.mode, paidRef: payment.reference },
    });
    const updated = await tx.clientInvoicePayment.update({
      where: { id: payment.id },
      data: { status: 'VERIFIED', verifiedById: user.id, verifiedAt: paidAt, reviewedAt: new Date(), reviewReason: reason || null, commissionDelta },
    });
    await this.paymentAudit(tx, user, inv.id, payment.id, 'verified', { amount: payment.amount, commissionDelta, reason: reason || null });
    return this.paymentView(updated);
  }

  async reviewPayment(user: RequestUser, id: string, paymentId: string, action: 'verify' | 'reject' | 'void', reason?: string) {
    this.requireReviewer(user);
    const result = await this.prisma.$transaction(async (tx) => {
      const inv = await this.findInvoice(user, id, tx, true);
      if (action === 'verify') return this.verifyLocked(tx, user, inv, paymentId, reason);
      const payment = await tx.clientInvoicePayment.findFirst({ where: { id: paymentId, invoiceId: id } });
      if (!payment) throw new NotFoundException();
      const target = action === 'reject' ? 'REJECTED' : 'VOIDED';
      if (payment.status === target) return this.paymentView(payment);
      if (!reason || reason.trim().length < 3) throw new BadRequestException('A correction reason is required');
      if ((action === 'reject' && payment.status !== 'PENDING') || (action === 'void' && payment.status !== 'VERIFIED'))
        throw new ConflictException('Invalid payment transition');
      if (action === 'void') {
        if (inv.status === 'CANCELLED') throw new ConflictException('Cancelled invoice cannot be corrected');
        await this.adjustCommission(tx, inv, -payment.commissionDelta);
        const nextPaid = invoiceMoney(Math.max(0, inv.paidAmount - payment.amount));
        await tx.clientInvoice.update({ where: { id }, data: { paidAmount: nextPaid, status: 'SENT', paidAt: null, paidMode: null, paidRef: null } });
      }
      const updated = await tx.clientInvoicePayment.update({
        where: { id: payment.id },
        data: { status: target, reviewReason: reason.trim(), reviewedAt: new Date() },
      });
      await this.paymentAudit(tx, user, id, payment.id, action === 'void' ? 'voided' : 'rejected', { amount: payment.amount, reason: reason.trim() });
      return this.paymentView(updated);
    });
    return this.presentPayment(result, await this.restrictedInvoice(await this.findInvoice(user, id), user));
  }

  /** Sends the invoice link to the client by WhatsApp (firm's number) and email where available. */
  async send(user: RequestUser, id: string) {
    const raw = await this.findInvoice(user, id);
    await this.requireInvoiceFull(raw, user);
    const inv = { ...this.withBalance(raw), link: this.publicLink(raw) };
    if (inv.status === 'CANCELLED') throw new ConflictException('Cancelled invoices cannot be sent');
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: inv.organizationId } });
    const result = { whatsapp: false, email: false };
    const text = `नमस्ते ${inv.clientName}, ${org.name} की ओर से invoice ${inv.number}: ${formatINR(invoiceOutstanding(inv.total, inv.paidAmount))}${inv.dueDate ? ` (due ${inv.dueDate.toLocaleDateString('en-IN')})` : ''}.\nदेखें और UPI से pay करें: ${inv.link}`;
    if (inv.clientPhone) {
      result.whatsapp = await this.wa
        .send(inv.organizationId, inv.clientPhone, { type: 'text', text }, { leadId: inv.leadId ?? undefined, userId: user.id, contactName: inv.clientName })
        .then(() => true)
        .catch((e) => (this.logger.warn(`invoice WA ${inv.id}: ${(e as Error).message}`), false));
    }
    if (inv.clientEmail) {
      result.email = await this.mail.trySendTemplate('invoice.send', inv.clientEmail, {
        clientName: inv.clientName,
        orgName: org.name,
        number: inv.number,
        total: invoiceOutstanding(inv.total, inv.paidAmount).toLocaleString('en-IN'),
        dueText: inv.dueDate ? ` — due ${inv.dueDate.toLocaleDateString('en-IN')}` : '',
        link: inv.link,
      });
    }
    await this.prisma.clientInvoice.updateMany({
      where: { id, status: inv.status },
      data: { status: inv.status === 'DRAFT' ? 'SENT' : undefined, lastReminderAt: new Date() },
    });
    return { ...result, link: inv.link, text };
  }

  // ------------------------------------------------------------------ public (client) view
  async publicView(token: string) {
    const inv = await this.prisma.clientInvoice.findUnique({
      where: { publicToken: token },
      include: {
        organization: {
          select: { name: true, logoUrl: true, phone: true, email: true, address: true, gstNumber: true, upiId: true, upiName: true, slug: true },
        },
      },
    });
    if (!inv || inv.status === 'DRAFT') throw new NotFoundException('Invoice नहीं मिला');
    const { organization: org, publicToken: _t, createdById: _c, ...rest } = inv;
    return {
      ...rest,
      outstandingAmount: invoiceOutstanding(inv.total, inv.paidAmount),
      org: { ...org, upiId: org.upiId },
      upi: inv.status === 'SENT' ? upiLink({ ...org, name: org.name }, inv) : null,
    };
  }

  async qrPng(token: string) {
    const v = await this.publicView(token);
    if (!v.upi) throw new NotFoundException();
    return QRCode.toBuffer(v.upi, { width: 480, margin: 1 });
  }

  async pdf(token: string, language?: string): Promise<Buffer> {
    const lang = invoicePdfLanguage(language);
    const inv = await this.prisma.clientInvoice.findUnique({ where: { publicToken: token }, include: { organization: true } });
    if (!inv || inv.status === 'DRAFT') throw new NotFoundException();
    const upi = inv.status === 'SENT' ? upiLink(inv.organization, inv) : null;
    const qr = upi ? await QRCode.toBuffer(upi, { width: 360, margin: 1 }) : null;
    return renderInvoicePdf(inv, lang, qr);
  }

  async reminderHistory(user: RequestUser, id: string) {
    const inv = await this.findInvoice(user, id);
    const restricted = await this.restrictedInvoice(inv, user);
    const rows = await this.prisma.job.findMany({
      where: { type: 'invoice.reminder-attempt', payload: { path: ['invoiceId'], equals: id } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return {
      items: rows.map((row) => {
        const value = row.payload as Prisma.JsonObject;
        return {
          id: row.id,
          status: row.status,
          outcome: value.outcome,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          reason: restricted ? null : (value.reason ?? null),
          outstandingAmount: value.outstandingAmount,
          reviewable: value.outcome === 'UNCERTAIN' || (value.outcome === 'IN_FLIGHT' && Date.now() - row.createdAt.getTime() >= 10 * 60_000),
        };
      }),
    };
  }

  async reviewReminder(user: RequestUser, id: string, attemptId: string, outcome: 'CONFIRMED_SENT' | 'CONFIRMED_NOT_SENT', reason: string) {
    this.requireReviewer(user);
    return this.prisma.$transaction(async (tx) => {
      const inv = await this.findInvoice(user, id, tx, true);
      const attempt = await tx.job.findFirst({ where: { id: attemptId, type: 'invoice.reminder-attempt', payload: { path: ['invoiceId'], equals: id } } });
      if (!attempt) throw new NotFoundException();
      const value = attempt.payload as Prisma.JsonObject;
      if (value.outcome === outcome) return { ok: true };
      if (value.outcome !== 'UNCERTAIN' && !(value.outcome === 'IN_FLIGHT' && Date.now() - attempt.createdAt.getTime() >= 10 * 60_000))
        throw new ConflictException('Only an interrupted or uncertain delivery can be reviewed');
      if (typeof value.previousCount !== 'number' || typeof value.claimedAt !== 'string') throw new ConflictException('Delivery evidence is incomplete');
      await tx.job.update({
        where: { id: attemptId },
        data: {
          status: 'DONE',
          lockedAt: null,
          lastError: null,
          payload: { ...value, outcome, reason, reviewedById: user.id, reviewedAt: new Date().toISOString() },
        },
      });
      if (outcome === 'CONFIRMED_SENT')
        await tx.clientInvoice.updateMany({ where: { id, remindersSent: value.previousCount }, data: { remindersSent: { increment: 1 } } });
      else
        await tx.clientInvoice.updateMany({
          where: { id, lastReminderAt: new Date(value.claimedAt) },
          data: { lastReminderAt: typeof value.previousReminderAt === 'string' ? new Date(value.previousReminderAt) : null },
        });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: inv.organizationId,
          action: 'invoice.reminder.review',
          entity: 'ClientInvoice',
          entityId: id,
          meta: { attemptId, outcome, reason },
        },
      });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------ overdue reminders
  @Cron('0 30 5 * * *') // 11:00 IST
  async reminders() {
    if (!(await this.modulePolicy.enabled('deals'))) return;
    if (!env().JOBS_ENABLED) return;
    await this.runReminders();
  }

  async runReminders(now = new Date()) {
    const due = await this.prisma.clientInvoice.findMany({
      where: {
        status: 'SENT',
        dueDate: { lt: now },
        remindersSent: { lt: MAX_REMINDERS },
        OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: new Date(now.getTime() - REMINDER_GAP_DAYS * 86400_000) } }],
      },
      include: { organization: { select: { name: true } } },
      take: 500,
    });
    let sent = 0;
    for (const candidate of due) {
      const claimed = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ClientInvoice" WHERE id=${candidate.id} FOR UPDATE`;
        const inv = await tx.clientInvoice.findUniqueOrThrow({ where: { id: candidate.id } });
        if (
          inv.status !== 'SENT' ||
          invoiceOutstanding(inv.total, inv.paidAmount) <= 0 ||
          inv.remindersSent !== candidate.remindersSent ||
          inv.lastReminderAt?.getTime() !== candidate.lastReminderAt?.getTime()
        )
          return null;
        const unresolved = await tx.job.count({
          where: {
            type: 'invoice.reminder-attempt',
            payload: { path: ['invoiceId'], equals: inv.id },
            OR: [{ payload: { path: ['outcome'], equals: 'IN_FLIGHT' } }, { payload: { path: ['outcome'], equals: 'UNCERTAIN' } }],
          },
        });
        if (unresolved) return null;
        const attempt = await tx.job.create({
          data: {
            type: 'invoice.reminder-attempt',
            status: 'RUNNING',
            attempts: 1,
            maxAttempts: 1,
            lockedAt: now,
            payload: {
              invoiceId: inv.id,
              orgId: inv.organizationId,
              outcome: 'IN_FLIGHT',
              outstandingAmount: invoiceOutstanding(inv.total, inv.paidAmount),
              claimedAt: now.toISOString(),
              previousReminderAt: inv.lastReminderAt?.toISOString() ?? null,
              previousCount: inv.remindersSent,
            },
          },
        });
        await tx.clientInvoice.update({ where: { id: inv.id }, data: { lastReminderAt: now } });
        return { inv, attempt };
      });
      if (!claimed) continue;
      const { inv, attempt } = claimed;
      const link = this.publicLink(inv);
      const outstanding = invoiceOutstanding(inv.total, inv.paidAmount);
      let accepted = false,
        uncertain = false;
      if (inv.clientPhone) {
        accepted = await this.wa
          .send(
            inv.organizationId,
            inv.clientPhone,
            {
              type: 'text',
              text: `Reminder: ${candidate.organization.name} invoice ${inv.number} (${formatINR(outstanding)}) pending है। UPI से pay करें: ${link}`,
            },
            { leadId: inv.leadId ?? undefined, contactName: inv.clientName },
          )
          .then(() => true)
          .catch((error) => {
            const response = error instanceof AppException ? (error.getResponse() as { code?: string }) : null;
            // Unknown errors may follow provider acceptance (for example local message persistence).
            // Only explicit pre-send configuration/policy or provider rejection is safe to retry.
            uncertain = !(
              error instanceof IntegrationNotConfiguredException ||
              error instanceof WhatsAppWindowClosedException ||
              error instanceof WhatsAppBillingException ||
              response?.code === 'MESSAGING_FREE_ONLY'
            );
            return false;
          });
      }
      if (inv.clientEmail) {
        const emailOutcome = await this.mail
          .sendTemplateOutcome('invoice.send', inv.clientEmail, {
            clientName: inv.clientName,
            orgName: candidate.organization.name,
            number: inv.number,
            total: outstanding.toLocaleString('en-IN'),
            dueText: ' — payment pending',
            link,
          })
          .catch(() => 'UNCERTAIN' as const);
        uncertain = uncertain || emailOutcome === 'UNCERTAIN';
        accepted = accepted || emailOutcome === 'ACCEPTED';
      }
      const finalized = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ClientInvoice" WHERE id=${inv.id} FOR UPDATE`;
        const currentAttempt = await tx.job.findUniqueOrThrow({ where: { id: attempt.id } });
        const payload = currentAttempt.payload as Prisma.JsonObject;
        if (payload.outcome !== 'IN_FLIGHT') return false;
        await tx.job.update({
          where: { id: attempt.id },
          data: {
            status: accepted ? 'DONE' : 'FAILED',
            lockedAt: null,
            payload: { ...payload, outcome: accepted ? 'ACCEPTED' : uncertain ? 'UNCERTAIN' : 'REJECTED' },
            lastError: accepted ? null : uncertain ? 'Delivery outcome unknown; review provider status before any retry' : 'No channel accepted delivery',
          },
        });
        if (!accepted) {
          if (!uncertain)
            await tx.clientInvoice.updateMany({
              where: { id: inv.id, remindersSent: candidate.remindersSent, lastReminderAt: now },
              data: { lastReminderAt: candidate.lastReminderAt },
            });
          return false;
        }
        const changed = await tx.clientInvoice.updateMany({
          where: { id: inv.id, remindersSent: candidate.remindersSent, lastReminderAt: now },
          data: { remindersSent: { increment: 1 } },
        });
        return !!changed.count;
      });
      if (!finalized) continue;
      sent++;
      await this.notifications
        .notifyOrg(
          inv.organizationId,
          {
            kind: 'INVOICE_OVERDUE',
            title: `Invoice ${inv.number} overdue`,
            body: `${inv.clientName} · ${formatINR(outstanding)} — reminder भेजा`,
            link: '/broker/invoices',
          },
          { adminsOnly: true },
        )
        .catch((error) => this.logger.warn(`invoice reminder notification ${inv.id}: ${(error as Error).message}`));
    }
    return sent;
  }
}
