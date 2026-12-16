import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, ProjectBookingPayment } from '@prisma/client';
import { z } from 'zod';
import type { RequestUser } from '../../common/decorators';
import { IntegrationFailedException } from '../../common/exceptions';
import { env } from '../../config/env';
import { SettingsService } from '../../core/settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { STRIPE_TEST_API_VERSION, verifyStripeTestSignature } from '../billing/stripe-test.service';
import { ProjectsService } from './projects.service';

const INTEGRATION = 'stripe_project_bookings';
const accountIdSchema = z.string().regex(/^acct_[A-Za-z0-9]{6,100}$/);
const sessionId = z
  .string()
  .regex(/^cs_(test|live)_[A-Za-z0-9]+$/)
  .max(255);
const intentId = z
  .string()
  .regex(/^pi_[A-Za-z0-9]+$/)
  .max(255);
const sessionSchema = z.object({
  id: sessionId,
  object: z.literal('checkout.session'),
  mode: z.literal('payment'),
  livemode: z.boolean(),
  currency: z.literal('inr'),
  client_reference_id: z.string(),
  amount_total: z.number().int().positive(),
  status: z.enum(['open', 'complete', 'expired']),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  url: z.string().nullable(),
  payment_intent: z.union([
    intentId,
    z.object({
      id: intentId,
      status: z.literal('succeeded'),
      amount_received: z.number().int().positive(),
      currency: z.literal('inr'),
      latest_charge: z.unknown(),
    }),
    z.null(),
  ]),
  metadata: z.object({ reservation: z.string(), purpose: z.literal('project_booking') }),
});
const stripeEvent = z.object({
  id: z.string().regex(/^evt_[A-Za-z0-9]+$/),
  type: z.string(),
  livemode: z.boolean(),
  account: accountIdSchema.optional(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});
const account = z.object({
  id: accountIdSchema,
  object: z.literal('account'),
  country: z.literal('IN'),
  charges_enabled: z.literal(true),
  payouts_enabled: z.literal(true),
  details_submitted: z.literal(true),
  capabilities: z.object({ card_payments: z.literal('active') }),
});
const stripeConfig = z.object({
  mode: z.enum(['sandbox', 'live']),
  secretKey: z.string().regex(/^sk_(test|live)_[A-Za-z0-9_]{8,}$/),
  webhookSecret: z.string().regex(/^whsec_[A-Za-z0-9_]{8,}$/),
  sandboxBuyerEmail: z.string().email().optional().or(z.literal('')),
});
const terminal = ['PAID', 'REVIEW', 'EXPIRED'];
type StripeSession = z.infer<typeof sessionSchema>;
const fail = (detail: string) => new IntegrationFailedException(INTEGRATION, detail);

@Injectable()
export class ProjectBookingsService {
  constructor(
    private readonly db: PrismaService,
    private readonly settings: SettingsService,
    private readonly projects: ProjectsService,
  ) {}

  private async config() {
    const value = stripeConfig.safeParse(await this.settings.require(INTEGRATION));
    if (!value.success || value.data.secretKey.startsWith('sk_live_') !== (value.data.mode === 'live'))
      throw fail('Stripe credentials do not match the configured mode.');
    const liveMode: boolean = value.data.mode === 'live';
    if (liveMode) throw new ForbiddenException('Project checkout is currently available in Stripe sandbox only.');
    return { ...value.data, liveMode };
  }

  private async stripe(key: string, path: string, accountId?: string, form?: URLSearchParams, attempt?: string) {
    let response: Response;
    try {
      response = await fetch('https://api.stripe.com/v1/' + path, {
        method: form ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
        cache: 'no-store',
        headers: {
          Authorization: 'Bearer ' + key,
          'Stripe-Version': STRIPE_TEST_API_VERSION,
          ...(accountId ? { 'Stripe-Account': accountId } : {}),
          ...(attempt ? { 'Idempotency-Key': attempt } : {}),
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(form ? { body: form.toString() } : {}),
      });
    } catch {
      throw fail('Stripe could not be reached. Retry the same booking.');
    }
    if (!response.ok) throw fail(`Stripe returned HTTP ${response.status}.`);
    return response.json().catch(() => {
      throw fail('Stripe did not return a valid response.');
    });
  }

  private async verifyAccount(key: string, sellerId: string) {
    const parsed = account.safeParse(await this.stripe(key, 'accounts/' + sellerId));
    if (!parsed.success || parsed.data.id !== sellerId) throw fail('The seller account must have verified India card charges and payouts enabled.');
  }

  async verifySeller(user: RequestUser, projectId: string, body: { accountId: string; sellerName: string }) {
    const { liveMode, secretKey } = await this.config();
    if (!accountIdSchema.safeParse(body.accountId).success) throw new BadRequestException('Enter a valid connected account ID.');
    const project = await this.db.project.findFirst({ where: { id: projectId, organizationId: { not: null } }, select: { organizationId: true } });
    if (!project) throw new NotFoundException('Firm project not found');
    await this.verifyAccount(secretKey, body.accountId);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR UPDATE`;
      const pending = await tx.projectBookingPayment.count({
        where: { reservation: { unit: { tower: { projectId } } }, status: { in: ['CREATING', 'OPEN', 'REVIEW'] } },
      });
      if (pending) throw new ConflictException('Resolve pending checkout or payment review before changing the seller.');
      const value = { ...body, liveMode, verifiedById: user.id, verifiedAt: new Date() };
      const row = await tx.projectSellerAccount.upsert({ where: { projectId }, create: { projectId, ...value }, update: value });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          organizationId: project.organizationId,
          action: 'project.seller.verify',
          entity: 'Project',
          entityId: projectId,
          meta: { accountId: row.accountId, liveMode },
        },
      });
      return { sellerName: row.sellerName, liveMode, verifiedAt: row.verifiedAt };
    });
  }

  async checkout(user: RequestUser, reservationId: string) {
    const config = await this.config();
    if (!config.liveMode && user.email.toLowerCase() !== config.sandboxBuyerEmail?.toLowerCase())
      throw new ForbiddenException('Only the configured sandbox buyer can use test checkout.');
    const owned = await this.db.projectReservation.findFirst({
      where: { id: reservationId, customerId: user.id },
      select: { unitId: true, unit: { select: { tower: { select: { projectId: true } } } } },
    });
    if (!owned) throw new NotFoundException('Reservation not found');
    // Checkout uses the same project then unit lock order as approval and edits.
    const { payment, sellerName, projectName } = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${owned.unit.tower.projectId} FOR UPDATE`;
      await this.projects.lockUnit(tx, owned.unitId);
      const row = await tx.projectReservation.findUniqueOrThrow({
        where: { id: reservationId },
        include: { organization: { select: { status: true } }, unit: { include: { tower: { include: { project: { include: { sellerAccount: true } } } } } } },
      });
      if (row.status !== 'HELD' || !row.holdUntil || row.holdUntil <= new Date() || row.organization.status !== 'ACTIVE')
        throw new ConflictException('An approved, active reservation is required for checkout.');
      const project = row.unit.tower.project;
      const seller = project.sellerAccount;
      if (!seller || seller.liveMode !== config.liveMode) throw new ConflictException('The project seller must be verified for checkout.');
      if (row.bookingPaise * 10n > row.pricePaise) throw new ConflictException('Booking amount exceeds the permitted amount for this unit.');
      const previous = await tx.projectBookingPayment.findFirst({ where: { reservationId, status: { in: ['CREATING', 'OPEN', 'PAID', 'REVIEW'] } } });
      if (previous && (['PAID', 'REVIEW'].includes(previous.status) || previous.accountId !== seller.accountId || previous.liveMode !== config.liveMode))
        throw new ConflictException('Review the current booking payment before creating a checkout.');
      const expiresAt = new Date(Math.min(row.holdUntil.getTime(), Date.now() + 23 * 3600000));
      if (!previous && expiresAt.getTime() - Date.now() < 32 * 60000) throw new ConflictException('This hold ends too soon for a new checkout.');
      const payment =
        previous ??
        (await tx.projectBookingPayment.create({
          data: {
            reservationId,
            accountId: seller.accountId,
            liveMode: config.liveMode,
            amountPaise: row.bookingPaise,
            expiresAt,
          },
        }));
      return { payment, sellerName: seller.sellerName, projectName: project.name };
    });
    if (payment.expiresAt <= new Date() && !payment.checkoutId) throw new ConflictException('Checkout is awaiting provider reconciliation.');
    await this.verifyAccount(config.secretKey, payment.accountId);
    const path = 'checkout/sessions';
    const data = payment.checkoutId
      ? await this.stripe(config.secretKey, path + '/' + payment.checkoutId, payment.accountId)
      : await this.stripe(config.secretKey, path, payment.accountId, this.form(payment, projectName), 'project-booking-' + payment.id);
    const session = this.boundSession(payment, data);
    if (session.status === 'expired') {
      await this.db.projectBookingPayment.updateMany({
        where: { id: payment.id, status: { in: ['CREATING', 'OPEN'] } },
        data: { status: 'EXPIRED', checkoutId: session.id },
      });
      throw new ConflictException('Checkout expired. Refresh your reservation to try again if its hold is active.');
    }
    if (session.status !== 'open' || session.payment_status !== 'unpaid' || !session.url)
      throw new ConflictException('Checkout is awaiting payment confirmation.');
    const url = new URL(session.url);
    if (url.origin !== 'https://checkout.stripe.com' || url.username || url.password) throw fail('Stripe returned an invalid checkout URL.');
    const saved = await this.db.projectBookingPayment.updateMany({
      where: { id: payment.id, status: { in: ['CREATING', 'OPEN'] }, OR: [{ checkoutId: null }, { checkoutId: session.id }] },
      data: { checkoutId: session.id, status: 'OPEN' },
    });
    if (!saved.count) throw new ConflictException('The checkout status changed. Refresh your reservation.');
    return { url: url.toString(), sellerName, liveMode: config.liveMode };
  }

  private form(payment: ProjectBookingPayment, projectName: string) {
    const returnUrl = new URL('/user/account/project-reservations', env().PUBLIC_WEB_URL);
    return new URLSearchParams({
      mode: 'payment',
      client_reference_id: payment.id,
      submit_type: 'pay',
      'payment_method_types[0]': 'card',
      'adaptive_pricing[enabled]': 'false',
      expires_at: String(Math.floor(payment.expiresAt.getTime() / 1000)),
      success_url: returnUrl.toString(),
      cancel_url: returnUrl.toString(),
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'inr',
      'line_items[0][price_data][unit_amount]': String(payment.amountPaise),
      'line_items[0][price_data][product_data][name]': ('Property booking · ' + projectName).slice(0, 150),
      'metadata[purpose]': 'project_booking',
      'metadata[reservation]': payment.reservationId,
      'payment_intent_data[metadata][purpose]': 'project_booking',
      'payment_intent_data[metadata][payment]': payment.id,
    });
  }

  private boundSession(payment: ProjectBookingPayment, value: unknown): StripeSession {
    const result = sessionSchema.safeParse(value);
    if (!result.success) throw fail('Stripe returned an invalid project checkout session.');
    const session = result.data;
    if (
      session.client_reference_id !== payment.id ||
      session.metadata.reservation !== payment.reservationId ||
      session.livemode !== payment.liveMode ||
      session.id.startsWith('cs_live_') !== payment.liveMode ||
      BigInt(session.amount_total) !== payment.amountPaise ||
      (payment.checkoutId && payment.checkoutId !== session.id)
    )
      throw fail('Stripe checkout does not match this reservation.');
    return session;
  }

  async webhook(rawBody: Buffer | undefined, signature: string | undefined) {
    const config = await this.config();
    verifyStripeTestSignature(rawBody, signature, config.webhookSecret);
    let decoded: unknown;
    try {
      decoded = JSON.parse(rawBody!.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid Stripe event.');
    }
    const parsed = stripeEvent.safeParse(decoded);
    if (!parsed.success || parsed.data.livemode !== config.liveMode) throw new BadRequestException('Invalid Stripe Connect event mode.');
    const event = parsed.data;
    if (!event.account) return { received: true };
    if (['charge.refunded', 'charge.dispute.created'].includes(event.type)) {
      await this.reviewPayment(config.secretKey, event.account, event.data.object);
      return { received: true };
    }
    if (!['checkout.session.completed', 'checkout.session.expired'].includes(event.type)) return { received: true };
    const object = event.data.object;
    const metadata = z.object({ reservation: z.string(), purpose: z.literal('project_booking') }).safeParse(object.metadata);
    const checkoutId = sessionId.safeParse(object.id);
    if (!metadata.success || !checkoutId.success || typeof object.client_reference_id !== 'string') return { received: true };
    const payment = await this.db.projectBookingPayment.findUnique({
      where: { id: object.client_reference_id },
      include: {
        reservation: { select: { unitId: true } },
      },
    });
    if (!payment || payment.accountId !== event.account || payment.liveMode !== config.liveMode)
      throw new BadRequestException('Unexpected connected seller account.');
    if (terminal.includes(payment.status)) return { received: true };
    const result = await this.stripe(config.secretKey, 'checkout/sessions/' + checkoutId.data + '?expand[]=payment_intent.latest_charge', payment.accountId);
    const session = this.boundSession(payment, result);
    if (session.id !== checkoutId.data) throw fail('Stripe returned a different checkout session.');
    if (event.type === 'checkout.session.expired') {
      if (session.status === 'expired')
        await this.db.projectBookingPayment.updateMany({
          where: { id: payment.id, status: { in: ['CREATING', 'OPEN'] } },
          data: { status: 'EXPIRED', checkoutId: session.id },
        });
      return { received: true };
    }
    const intent = session.payment_intent;
    if (
      session.status !== 'complete' ||
      session.payment_status !== 'paid' ||
      !intent ||
      typeof intent === 'string' ||
      BigInt(intent.amount_received) !== payment.amountPaise
    )
      throw fail('Stripe has not confirmed the booking payment.');
    const charge = z.object({ refunded: z.boolean(), amount_refunded: z.number().int().nonnegative(), disputed: z.boolean() }).safeParse(intent.latest_charge);
    if (!charge.success) throw fail('Stripe did not return the confirmed charge.');
    await this.db.$transaction(async (tx) => {
      await this.projects.lockUnit(tx, payment.reservation.unitId);
      const current = await tx.projectBookingPayment.findUniqueOrThrow({ where: { id: payment.id } });
      if (terminal.includes(current.status)) return;
      const reservation = await tx.projectReservation.findUniqueOrThrow({
        where: { id: current.reservationId },
        include: {
          unit: { select: { label: true, tower: { select: { project: { select: { name: true } } } } } },
          lead: { select: { assignedToId: true } },
        },
      });
      const now = new Date();
      const needsReview =
        reservation.status !== 'HELD' ||
        !reservation.holdUntil ||
        reservation.holdUntil <= now ||
        charge.data.refunded ||
        charge.data.amount_refunded > 0 ||
        charge.data.disputed;
      await tx.projectBookingPayment.update({
        where: { id: current.id },
        data: { status: needsReview ? 'REVIEW' : 'PAID', checkoutId: session.id, intentId: intent.id, paidAt: now },
      });
      if (!needsReview) {
        const deal = await tx.deal.create({
          data: {
            organizationId: reservation.organizationId,
            leadId: reservation.leadId,
            agentId: reservation.lead.assignedToId,
            title: reservation.unit.tower.project.name + ' · ' + reservation.unit.label,
            dealValue: Number(reservation.pricePaise) / 100,
          },
        });
        await tx.projectReservation.update({ where: { id: reservation.id }, data: { status: 'BOOKED', dealId: deal.id } });
      }
      await this.record(tx, reservation.organizationId, reservation.id, needsReview ? 'project.booking.review' : 'project.booking.paid', event.id);
    });
    return { received: true };
  }

  private async reviewPayment(secretKey: string, seller: string, object: Record<string, unknown>) {
    const id = intentId.safeParse(object.payment_intent);
    if (!id.success) return;
    const payment = await this.db.projectBookingPayment.findUnique({
      where: { intentId: id.data },
      include: { reservation: { select: { unitId: true, organizationId: true } } },
    });
    if (!payment || payment.accountId !== seller || payment.status !== 'PAID') return;
    const intent = z
      .object({
        id: intentId,
        latest_charge: z.object({ amount_refunded: z.number().int().nonnegative(), disputed: z.boolean() }),
      })
      .safeParse(await this.stripe(secretKey, 'payment_intents/' + id.data + '?expand[]=latest_charge', seller));
    if (!intent.success || intent.data.id !== id.data) throw fail('Stripe did not return the project payment.');
    if (intent.data.latest_charge.amount_refunded === 0 && !intent.data.latest_charge.disputed) return;
    await this.db.$transaction(async (tx) => {
      await this.projects.lockUnit(tx, payment.reservation.unitId);
      const updated = await tx.projectBookingPayment.updateMany({ where: { id: payment.id, status: 'PAID' }, data: { status: 'REVIEW' } });
      if (updated.count) await this.record(tx, payment.reservation.organizationId, payment.reservationId, 'project.booking.review', id.data);
    });
  }

  private record(tx: Prisma.TransactionClient, organizationId: string, reservationId: string, action: string, providerReference: string) {
    return tx.auditLog.create({ data: { organizationId, action, entity: 'ProjectReservation', entityId: reservationId, meta: { providerReference } } });
  }
}
