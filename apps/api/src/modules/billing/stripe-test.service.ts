import { BadRequestException, ConflictException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Payment } from '@prisma/client';
import { ErrorCode } from '@brokeriq/shared';
import { z } from 'zod';
import { AppException, IntegrationFailedException } from '../../common/exceptions';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { SettingsService } from '../../core/settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { BillingService } from './billing.service';

export const STRIPE_TEST_API_VERSION = '2026-11-18.endive';
const PROVIDER = 'STRIPE_TEST';
const EVENT_PROVIDER = 'stripe_test';
const SUPPORTED = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
]);

export function assertStripeTestCredentials(values: Record<string, unknown>) {
  if (!/^sk_test_[A-Za-z0-9_]{8,}$/.test(String(values.secretKey ?? '')))
    throw new BadRequestException('Stripe test mode requires a test secret key. Live charging is disabled.');
  if (!/^whsec_[A-Za-z0-9_]{8,}$/.test(String(values.webhookSecret ?? ''))) throw new BadRequestException('Stripe test webhook signing secret is required.');
}

/** Verify the exact bytes before JSON parsing; ignore unsigned header debug metadata. */
export function verifyStripeTestSignature(rawBody: Buffer | undefined, header: string | undefined, secret: string, now = Date.now()) {
  if (!rawBody?.length || !header || header.length > 8192) throw new BadRequestException('Invalid Stripe webhook signature.');
  const entries = header.split(',').map((entry) => entry.trim().split('='));
  const timestamps = entries.filter(([key]) => key === 't').map(([, value]) => value);
  if (timestamps.length !== 1 || !/^\d{1,12}$/.test(timestamps[0] ?? '')) throw new BadRequestException('Invalid Stripe webhook timestamp.');
  const timestamp = Number(timestamps[0]);
  if (Math.abs(now / 1000 - timestamp) > 300) throw new BadRequestException('Expired Stripe webhook signature.');
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  const accepted = entries
    .filter(([key, value]) => key === 'v1' && /^[a-fA-F0-9]{64}$/.test(value ?? ''))
    .some(([, value]) => timingSafeEqual(expected, Buffer.from(value, 'hex')));
  if (!accepted) throw new BadRequestException('Invalid Stripe webhook signature.');
}

const eventSchema = z.object({
  id: z
    .string()
    .regex(/^evt_[A-Za-z0-9_]+$/)
    .max(255),
  object: z.literal('event'),
  type: z.string().max(150),
  livemode: z.literal(false),
  created: z.number().int().nonnegative(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});

const sessionSchema = z.object({
  id: z
    .string()
    .regex(/^cs_test_[A-Za-z0-9_]+$/)
    .max(255),
  object: z.literal('checkout.session'),
  livemode: z.literal(false),
  mode: z.literal('payment'),
  status: z.enum(['open', 'complete', 'expired']),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  amount_total: z.number().int().nonnegative(),
  currency: z.string().length(3),
  client_reference_id: z.string(),
  metadata: z.record(z.string(), z.string()),
  payment_intent: z.union([z.string(), z.object({ id: z.string(), livemode: z.literal(false), status: z.string() })]).nullable(),
  url: z.string().nullable().optional(),
  expires_at: z.number().int().optional(),
});
type StripeSession = z.infer<typeof sessionSchema>;
type CheckoutInput = { planCode: string; cycle: 'MONTHLY' | 'YEARLY'; coupon?: string; idempotencyKey?: string };

export function validateStripeSessionBinding(session: StripeSession, payment: Payment) {
  if (
    payment.provider !== PROVIDER ||
    payment.purpose !== 'SUBSCRIPTION' ||
    session.client_reference_id !== payment.id ||
    session.metadata.paymentId !== payment.id ||
    session.metadata.organizationId !== payment.organizationId ||
    session.metadata.billingEnvironment !== 'test' ||
    session.amount_total !== payment.amount ||
    session.currency.toUpperCase() !== payment.currency.toUpperCase() ||
    (payment.stripeCheckoutSessionId && payment.stripeCheckoutSessionId !== session.id)
  )
    throw new BadRequestException('Stripe session does not match the stored payment.');
}

/** Explicit test-only bridge. Webhooks, never browser return URLs, confirm payment. */
@Injectable()
export class StripeTestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly billing: BillingService,
  ) {}

  private async credentials() {
    const values = await this.settings.require(EVENT_PROVIDER);
    assertStripeTestCredentials(values);
    return { secretKey: String(values.secretKey), webhookSecret: String(values.webhookSecret) };
  }

  private async request(secretKey: string, path: string, form?: URLSearchParams, idempotencyKey?: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`https://api.stripe.com/v1/${path}`, {
        method: form ? 'POST' : 'GET',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Stripe-Version': STRIPE_TEST_API_VERSION,
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        ...(form ? { body: form.toString() } : {}),
      });
    } catch {
      throw new IntegrationFailedException(EVENT_PROVIDER, 'Test checkout connection failed. Retry the same payment attempt.');
    }
    if (!response.ok)
      throw new IntegrationFailedException(EVENT_PROVIDER, `Test checkout returned HTTP ${response.status}. Retry or review integration settings.`);
    try {
      return await response.json();
    } catch {
      throw new IntegrationFailedException(EVENT_PROVIDER, 'Invalid test checkout response.');
    }
  }

  private session(value: unknown): StripeSession {
    const parsed = sessionSchema.safeParse(value);
    if (!parsed.success) throw new IntegrationFailedException(EVENT_PROVIDER, 'Expected a valid test-mode Checkout Session. Live charging is disabled.');
    return parsed.data;
  }

  private checkoutUrl(session: StripeSession) {
    if (session.status !== 'open' || !session.url) {
      if (session.payment_status === 'paid' || session.status === 'complete')
        throw new ConflictException('Payment confirmation is pending. Refresh billing; do not start another checkout for this payment.');
      throw new ConflictException('This checkout has expired. Refresh billing before starting a new attempt.');
    }
    let url: URL;
    try {
      url = new URL(session.url);
    } catch {
      throw new IntegrationFailedException(EVENT_PROVIDER, 'Invalid test checkout URL.');
    }
    if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com' || url.username || url.password || url.port)
      throw new IntegrationFailedException(EVENT_PROVIDER, 'Invalid test checkout URL.');
    return url.toString();
  }

  async checkout(user: RequestUser, orgId: string, input: CheckoutInput) {
    if ((await this.settings.getAppConfig()).monetization.freeMode)
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FEATURE_DISABLED, 'Paid checkout is disabled while free mode is active.', { feature: 'billing' });
    const credentials = await this.credentials();
    const prepared = await this.billing.prepareSubscriptionPayment(user, orgId, input, PROVIDER);
    const payment = prepared.payment;
    if (payment.provider !== PROVIDER || payment.organizationId !== orgId || payment.userId !== user.id)
      throw new ConflictException('Checkout belongs to another payment attempt.');
    if (payment.status !== 'CREATED') throw new ConflictException('This payment attempt is no longer pending. Refresh billing before retrying.');

    let session: StripeSession;
    if (payment.stripeCheckoutSessionId) {
      if (!/^cs_test_[A-Za-z0-9_]+$/.test(payment.stripeCheckoutSessionId)) throw new BadRequestException('Invalid stored test checkout.');
      session = this.session(await this.request(credentials.secretKey, `checkout/sessions/${encodeURIComponent(payment.stripeCheckoutSessionId)}`));
    } else {
      const base = new URL(env().PUBLIC_WEB_URL);
      if (base.username || base.password || !['https:', 'http:'].includes(base.protocol)) throw new BadRequestException('Invalid public billing URL.');
      const success = new URL('/broker/billing', base);
      success.searchParams.set('checkout', 'returned');
      success.searchParams.set('payment', payment.id);
      const cancel = new URL('/broker/billing', base);
      cancel.searchParams.set('checkout', 'cancelled');
      const meta = (payment.meta ?? {}) as Record<string, unknown>;
      const form = new URLSearchParams({
        mode: 'payment',
        'allowed_payment_method_types[0]': 'card',
        success_url: success.toString(),
        cancel_url: cancel.toString(),
        client_reference_id: payment.id,
        'metadata[paymentId]': payment.id,
        'metadata[organizationId]': orgId,
        'metadata[billingEnvironment]': 'test',
        'line_items[0][price_data][currency]': payment.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(payment.amount),
        'line_items[0][price_data][product_data][name]': String(meta.planName ?? prepared.planName),
        'line_items[0][quantity]': '1',
      });
      session = this.session(await this.request(credentials.secretKey, 'checkout/sessions', form, `brokeriq-test-${payment.id}`));
      validateStripeSessionBinding(session, payment);
      const bound = await this.prisma.payment.updateMany({
        where: { id: payment.id, provider: PROVIDER, OR: [{ stripeCheckoutSessionId: null }, { stripeCheckoutSessionId: session.id }] },
        data: { stripeCheckoutSessionId: session.id },
      });
      if (bound.count !== 1) throw new ConflictException('Checkout session binding changed. Refresh billing.');
    }
    validateStripeSessionBinding(session, payment);
    return { paymentId: payment.id, url: this.checkoutUrl(session), provider: PROVIDER, testMode: true, expiresAt: session.expires_at ?? null };
  }

  async webhook(rawBody: Buffer | undefined, signature: string | undefined) {
    const credentials = await this.credentials();
    verifyStripeTestSignature(rawBody, signature, credentials.webhookSecret);
    let value: unknown;
    try {
      value = JSON.parse(rawBody!.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid Stripe webhook JSON.');
    }
    const parsed = eventSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException('Expected a valid test-mode Stripe event. Live charging is disabled.');
    const event = parsed.data;
    const sessionId = typeof event.data.object.id === 'string' ? event.data.object.id : '';
    const receipt = await this.prisma.webhookEvent.upsert({
      where: { provider_externalId: { provider: EVENT_PROVIDER, externalId: event.id } },
      create: { provider: EVENT_PROVIDER, externalId: event.id, payload: { type: event.type, sessionId, created: event.created, livemode: false } },
      update: {},
    });
    const original = receipt.payload as Record<string, unknown>;
    if (original.type !== event.type || original.sessionId !== sessionId || original.created !== event.created)
      throw new BadRequestException('Stripe event identity changed.');
    if (receipt.status === 'PROCESSED' || receipt.status === 'IGNORED') return { ok: true, replayed: true };
    if (!SUPPORTED.has(event.type)) {
      await this.prisma.webhookEvent.update({ where: { id: receipt.id }, data: { status: 'IGNORED', processedAt: new Date(), error: null } });
      return { ok: true, ignored: true };
    }

    try {
      if (!/^cs_test_[A-Za-z0-9_]+$/.test(sessionId)) throw new BadRequestException('Invalid Stripe test session.');
      const session = this.session(await this.request(credentials.secretKey, `checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent`));
      const payment = await this.prisma.payment.findUnique({ where: { stripeCheckoutSessionId: sessionId } });
      if (!payment) throw new NotFoundException('Stored test checkout not found.');
      validateStripeSessionBinding(session, payment);
      const succeeded = event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded';
      const configuration = await this.settings.getAppConfig();
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stripe-event:${event.id}`}))`;
        const current = await tx.webhookEvent.findUniqueOrThrow({ where: { id: receipt.id } });
        if (current.status === 'PROCESSED' || current.status === 'IGNORED') return { ok: true, replayed: true };
        if (succeeded && session.payment_status === 'paid' && session.status === 'complete') {
          const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
          if (!intent || !/^pi_[A-Za-z0-9_]+$/.test(intent)) throw new BadRequestException('Missing verified Stripe payment reference.');
          if (typeof session.payment_intent === 'object' && session.payment_intent?.status !== 'succeeded')
            throw new BadRequestException('Stripe payment is not confirmed.');
          await this.billing.settlePayment(
            payment.id,
            { provider: PROVIDER, providerPaymentId: intent, amount: session.amount_total, currency: session.currency.toUpperCase(), eventId: event.id },
            tx,
            configuration,
          );
        } else if (!succeeded && session.payment_status !== 'paid') {
          // Out-of-order failure/expiry cannot downgrade a previously paid attempt.
          if (event.type !== 'checkout.session.expired' || session.status === 'expired')
            await tx.payment.updateMany({ where: { id: payment.id, provider: PROVIDER, status: 'CREATED' }, data: { status: 'FAILED' } });
        }
        await tx.webhookEvent.update({
          where: { id: receipt.id },
          data: { status: 'PROCESSED', organizationId: payment.organizationId, processedAt: new Date(), error: null },
        });
        return { ok: true };
      });
    } catch (error) {
      await this.prisma.webhookEvent
        .updateMany({
          where: { id: receipt.id, status: { notIn: ['PROCESSED', 'IGNORED'] } },
          data: { status: 'FAILED', error: 'Test event processing failed; retry delivery.' },
        })
        .catch(() => undefined);
      throw error;
    }
  }
}
