import { ModulesService } from '../../core/features/modules.service';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHmac, timingSafeEqual } from 'crypto';
import PDFDocument from 'pdfkit';
import { Prisma, type Payment } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../core/settings/settings.service';
import { MailService } from '../../core/mail/mail.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { AuditService } from '../../core/audit/audit.service';
import { UsageService } from '../../core/usage/usage.service';
import { IntegrationFailedException } from '../../common/exceptions';
import type { RequestUser } from '../../common/decorators';
import { invoicePdfCopy, invoicePdfLanguage, invoiceText, registerInvoiceFonts } from '../invoices/invoice-pdf';
import { env } from '../../config/env';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import {
  MODULE_MINIMUM_PLAN,
  moduleAllowed,
  minimumPlanForModule,
  planIncludesModule,
  storedRolePermissions,
  type AppConfig,
  type BillingCheckoutInput,
  type BillingCredit,
  type BillingCreditReviewInput,
} from '@brokeriq/shared';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly usage: UsageService,
    private readonly subscriptions: SubscriptionAccessService,
  ) {}

  publicPlans() {
    return this.prisma.plan.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  }

  async overview(orgId: string) {
    const [sub, payments, limits, effectiveSubscription, manualGrants] = await Promise.all([
      this.prisma.subscription.findUnique({ where: { organizationId: orgId }, include: { plan: true } }),
      this.prisma.payment.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.usage.limits(orgId),
      this.subscriptions.resolve(orgId),
      this.subscriptions.list(orgId),
    ]);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [agents, activeListings, leadsPerMonth, aiCredits, automations, connectors] = await Promise.all([
      this.prisma.user.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
      this.prisma.listing.count({ where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null } }),
      this.prisma.lead.count({ where: { organizationId: orgId, createdAt: { gte: monthStart } } }),
      this.usage.count(orgId, 'ai'),
      this.prisma.automationRule.count({ where: { organizationId: orgId, isActive: true } }),
      this.prisma.connectorState.count({ where: { organizationId: orgId, status: { not: 'DISABLED' }, type: { in: ['EMAIL_INBOX', 'META_LEAD_ADS'] } } }),
    ]);
    const app = await this.settings.getAppConfig();
    return {
      serverTime: new Date().toISOString(),
      subscription: sub,
      effectiveSubscription,
      manualGrants,
      freeMode: app.monetization.freeMode,
      payments,
      limits,
      usage: { agents, activeListings, leadsPerMonth, aiCredits, automations, connectors },
      gstPercent: app.monetization.gstPercent,
      razorpayReady: await this.settings.isConfigured('razorpay'),
      stripeTestReady: await this.settings.isConfigured('stripe_test'),
    };
  }

  /** Separate held credit; it never changes the effective or purchased plan automatically. */
  paymentCredit(payment: Payment): BillingCredit | null {
    const meta = payment.meta as Record<string, unknown> | null;
    if (
      payment.status !== 'PAID' ||
      payment.purpose !== 'SUBSCRIPTION' ||
      !payment.organizationId ||
      !['EARLIER_DIFFERENT_PLAN_ORDER', 'SCHEDULED_DIFFERENT_PLAN_ORDER'].includes(String(meta?.entitlementReview))
    )
      return null;
    const credit = meta?.credit as BillingCredit | undefined;
    return credit ?? { initial: payment.amount, remaining: payment.amount, revision: 1, entries: [] };
  }

  async credits(orgId: string) {
    const rows = await this.prisma.payment.findMany({
      where: {
        organizationId: orgId,
        status: 'PAID',
        purpose: 'SUBSCRIPTION',
        OR: [
          { meta: { path: ['entitlementReview'], equals: 'EARLIER_DIFFERENT_PLAN_ORDER' } },
          { meta: { path: ['entitlementReview'], equals: 'SCHEDULED_DIFFERENT_PLAN_ORDER' } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((p) => ({
      id: p.id,
      invoiceNumber: p.invoiceNumber,
      currency: p.currency,
      provider: p.provider,
      planName: String((p.meta as Record<string, unknown>)?.planName ?? ''),
      createdAt: p.createdAt,
      credit: this.paymentCredit(p)!,
    }));
  }

  async reviewCredit(actor: RequestUser, orgId: string, paymentId: string, input: BillingCreditReviewInput) {
    if (actor.role !== 'SUPER_ADMIN') throw new NotFoundException('Credit review is not available for this account');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'billing:' + orgId}))`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!payment || payment.organizationId !== orgId) throw new NotFoundException('Payment not found');
      const credit = this.paymentCredit(payment);
      if (!credit) throw new BadRequestException('No held credit exists for this payment');
      const prior = credit.entries.find((e) => e.idempotencyKey === input.idempotencyKey);
      if (prior) {
        if (['action', 'amount', 'reference', 'reason'].some((k) => prior[k as keyof typeof prior] !== input[k as keyof typeof input]))
          throw new ConflictException('Credit review request changed; refresh before retrying');
        return { credit, duplicate: true };
      }
      if (credit.revision !== input.revision) throw new ConflictException('Credit changed; refresh and review again');
      if (
        !Number.isSafeInteger(input.amount) ||
        input.amount < 0 ||
        input.amount > credit.remaining ||
        (input.action === 'KEEP' ? input.amount !== 0 : input.amount === 0 || input.reference.trim().length < 3)
      )
        throw new BadRequestException('Invalid credit adjustment');
      const entry = { ...input, actorId: actor.id, at: new Date().toISOString() };
      const next = { ...credit, remaining: credit.remaining - input.amount, revision: credit.revision + 1, entries: [...credit.entries, entry] };
      await tx.payment.update({
        where: { id: payment.id },
        data: { meta: { ...(payment.meta as Prisma.InputJsonObject), credit: next as unknown as Prisma.InputJsonValue } },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          organizationId: orgId,
          action: 'billing.credit.review',
          entity: 'Payment',
          entityId: payment.id,
          meta: {
            action: input.action,
            amount: input.amount,
            remaining: next.remaining,
            reference: input.reference,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      return { credit: next, duplicate: false };
    });
  }

  async accessOverview(orgId: string) {
    const [effective, app] = await Promise.all([this.subscriptions.resolve(orgId), this.settings.getAppConfig()]);
    return {
      planCode: effective.plan.code,
      freeMode: app.monetization.freeMode,
      lockedModules: app.monetization.freeMode
        ? []
        : Object.entries(MODULE_MINIMUM_PLAN)
            .filter(([key]) => !planIncludesModule(effective.plan.code, key))
            .map(([key, minimumPlan]) => ({ key, minimumPlan })),
    };
  }

  async requestAccess(user: RequestUser, moduleKey: string) {
    if (!user.orgId || !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role)) throw new BadRequestException('Firm membership is required');
    const role = user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role;
    const grants = user.rolePermissions ?? (role === 'SUB_BROKER_ADMIN' ? user.delegatedPermissions : undefined);
    const policies = await this.modulePolicy.all();
    if (!Object.hasOwn(MODULE_MINIMUM_PLAN, moduleKey) || !moduleAllowed(policies, moduleKey, role) || (grants && !grants.includes(`${moduleKey}:view`)))
      throw new NotFoundException('Module not available for this account');
    const access = await this.accessOverview(user.orgId);
    if (access.freeMode || !access.lockedModules.some((x) => x.key === moduleKey)) return { requested: false, alreadyAvailable: true };
    const orgId = user.orgId,
      day = new Date().toISOString().slice(0, 10),
      key = `billing-access:${orgId}:${user.id}:${moduleKey}:${day}`;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
      if (await tx.job.findUnique({ where: { key } })) return { requested: true, duplicate: true };
      const admins = await tx.user.findMany({
        where: { organizationId: orgId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null },
        select: { id: true, role: true, delegatedPermissions: true, locale: true },
      });
      let recipients = 0;
      for (const admin of admins) {
        const permissions = storedRolePermissions(admin.role, admin.delegatedPermissions);
        if (permissions && !permissions.includes('billing:view')) continue;
        await tx.notification.create({
          data: {
            userId: admin.id,
            kind: 'SYSTEM',
            title: invoicePdfCopy(invoicePdfLanguage(admin.locale ?? 'en'))('Plan access requested'),
            body: `${moduleKey} · ${minimumPlanForModule(moduleKey)}`,
            link: '/broker/billing',
            data: { billingNotice: true, orgId, moduleKey, requesterId: user.id },
          },
        });
        recipients++;
      }
      if (!recipients) throw new BadRequestException('No authorized firm admin is available for this request');
      await tx.job.create({
        data: { type: 'billing.access-request', key, payload: { orgId, requesterId: user.id, moduleKey }, status: 'DONE', maxAttempts: 1 },
      });
      await tx.auditLog.create({
        data: { actorId: user.id, actorRole: role, organizationId: orgId, action: 'billing.access.request', entity: 'Module', entityId: moduleKey },
      });
      return { requested: true, duplicate: false };
    });
  }

  private async rzp() {
    return this.settings.require('razorpay', null, 'Online payment अभी उपलब्ध नहीं है — Super Admin → Settings → Integrations → Razorpay में keys जोड़ें।');
  }

  private async createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
    const v = await this.rzp();
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
      headers: { Authorization: 'Basic ' + Buffer.from(`${v.keyId}:${v.keySecret}`).toString('base64'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new IntegrationFailedException('razorpay', data?.error?.description ?? `HTTP ${res.status}`);
    if (!/^order_[A-Za-z0-9]+$/.test(String(data?.id ?? '')) || data.amount !== amountPaise || data.currency !== 'INR')
      throw new IntegrationFailedException('razorpay', 'Provider order does not match requested payment');
    return { order: data, keyId: String(v.keyId) };
  }

  private async applyCoupon(code: string | undefined, amount: number, tx: Prisma.TransactionClient = this.prisma) {
    if (!code) return { amount, coupon: null };
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-coupon:${code.toUpperCase()}`}))`;
    const c = await tx.coupon.findUnique({ where: { code: code.toUpperCase() } });
    if (!c || !c.isActive || (c.validUntil && c.validUntil < new Date()) || (c.maxRedemptions && c.redeemed >= c.maxRedemptions))
      throw new BadRequestException('Coupon valid नहीं है');
    const reserved = c.maxRedemptions ? await tx.payment.count({ where: { couponCode: c.code, status: { in: ['CREATED', 'FAILED'] } } }) : 0;
    if (c.maxRedemptions && c.redeemed + reserved >= c.maxRedemptions)
      throw new BadRequestException('Coupon capacity is reserved by existing checkout attempts');
    const off = c.percentOff ? (amount * c.percentOff) / 100 : (c.amountOff ?? 0);
    return { amount: Math.max(0, Math.round((amount - off) * 100) / 100), coupon: c.code };
  }

  async prepareSubscriptionPayment(user: RequestUser, orgId: string, input: BillingCheckoutInput, provider = 'RAZORPAY') {
    const app = await this.settings.getAppConfig();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
      if (input.idempotencyKey) {
        const old = await tx.payment.findUnique({ where: { organizationId_checkoutKey: { organizationId: orgId, checkoutKey: input.idempotencyKey } } });
        if (old) {
          const m = (old.meta ?? {}) as Record<string, unknown>;
          if (
            old.provider !== provider ||
            m.planCode !== input.planCode ||
            old.billingCycle !== input.cycle ||
            (old.couponCode ?? '') !== (input.coupon?.toUpperCase() ?? '')
          )
            throw new ConflictException('Checkout request key belongs to different plan options');
          return { payment: old, planName: String(m.planName ?? input.planCode), siteName: String(m.siteName ?? app.siteName) };
        }
      }
      const plan = await tx.plan.findUnique({ where: { code: input.planCode } });
      if (!plan?.isActive) throw new NotFoundException('Plan नहीं मिला');
      const base = input.cycle === 'YEARLY' ? plan.priceYearly : plan.priceMonthly;
      if (!Number.isFinite(base) || base <= 0) throw new BadRequestException('Free plan के लिए payment नहीं चाहिए');
      const { amount, coupon } = await this.applyCoupon(input.coupon, base, tx);
      const totalPaise = Math.round(amount * 100 * (1 + app.monetization.gstPercent / 100));
      if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) throw new BadRequestException('A positive payment amount is required');
      const payment = await tx.payment.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          purpose: 'SUBSCRIPTION',
          provider,
          checkoutKey: input.idempotencyKey,
          planId: plan.id,
          billingCycle: input.cycle,
          amount: totalPaise,
          couponCode: coupon,
          meta: { base, discounted: amount, gstPercent: app.monetization.gstPercent, planCode: plan.code, planName: plan.name, siteName: app.siteName },
        },
      });
      return { payment, planName: plan.name, siteName: app.siteName };
    });
  }

  async checkout(user: RequestUser, orgId: string, input: BillingCheckoutInput) {
    const credentials = await this.rzp();
    const { payment, planName, siteName } = await this.prepareSubscriptionPayment(user, orgId, input);
    let orderId = payment.razorpayOrderId;
    if (!orderId) {
      // Commit the send marker before network I/O. An interrupted ambiguous request must not create another order blindly.
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-checkout:${payment.id}`}))`;
        const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
        if (current.razorpayOrderId) {
          orderId = current.razorpayOrderId;
          return;
        }
        const meta = (current.meta ?? {}) as Record<string, Prisma.InputJsonValue>;
        if (meta.checkoutState === 'SENDING' || meta.checkoutState === 'UNCERTAIN')
          throw new ConflictException('Previous checkout needs provider review before retry');
        await tx.payment.update({ where: { id: payment.id }, data: { meta: { ...meta, checkoutState: 'SENDING' } } });
      });
      if (!orderId) {
        try {
          const { order } = await this.createOrder(payment.amount, payment.id, { paymentId: payment.id, orgId, plan: input.planCode });
          orderId = String(order.id);
          await this.prisma.payment.update({
            where: { id: payment.id },
            data: { razorpayOrderId: orderId, meta: { ...((payment.meta ?? {}) as Prisma.InputJsonObject), checkoutState: 'CREATED' } },
          });
        } catch (error) {
          await this.prisma.payment.update({
            where: { id: payment.id },
            data: { meta: { ...((payment.meta ?? {}) as Prisma.InputJsonObject), checkoutState: 'UNCERTAIN' } },
          });
          throw error;
        }
      }
    }
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return {
      keyId: String(credentials.keyId),
      orderId,
      amount: payment.amount,
      currency: payment.currency,
      name: siteName,
      description: `${planName} plan (${input.cycle.toLowerCase()})`,
      prefill: { name: u.name, email: u.email, contact: u.phone ?? '' },
    };
  }

  async boostCheckout(user: RequestUser, listingId: string, weeks: number) {
    const listing = await this.prisma.listing.findFirst({
      where: { id: listingId, deletedAt: null, status: 'ACTIVE', OR: [{ postedById: user.id }, ...(user.orgId ? [{ organizationId: user.orgId }] : [])] },
    });
    if (!listing) throw new NotFoundException('Live listing नहीं मिली');
    const app = await this.settings.getAppConfig();
    const total = Math.round(app.monetization.boostPricePerWeek * weeks * (1 + app.monetization.gstPercent / 100));
    const payment = await this.prisma.payment.create({
      data: { organizationId: user.orgId, userId: user.id, purpose: 'BOOST', listingId, amount: total * 100, meta: { weeks } },
    });
    const { order, keyId } = await this.createOrder(total * 100, payment.id, { paymentId: payment.id, listingId });
    await this.prisma.payment.update({ where: { id: payment.id }, data: { razorpayOrderId: order.id } });
    return { keyId, orderId: order.id, amount: total * 100, currency: 'INR', name: app.siteName, description: `Featured boost · ${weeks} week(s)` };
  }

  async verify(input: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }, actor?: RequestUser) {
    const v = await this.rzp();
    const expected = createHmac('sha256', String(v.keySecret)).update(`${input.razorpay_order_id}|${input.razorpay_payment_id}`).digest('hex');
    if (expected.length !== input.razorpay_signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(input.razorpay_signature)))
      throw new BadRequestException('Payment verification failed');
    // A signed Checkout response proves identity, not capture. Query the provider before granting access.
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(input.razorpay_payment_id)}`, {
      headers: { Authorization: 'Basic ' + Buffer.from(`${v.keyId}:${v.keySecret}`).toString('base64') },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!response.ok) throw new IntegrationFailedException('razorpay', 'Payment capture could not be verified');
    const entity = (await response.json()) as any;
    if (entity.id !== input.razorpay_payment_id || entity.order_id !== input.razorpay_order_id || entity.status !== 'captured' || !entity.captured)
      throw new BadRequestException('Payment is not captured');
    const payment = await this.prisma.payment.findUnique({ where: { razorpayOrderId: input.razorpay_order_id } });
    const allowed =
      !actor ||
      actor.role === 'SUPER_ADMIN' ||
      (payment?.purpose === 'SUBSCRIPTION'
        ? actor.role === 'BROKER_ADMIN' && actor.orgId === payment.organizationId && (!actor.rolePermissions || actor.rolePermissions.includes('billing:view'))
        : payment?.userId === actor.id || (actor.role === 'BROKER_ADMIN' && actor.orgId === payment?.organizationId));
    if (!payment || !allowed) throw new NotFoundException('Order not found');
    return this.settlePayment(payment.id, { provider: 'RAZORPAY', providerPaymentId: entity.id, amount: entity.amount, currency: entity.currency });
  }

  async webhook(rawBody: Buffer | undefined, signature: string | undefined, body: any) {
    const v = await this.rzp();
    if (!rawBody?.length) throw new BadRequestException('Raw webhook body is required');
    const expected = createHmac('sha256', String(v.webhookSecret)).update(rawBody).digest('hex');
    if (!signature || expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature)))
      throw new BadRequestException('bad signature');
    // Parse exactly the signed bytes. Never settle a separately supplied unsigned body.
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid webhook');
    }
    const entity = body?.payload?.payment?.entity;
    const eventId = entity?.id ? `${body.event}:${entity.id}` : null;
    if (!entity?.id || !entity.order_id || !eventId) return { ok: true };
    const configuration = await this.settings.getAppConfig();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rzp-event:${eventId}`}))`;
      const previous = await tx.webhookEvent.findUnique({ where: { provider_externalId: { provider: 'razorpay', externalId: eventId } } });
      if (previous?.status === 'PROCESSED') return { ok: true };
      const event =
        previous ??
        (await tx.webhookEvent.create({ data: { provider: 'razorpay', externalId: eventId, payload: { event: body.event, paymentId: entity.id } } }));
      const payment = await tx.payment.findUnique({ where: { razorpayOrderId: entity.order_id } });
      if (payment && ['payment.captured', 'order.paid'].includes(body.event)) {
        if (entity.status !== 'captured' || !entity.captured) throw new BadRequestException('Payment is not captured');
        await this.settlePayment(
          payment.id,
          { provider: 'RAZORPAY', providerPaymentId: entity.id, amount: entity.amount, currency: entity.currency, eventId },
          tx,
          configuration,
        );
      } else if (payment && body.event === 'payment.failed') {
        await tx.payment.updateMany({ where: { id: payment.id, status: 'CREATED', provider: 'RAZORPAY' }, data: { status: 'FAILED' } });
      }
      await tx.webhookEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date() } });
      return { ok: true };
    });
  }

  /** Durable financial mutation and receipt outbox commit together; no provider I/O inside this transaction. */
  async settlePayment(
    paymentId: string,
    proof: { provider: string; providerPaymentId: string; amount: number; currency: string; paidAt?: Date; eventId?: string },
    tx?: Prisma.TransactionClient,
    configuration?: AppConfig,
  ): Promise<{ ok: true; payment: Payment }> {
    if (!tx) {
      const snapshot = await this.settings.getAppConfig();
      return this.prisma.$transaction((t) => this.settlePayment(paymentId, proof, t, snapshot), { maxWait: 10000, timeout: 20000 });
    }
    // Every query after opening the transaction must use its connection. A cold
    // Settings cache otherwise starves a small pool during concurrent retries.
    if (!configuration) throw new Error('Settlement requires a preloaded billing configuration snapshot');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-capture:${proof.provider}:${proof.providerPaymentId}`}))`;
    let payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.organizationId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${payment.organizationId}`}))`;
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${payment.id} FOR UPDATE`;
    payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (
      payment.provider !== proof.provider ||
      payment.amount !== proof.amount ||
      payment.currency.toUpperCase() !== proof.currency?.toUpperCase() ||
      !proof.providerPaymentId
    )
      throw new BadRequestException('Captured payment amount, currency or provider does not match');
    const storedId = proof.provider === 'STRIPE_TEST' ? payment.stripePaymentIntentId : payment.razorpayPaymentId;
    if (payment.status === 'PAID') {
      if (storedId !== proof.providerPaymentId) throw new ConflictException('Payment already settled with a different capture');
      return { ok: true, payment };
    }
    if (payment.status === 'REFUNDED') throw new ConflictException('Refunded payment cannot be reactivated');
    const duplicate = await tx.payment.findFirst({
      where: {
        id: { not: payment.id },
        provider: proof.provider,
        ...(proof.provider === 'STRIPE_TEST' ? { stripePaymentIntentId: proof.providerPaymentId } : { razorpayPaymentId: proof.providerPaymentId }),
      },
    });
    if (duplicate) throw new ConflictException('Capture already belongs to another payment');
    if (payment.couponCode) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-coupon:${payment.couponCode}`}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('billing:invoice-sequence'))`;
    const app = configuration;
    const now = new Date();
    const prefix = `${app.monetization.invoicePrefix}-${now.getUTCFullYear()}-`;
    let sequence = (await tx.payment.count({ where: { invoiceNumber: { not: null } } })) + 1;
    let invoiceNumber = `${prefix}${String(sequence).padStart(5, '0')}`;
    while (await tx.payment.findUnique({ where: { invoiceNumber } })) invoiceNumber = `${prefix}${String(++sequence).padStart(5, '0')}`;
    let meta = (payment.meta ?? {}) as Prisma.InputJsonObject;
    if (payment.purpose === 'SUBSCRIPTION' && payment.organizationId && payment.planId) {
      const current = await tx.subscription.findUnique({ where: { organizationId: payment.organizationId } });
      const latest = await tx.payment.findFirst({
        where: { organizationId: payment.organizationId, purpose: 'SUBSCRIPTION', status: 'PAID', id: { not: payment.id } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const olderDifferentPlan =
        current &&
        current.planId !== payment.planId &&
        latest &&
        (latest.createdAt > payment.createdAt || (latest.createdAt.valueOf() === payment.createdAt.valueOf() && latest.id > payment.id));
      const pendingDifferentPlan = current?.status === 'ACTIVE' && current.currentPeriodStart > now && current.planId !== payment.planId;
      if (olderDifferentPlan || pendingDifferentPlan)
        meta = {
          ...meta,
          entitlementReview: pendingDifferentPlan ? 'SCHEDULED_DIFFERENT_PLAN_ORDER' : 'EARLIER_DIFFERENT_PLAN_ORDER',
          credit: { initial: payment.amount, remaining: payment.amount, revision: 1, entries: [] },
        };
      else {
        const trialEnd =
          current?.status === 'TRIALING' && current.currentPeriodStart <= now
            ? Math.min(current.trialEndsAt?.valueOf() ?? Infinity, current.currentPeriodEnd?.valueOf() ?? Infinity)
            : NaN;
        if (Number.isFinite(trialEnd) && trialEnd > now.valueOf()) {
          // Preserve the original trial once; its immutable signup claim is not renewed.
          await tx.planGrant.upsert({
            where: { organizationId_requestKey: { organizationId: payment.organizationId, requestKey: 'preserved-signup-trial:' + current!.id } },
            create: {
              organizationId: payment.organizationId,
              planId: current!.planId,
              source: 'SIGNUP_TRIAL',
              startsAt: current!.currentPeriodStart,
              endsAt: new Date(trialEnd),
              reason: 'Preserved original signup trial before purchased term',
              createdById: payment.userId,
              requestKey: 'preserved-signup-trial:' + current!.id,
            },
            update: {},
          });
        }
        const trials = await tx.planGrant.findMany({
          where: {
            organizationId: payment.organizationId,
            source: { in: ['ACTIVATION_TRIAL', 'SIGNUP_TRIAL'] },
            revokedAt: null,
            startsAt: { lte: now },
            endsAt: { gt: now },
          },
        });
        const paidNotBefore = Math.max(now.valueOf(), ...trials.map((g) => g.endsAt.valueOf()));
        const continuing = current?.planId === payment.planId && current.status === 'ACTIVE' && current.currentPeriodEnd && current.currentPeriodEnd > now;
        const start = new Date(Math.max(continuing ? current.currentPeriodEnd!.valueOf() : now.valueOf(), paidNotBefore));
        const periodStart = continuing ? current.currentPeriodStart : start;
        const end = new Date(start);
        // Calendar terms clamp to the final day instead of skipping February from Jan31.
        const day = end.getUTCDate();
        end.setUTCDate(1);
        if (payment.billingCycle === 'YEARLY') end.setUTCFullYear(end.getUTCFullYear() + 1);
        else end.setUTCMonth(end.getUTCMonth() + 1);
        const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
        end.setUTCDate(Math.min(day, last));
        await tx.subscription.upsert({
          where: { organizationId: payment.organizationId },
          create: {
            organizationId: payment.organizationId,
            planId: payment.planId,
            status: 'ACTIVE',
            billingCycle: payment.billingCycle ?? 'MONTHLY',
            currentPeriodStart: periodStart,
            currentPeriodEnd: end,
          },
          update: {
            planId: payment.planId,
            status: 'ACTIVE',
            billingCycle: payment.billingCycle ?? 'MONTHLY',
            currentPeriodStart: periodStart,
            currentPeriodEnd: end,
            cancelAtPeriodEnd: false,
            trialEndsAt: null,
          },
        });
      }
    }
    if (payment.purpose === 'BOOST' && payment.listingId) {
      const weeks = Number((payment.meta as any)?.weeks ?? 1);
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) throw new BadRequestException('Invalid boost period');
      await tx.$queryRaw`SELECT id FROM "Listing" WHERE id=${payment.listingId} FOR UPDATE`;
      const listing = await tx.listing.findUniqueOrThrow({ where: { id: payment.listingId } });
      const start = listing.featuredUntil && listing.featuredUntil > now ? listing.featuredUntil : now;
      await tx.listing.update({ where: { id: listing.id }, data: { isFeatured: true, featuredUntil: new Date(start.valueOf() + weeks * 7 * 86400000) } });
    }
    const paid = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'PAID',
        invoiceNumber,
        paidAt: proof.paidAt ?? now,
        meta,
        ...(proof.provider === 'STRIPE_TEST' ? { stripePaymentIntentId: proof.providerPaymentId } : { razorpayPaymentId: proof.providerPaymentId }),
      },
    });
    if (payment.couponCode) await tx.coupon.updateMany({ where: { code: payment.couponCode }, data: { redeemed: { increment: 1 } } });
    await tx.job.createMany({
      data: [
        {
          key: `billing-payment-receipt:${payment.id}`,
          type: 'billing.payment.receipt',
          payload: { paymentId: payment.id, orgId: payment.organizationId },
          maxAttempts: 1,
        },
      ],
      skipDuplicates: true,
    });
    if (payment.organizationId) {
      const admins = await tx.user.findMany({
        where: { organizationId: payment.organizationId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null },
        select: { id: true, role: true, delegatedPermissions: true, locale: true },
      });
      for (const admin of admins) {
        const permissions = storedRolePermissions(admin.role, admin.delegatedPermissions);
        if (permissions && !permissions.includes('billing:view')) continue;
        const note = await tx.notification.create({
          data: {
            userId: admin.id,
            kind: 'SYSTEM',
            title: invoicePdfCopy(invoicePdfLanguage(admin.locale ?? 'en'))(
              meta.entitlementReview ? 'Payment received — review required' : 'Payment confirmed',
            ),
            body: `${invoiceNumber} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: payment.currency, minimumFractionDigits: 2 }).format(payment.amount / 100)}`,
            link: '/broker/billing',
            data: { billingNotice: true, orgId: payment.organizationId },
          },
        });
        await tx.job.create({
          data: {
            key: `billing-payment-notification:${note.id}`,
            type: 'billing.payment.notification',
            payload: { notificationId: note.id, orgId: payment.organizationId },
            maxAttempts: 1,
          },
        });
      }
    }
    await tx.auditLog.create({
      data: {
        actorId: payment.userId,
        organizationId: payment.organizationId,
        action: 'payment.paid',
        entity: 'Payment',
        entityId: payment.id,
        meta: { amount: payment.amount, provider: proof.provider, invoiceNumber, requiresReview: Boolean(meta.entitlementReview) },
      },
    });
    return { ok: true, payment: paid };
  }

  async cancel(orgId: string, cancel: boolean, actor?: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
      const sub = await tx.subscription.findUnique({ where: { organizationId: orgId } });
      if (!sub) throw new NotFoundException();
      const result = await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: cancel } });
      await tx.auditLog.create({
        data: {
          actorId: actor?.id,
          actorRole: actor?.role,
          organizationId: orgId,
          action: 'billing.subscription.cancel_at_end',
          entity: 'Subscription',
          entityId: sub.id,
          meta: { cancel },
        },
      });
      return result;
    });
  }

  /** Script-shaped localized billing document; test receipts never assert a real charge. */
  async invoicePdf(payment: Payment, language = 'en'): Promise<Buffer> {
    if (payment.status !== 'PAID') throw new BadRequestException('Invoice सिर्फ paid payments का बनता है');
    const lang = invoicePdfLanguage(language),
      t = invoicePdfCopy(lang);
    const app = await this.settings.getAppConfig();
    const org = payment.organizationId ? await this.prisma.organization.findUnique({ where: { id: payment.organizationId } }) : null;
    const plan = payment.planId ? await this.prisma.plan.findUnique({ where: { id: payment.planId } }) : null;
    const meta = (payment.meta ?? {}) as Record<string, unknown>,
      total = payment.amount / 100;
    const gstPct = Number(meta.gstPercent ?? app.monetization.gstPercent),
      taxable = Math.round((total / (1 + gstPct / 100)) * 100) / 100;
    const money = (n: number) =>
      new Intl.NumberFormat(`${lang}-IN`, { style: 'currency', currency: payment.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 44, lang: `${lang}-IN` }),
        chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      try {
        registerInvoiceFonts(doc);
        const text = (value: string, options: Parameters<typeof invoiceText>[2] = {}) => invoiceText(doc, value, options);
        const row = (label: string, value: string, bold = false) => {
          const y = doc.y;
          const left = text(label, { x: lang === 'ur' ? 218 : 44, y, width: 330, bold, align: lang === 'ur' ? 'right' : 'left' });
          const right = text(value, { x: lang === 'ur' ? 44 : 391, y, width: 160, bold, align: lang === 'ur' ? 'left' : 'right' });
          doc.y = Math.max(left, right) + 5;
          doc.x = 44;
        };
        text(app.monetization.companyName || app.siteName, { size: 20, bold: true, color: app.primaryColor });
        if (app.monetization.companyAddress) text(app.monetization.companyAddress, { size: 9 });
        if (app.monetization.companyGstin) text(`GSTIN: ${app.monetization.companyGstin}`, { size: 9 });
        doc.y += 14;
        text(t(payment.provider === 'STRIPE_TEST' ? 'Test checkout' : gstPct > 0 ? 'TAX INVOICE' : 'INVOICE'), { size: 16, bold: true });
        if (payment.provider === 'STRIPE_TEST') text(t('No real charge. Not a tax invoice.'), { size: 10, bold: true, color: '#9a3412' });
        row(t('Invoice'), payment.invoiceNumber ?? '—');
        row(t('Date'), new Intl.DateTimeFormat(`${lang}-IN`, { timeZone: 'Asia/Kolkata' }).format(payment.paidAt ?? payment.createdAt));
        doc.y += 10;
        text(t('Billed to'), { bold: true });
        if (org) {
          text(org.name);
          if (org.address) text(org.address);
          if (org.gstNumber) text(`GSTIN: ${org.gstNumber}`);
        }
        doc.y += 12;
        const planName = typeof meta.planName === 'string' ? meta.planName : (plan?.name ?? t('Plan'));
        row(
          payment.purpose === 'SUBSCRIPTION' ? `${planName} · ${t(payment.billingCycle === 'YEARLY' ? 'Yearly' : 'Monthly')}` : t('Listing boost'),
          money(taxable),
        );
        if (payment.couponCode) row(t('Coupon'), payment.couponCode);
        row(`${t('GST')} ${gstPct}%`, money(Math.round((total - taxable) * 100) / 100));
        row(t('Paid'), money(total), true);
        doc.y += 12;
        text(`${t('Reference')}: ${payment.stripePaymentIntentId ?? payment.razorpayPaymentId ?? '—'}`, { size: 9 });
        text(t('This is a computer generated invoice.'), { size: 9, color: '#64748b' });
        doc.end();
      } catch (error) {
        doc.destroy();
        reject(error);
      }
    });
  }

  // ------------------------------------------------------------------ lifecycle
  @Cron('0 15 * * * *')
  async expireSubscriptions() {
    if (!(await this.modulePolicy.enabled('billing'))) return;
    if (!env().JOBS_ENABLED) return;
    const now = new Date();
    const expired = await this.prisma.subscription.findMany({
      where: {
        OR: [
          { status: 'ACTIVE', currentPeriodEnd: { lt: now } },
          { status: 'TRIALING', trialEndsAt: { lt: now } },
        ],
      },
      include: { plan: true },
    });
    for (const s of expired) {
      if (s.plan.priceMonthly === 0) continue;
      const changed = await this.prisma.subscription.updateMany({
        where: { id: s.id, status: s.status, currentPeriodEnd: s.currentPeriodEnd, trialEndsAt: s.trialEndsAt },
        data: { status: 'EXPIRED' },
      });
      if (!changed.count) continue;
    }
  }
}
