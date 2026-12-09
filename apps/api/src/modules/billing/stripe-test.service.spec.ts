import { createHmac } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { StripeTestService, assertStripeTestCredentials, validateStripeSessionBinding, verifyStripeTestSignature } from './stripe-test.service';

const secret = 'whsec_isolated_signing_test';
const credentials = { secretKey: 'sk_test_isolated_test_key', webhookSecret: secret };
const at = 1_800_000_000_000;
function signature(raw: Buffer, timestamp = Math.floor(at / 1000)) {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex')}`;
}

describe('Stripe exact-body signature and test-only credentials', () => {
  const raw = Buffer.from('{"id":"evt_signature"}');
  it('accepts exact signed bytes with a current timestamp', () => {
    expect(() => verifyStripeTestSignature(raw, signature(raw), secret, at)).not.toThrow();
  });
  it('accepts rotated v1 signatures and ignores unsigned debug metadata', () => {
    expect(() =>
      verifyStripeTestSignature(raw, `${signature(raw)},v1=${'0'.repeat(64)},secret=untrusted,destination=untrusted,payload=untrusted`, secret, at),
    ).not.toThrow();
  });
  it('rejects changed whitespace/body even when JSON parses identically', () => {
    expect(() => verifyStripeTestSignature(Buffer.from('{ "id":"evt_signature"}'), signature(raw), secret, at)).toThrow(BadRequestException);
  });
  it.each([-301, 301])('rejects a replay/future timestamp offset %ss', (offset) => {
    expect(() => verifyStripeTestSignature(raw, signature(raw, at / 1000 + offset), secret, at)).toThrow(BadRequestException);
  });
  it.each([undefined, 'v1=abc', 't=one,v1=abc', 't=1800000000,v1=xyz', `t=1800000000,t=1800000000,v1=${'0'.repeat(64)}`])(
    'rejects malformed/missing timestamp/signature %s',
    (header) => expect(() => verifyStripeTestSignature(raw, header, secret, at)).toThrow(BadRequestException),
  );
  it('rejects missing exact raw bytes', () => expect(() => verifyStripeTestSignature(undefined, signature(raw), secret, at)).toThrow(BadRequestException));
  it.each(['sk_live_forbidden_test', 'rk_test_restricted_key', '', 'pk_test_not_a_secret'])('refuses non-test secret key %s', (secretKey) => {
    expect(() => assertStripeTestCredentials({ ...credentials, secretKey })).toThrow(BadRequestException);
  });
  it('requires endpoint signing secret in addition to the API test key', () => {
    expect(() => assertStripeTestCredentials({ secretKey: credentials.secretKey })).toThrow(BadRequestException);
    expect(() => assertStripeTestCredentials(credentials)).not.toThrow();
  });
});

const payment = () => ({
  id: 'payment-isolated',
  organizationId: 'firm-isolated',
  userId: 'admin-isolated',
  provider: 'STRIPE_TEST',
  purpose: 'SUBSCRIPTION',
  status: 'CREATED',
  stripeCheckoutSessionId: 'cs_test_isolated',
  amount: 117882,
  currency: 'INR',
  meta: { planName: 'Starter' },
});
const session = () => ({
  id: 'cs_test_isolated',
  object: 'checkout.session',
  livemode: false,
  mode: 'payment',
  status: 'complete',
  payment_status: 'paid',
  amount_total: 117882,
  currency: 'inr',
  client_reference_id: 'payment-isolated',
  metadata: { paymentId: 'payment-isolated', organizationId: 'firm-isolated', billingEnvironment: 'test' },
  payment_intent: { id: 'pi_isolated', livemode: false, status: 'succeeded' },
  url: null,
});

describe('Stripe payment binding', () => {
  it('accepts the persisted provider, organization, amount, currency and checkout identity together', () => {
    expect(() => validateStripeSessionBinding(session() as any, payment() as any)).not.toThrow();
  });
  it.each([
    { amount_total: 1 },
    { currency: 'usd' },
    { client_reference_id: 'different-payment' },
    { id: 'cs_test_other' },
    { metadata: { paymentId: 'other', organizationId: 'firm-isolated', billingEnvironment: 'test' } },
    { metadata: { paymentId: 'payment-isolated', organizationId: 'foreign-firm', billingEnvironment: 'test' } },
    { metadata: { paymentId: 'payment-isolated', organizationId: 'firm-isolated', billingEnvironment: 'live' } },
  ])('rejects a provider-session mismatch %j', (change) => {
    expect(() => validateStripeSessionBinding({ ...session(), ...change } as any, payment() as any)).toThrow(BadRequestException);
  });
  it.each([{ provider: 'RAZORPAY' }, { purpose: 'BOOST' }])('does not fulfill another payment contract %j', (change) => {
    expect(() => validateStripeSessionBinding(session() as any, { ...payment(), ...change } as any)).toThrow(BadRequestException);
  });
});

describe('Stripe test checkout and webhook boundary', () => {
  let db: any, settings: any, billing: any, service: StripeTestService;
  let tx: any;
  let fetchMock: jest.SpyInstance;
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(at);
    settings = { require: jest.fn().mockResolvedValue(credentials), getAppConfig: jest.fn().mockResolvedValue({ monetization: { freeMode: false } }) };
    billing = {
      prepareSubscriptionPayment: jest.fn().mockResolvedValue({ payment: payment(), planName: 'Starter', siteName: 'BrokerIQ' }),
      settlePayment: jest.fn().mockResolvedValue({ ok: true }),
    };
    db = {
      payment: { findUnique: jest.fn().mockResolvedValue(payment()), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      webhookEvent: { upsert: jest.fn(), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn((action) => action(tx)),
    };
    tx = {
      $executeRaw: jest.fn(),
      webhookEvent: { findUniqueOrThrow: jest.fn().mockResolvedValue({ status: 'RECEIVED' }), update: jest.fn() },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    service = new StripeTestService(db, settings, billing);
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(session()), { status: 200 }));
  });
  afterEach(() => jest.restoreAllMocks());
  function webhook(type = 'checkout.session.completed', extra: Record<string, unknown> = {}) {
    const event = { id: 'evt_isolated', object: 'event', created: at / 1000, type, livemode: false, data: { object: { id: 'cs_test_isolated' } }, ...extra };
    const raw = Buffer.from(JSON.stringify(event));
    db.webhookEvent.upsert.mockResolvedValue({
      id: 'receipt-isolated',
      status: 'RECEIVED',
      payload: { type, sessionId: 'cs_test_isolated', created: at / 1000, livemode: false },
    });
    return { raw, header: signature(raw) };
  }
  const actor = { id: 'admin-isolated', orgId: 'firm-isolated', role: 'BROKER_ADMIN' } as any;
  const input = { planCode: 'STARTER', cycle: 'MONTHLY' as const, idempotencyKey: 'isolated-attempt' };

  it('keeps free mode closed to checkout without creating a payment or contacting Stripe', async () => {
    settings.getAppConfig.mockResolvedValue({ monetization: { freeMode: true } });
    await expect(service.checkout(actor, actor.orgId, input)).rejects.toMatchObject({ status: 403 });
    expect(billing.prepareSubscriptionPayment).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('uses the standard missing-integration error before creating a payment', async () => {
    settings.require.mockRejectedValue(new IntegrationNotConfiguredException('stripe_test'));
    await expect(service.checkout(actor, actor.orgId, input)).rejects.toBeInstanceOf(IntegrationNotConfiguredException);
    expect(billing.prepareSubscriptionPayment).not.toHaveBeenCalled();
  });
  it('rejects a stored live key before any provider request or payment mutation', async () => {
    settings.require.mockResolvedValue({ ...credentials, secretKey: 'sk_live_forbidden_test' });
    await expect(service.checkout(actor, actor.orgId, input)).rejects.toBeInstanceOf(BadRequestException);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(billing.prepareSubscriptionPayment).not.toHaveBeenCalled();
  });
  it('reuses a bound open session rather than creating a second checkout', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          ...session(),
          status: 'open',
          payment_status: 'unpaid',
          payment_intent: null,
          url: 'https://checkout.stripe.com/c/pay/cs_test_isolated',
        }),
      ),
    );
    await expect(service.checkout(actor, actor.orgId, input)).resolves.toMatchObject({ paymentId: 'payment-isolated', testMode: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    expect(billing.settlePayment).not.toHaveBeenCalled();
  });
  it('creates a session only from the persisted server amount and stable payment idempotency key', async () => {
    billing.prepareSubscriptionPayment.mockResolvedValue({
      payment: { ...payment(), stripeCheckoutSessionId: null },
      planName: 'Starter',
      siteName: 'BrokerIQ',
    });
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          ...session(),
          status: 'open',
          payment_status: 'unpaid',
          payment_intent: null,
          url: 'https://checkout.stripe.com/c/pay/cs_test_isolated',
        }),
      ),
    );
    await service.checkout(actor, actor.orgId, input);
    const request = fetchMock.mock.calls[0][1];
    expect(request.headers['Idempotency-Key']).toBe('brokeriq-test-payment-isolated');
    const form = new URLSearchParams(request.body);
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('117882');
    expect(form.get('line_items[0][price_data][currency]')).toBe('inr');
    expect(form.get('mode')).toBe('payment');
    expect(form.get('allowed_payment_method_types[0]')).toBe('card');
    expect(form.has('payment_method_types[0]')).toBe(false);
    expect(form.get('success_url')).toContain('checkout=returned');
    expect(billing.settlePayment).not.toHaveBeenCalled();
    expect(db.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { stripeCheckoutSessionId: 'cs_test_isolated' } }));
  });
  it('refuses arbitrary checkout redirect hosts', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ...session(), status: 'open', url: 'https://checkout.stripe.com.attacker.invalid/pay' })));
    await expect(service.checkout(actor, actor.orgId, input)).rejects.toThrow('Invalid test checkout URL.');
  });
  it('does not reuse a completed or failed payment attempt', async () => {
    billing.prepareSubscriptionPayment.mockResolvedValue({ payment: { ...payment(), status: 'PAID' } });
    await expect(service.checkout(actor, actor.orgId, input)).rejects.toBeInstanceOf(ConflictException);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('does not tell a paid Checkout customer to pay again while its webhook is pending', async () => {
    await expect(service.checkout(actor, actor.orgId, input)).rejects.toThrow('do not start another checkout');
    expect(billing.settlePayment).not.toHaveBeenCalled();
  });
  it('rejects signed live events without storing a receipt or contacting Stripe', async () => {
    const event = webhook('checkout.session.completed', { livemode: true });
    await expect(service.webhook(event.raw, event.header)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.webhookEvent.upsert).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('does not persist forged events even if parsed JSON claims test mode', async () => {
    const event = webhook();
    await expect(service.webhook(event.raw, signature(Buffer.from('different bytes')))).rejects.toBeInstanceOf(BadRequestException);
    expect(db.webhookEvent.upsert).not.toHaveBeenCalled();
  });
  it('retrieves current test session then atomically settles and marks the durable event', async () => {
    const event = webhook();
    await expect(service.webhook(event.raw, event.header)).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toContain('/checkout/sessions/cs_test_isolated?expand[]=payment_intent');
    expect(billing.settlePayment).toHaveBeenCalledWith(
      'payment-isolated',
      { provider: 'STRIPE_TEST', providerPaymentId: 'pi_isolated', amount: 117882, currency: 'INR', eventId: 'evt_isolated' },
      tx,
      { monetization: { freeMode: false } },
    );
    expect(tx.webhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PROCESSED' }) }));
    expect(db.webhookEvent.upsert.mock.calls[0][0].create.payload).not.toHaveProperty('customer_details');
  });
  it('does not grant access for completed but unpaid sessions', async () => {
    const event = webhook();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ...session(), payment_status: 'unpaid', payment_intent: null })));
    await expect(service.webhook(event.raw, event.header)).resolves.toEqual({ ok: true });
    expect(billing.settlePayment).not.toHaveBeenCalled();
  });
  it('replays a processed event without re-fetching or re-fulfilling', async () => {
    const event = webhook();
    db.webhookEvent.upsert.mockResolvedValue({
      id: 'receipt-isolated',
      status: 'PROCESSED',
      payload: { type: 'checkout.session.completed', sessionId: 'cs_test_isolated', created: at / 1000 },
    });
    await expect(service.webhook(event.raw, event.header)).resolves.toEqual({ ok: true, replayed: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(billing.settlePayment).not.toHaveBeenCalled();
  });
  it('marks retryable provider failure without claiming event completion', async () => {
    const event = webhook();
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(service.webhook(event.raw, event.header)).rejects.toThrow('Test checkout connection failed');
    expect(billing.settlePayment).not.toHaveBeenCalled();
    expect(db.webhookEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED' }) }));
    expect(tx.webhookEvent.update).not.toHaveBeenCalled();
  });
  it('prevents mismatched amount/currency/tenant from reaching financial settlement', async () => {
    const event = webhook();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ...session(), amount_total: 1 })));
    await expect(service.webhook(event.raw, event.header)).rejects.toBeInstanceOf(BadRequestException);
    expect(billing.settlePayment).not.toHaveBeenCalled();
  });
  it('will not let an out-of-order failure downgrade a paid provider session', async () => {
    const event = webhook('checkout.session.async_payment_failed');
    await service.webhook(event.raw, event.header);
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(billing.settlePayment).not.toHaveBeenCalled();
  });
});
