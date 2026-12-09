import { SettingsService } from '../src/core/settings/settings.service';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Payment, Plan, Prisma, Role } from '@prisma/client';
import request from 'supertest';
import { ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { BillingService } from '../src/modules/billing/billing.service';
import { SubscriptionAccessService } from '../src/core/usage/subscription-access.service';
import type { RequestUser } from '../src/common/decorators';
import { env } from '../src/config/env';

/** Real PostgreSQL locks/transactions + real HTTP guards. No provider replacement or outbound delivery. */
describe('Billing captured-payment settlement preservation', () => {
  let app: INestApplication, db: PrismaService, billing: BillingService, access: SubscriptionAccessService;
  let superActor: RequestUser;
  let superToken: string;
  const stamp = randomUUID();
  const organizations: string[] = [],
    users: string[] = [],
    payments: string[] = [],
    coupons: string[] = [];
  const plans: Record<string, Plan> = {};
  const http = () => request(app.getHttpServer());
  type Fixture = { orgId: string; admin: RequestUser; token: string };

  async function actor(role: Role, orgId: string | null, permissions?: string[]) {
    const row = await db.user.create({
      data: {
        name: `Settlement ${role}`,
        email: `${randomUUID()}@billing-settlement.e2e.test`,
        role,
        organizationId: orgId,
        emailVerified: true,
        ...(permissions ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...permissions] } : {}),
      },
      include: { organization: true },
    });
    users.push(row.id);
    return { actor: { id: row.id, email: row.email, orgId, role } as RequestUser, token: (await app.get(AuthService).issue(row)).accessToken };
  }
  async function fixture(code = 'FREE'): Promise<Fixture> {
    const org = await db.organization.create({ data: { name: 'Isolated settlement fixture', slug: `billing-settlement-${randomUUID()}` } });
    organizations.push(org.id);
    const admin = await actor('BROKER_ADMIN', org.id);
    await db.subscription.create({ data: { organizationId: org.id, planId: plans[code].id, status: 'ACTIVE' } });
    return { orgId: org.id, admin: admin.actor, token: admin.token };
  }
  async function payment(firm: Fixture, extra: Partial<Prisma.PaymentUncheckedCreateInput> = {}) {
    const row = await db.payment.create({
      data: {
        organizationId: firm.orgId,
        userId: firm.admin.id,
        purpose: 'SUBSCRIPTION',
        provider: 'RAZORPAY',
        planId: plans.STARTER.id,
        amount: 117882,
        currency: 'INR',
        billingCycle: 'MONTHLY',
        meta: { planName: 'Starter snapshot', gstPercent: 18 },
        ...extra,
      },
    });
    payments.push(row.id);
    return row;
  }
  const proof = (p: Payment, capture = 'pay_' + randomUUID().replace(/-/g, '')) => ({
    provider: p.provider,
    providerPaymentId: capture,
    amount: p.amount,
    currency: p.currency,
  });
  const receiptCount = (id: string) => db.job.count({ where: { key: `billing-payment-receipt:${id}` } });
  const auditCount = (id: string) => db.auditLog.count({ where: { action: 'payment.paid', entity: 'Payment', entityId: id } });
  function nextMonthClamped(start: Date) {
    const year = start.getUTCFullYear(),
      month = start.getUTCMonth() + 1;
    return new Date(
      Date.UTC(
        year,
        month,
        Math.min(start.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate()),
        start.getUTCHours(),
        start.getUTCMinutes(),
        start.getUTCSeconds(),
        start.getUTCMilliseconds(),
      ),
    );
  }

  beforeAll(async () => {
    if (process.env.JOBS_ENABLED === 'true') throw new Error('Financial integration fixtures must not run outbound workers');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    // One real HTTP listener avoids Supertest closing/rebinding the Nest server between requests.
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    billing = app.get(BillingService);
    access = app.get(SubscriptionAccessService);
    for (const code of ['FREE', 'STARTER', 'PRO', 'BUSINESS']) plans[code] = await db.plan.findUniqueOrThrow({ where: { code } });
    const superUser = await actor('SUPER_ADMIN', null);
    superActor = superUser.actor;
    superToken = superUser.token;
  });
  afterAll(async () => {
    if (db) {
      const owned = await db.payment.findMany({
        where: { OR: [{ id: { in: payments } }, { organizationId: { in: organizations } }, { userId: { in: users } }] },
        select: { id: true },
      });
      await db.job.deleteMany({
        where: {
          OR: [
            { key: { in: owned.map((p) => `billing-payment-receipt:${p.id}`) } },
            ...organizations.map((orgId) => ({ payload: { path: ['orgId'], equals: orgId } })),
          ],
        },
      });
      const notes = await db.notification.findMany({ where: { userId: { in: users } }, select: { id: true } });
      await db.job.deleteMany({ where: { key: { in: notes.map((note) => `billing-payment-notification:${note.id}`) } } });
      await db.notification.deleteMany({ where: { userId: { in: users } } });
      await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { organizationId: { in: organizations } }] } });
      await db.payment.deleteMany({ where: { id: { in: owned.map((p) => p.id) } } });
      await db.coupon.deleteMany({ where: { code: { in: coupons } } });
      await db.user.deleteMany({ where: { id: { in: users } } });
      await db.organization.deleteMany({ where: { id: { in: organizations } } });
    }
    await app?.close();
  });

  it('settles simultaneous retries of one capture exactly once with one term/audit/outbox', async () => {
    const firm = await fixture(),
      p = await payment(firm),
      captured = proof(p);
    const results = await Promise.all(Array.from({ length: 8 }, () => billing.settlePayment(p.id, captured)));
    expect(results.every((r) => r.ok && r.payment.id === p.id)).toBe(true);
    expect(new Set(results.map((r) => r.payment.invoiceNumber)).size).toBe(1);
    expect(await receiptCount(p.id)).toBe(1);
    expect(await auditCount(p.id)).toBe(1);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    expect(sub.planId).toBe(plans.STARTER.id);
    expect(sub.currentPeriodEnd!.getTime() - Date.now()).toBeGreaterThan(27 * 86400_000);
    expect(sub.currentPeriodEnd!.getTime() - Date.now()).toBeLessThan(32 * 86400_000);
    const jobs = await db.job.findMany({ where: { key: `billing-payment-receipt:${p.id}` } });
    expect(jobs[0]).toMatchObject({ maxAttempts: 1, attempts: 0, status: 'PENDING' });
    expect(await db.notification.count({ where: { userId: firm.admin.id, body: { contains: results[0].payment.invoiceNumber! } } })).toBe(1);
  });

  it('allocates unique invoices across simultaneous orders and organizations', async () => {
    const firms = await Promise.all(Array.from({ length: 4 }, () => fixture()));
    const orders = await Promise.all(firms.flatMap((f) => [payment(f), payment(f)]));
    const paid = await Promise.all(orders.map((p) => billing.settlePayment(p.id, proof(p))));
    expect(new Set(paid.map((x) => x.payment.invoiceNumber)).size).toBe(8);
    for (const p of orders) {
      expect(await receiptCount(p.id)).toBe(1);
      expect(await auditCount(p.id)).toBe(1);
    }
  });

  it.each([{ amount: 1 }, { currency: 'USD' }, { provider: 'STRIPE_TEST' }])(
    'rejects mismatched capture %j without granting access or adding outbox',
    async (change) => {
      const firm = await fixture(),
        p = await payment(firm);
      await expect(billing.settlePayment(p.id, { ...proof(p), ...change })).rejects.toThrow(/does not match/);
      expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('CREATED');
      expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).planId).toBe(plans.FREE.id);
      expect(await receiptCount(p.id)).toBe(0);
      expect(await auditCount(p.id)).toBe(0);
    },
  );

  it('does not attach the same capture to another order or another firm', async () => {
    const a = await fixture(),
      b = await fixture(),
      first = await payment(a),
      second = await payment(b),
      captured = proof(first);
    await billing.settlePayment(first.id, captured);
    await expect(billing.settlePayment(second.id, captured)).rejects.toThrow('Capture already belongs');
    expect((await db.payment.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('CREATED');
    expect(await receiptCount(second.id)).toBe(0);
  });

  it('serializes a racing attempt to reuse the same capture across firms', async () => {
    const a = await fixture(),
      b = await fixture(),
      first = await payment(a),
      second = await payment(b),
      captured = proof(first);
    const results = await Promise.allSettled([billing.settlePayment(first.id, captured), billing.settlePayment(second.id, captured)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.payment.count({ where: { id: { in: [first.id, second.id] }, status: 'PAID' } })).toBe(1);
    expect((await receiptCount(first.id)) + (await receiptCount(second.id))).toBe(1);
  });

  it('allows later captured payment after FAILED but cannot reactivate REFUNDED', async () => {
    const firm = await fixture(),
      failed = await payment(firm, { status: 'FAILED' }),
      refunded = await payment(firm, { status: 'REFUNDED' });
    expect((await billing.settlePayment(failed.id, proof(failed))).payment.status).toBe('PAID');
    await expect(billing.settlePayment(refunded.id, proof(refunded))).rejects.toThrow('Refunded payment cannot be reactivated');
    expect((await db.payment.findUniqueOrThrow({ where: { id: refunded.id } })).status).toBe('REFUNDED');
    expect(await receiptCount(refunded.id)).toBe(0);
  });

  it('rejects a different capture for an already-paid order without extending or delivering twice', async () => {
    const firm = await fixture(),
      p = await payment(firm);
    await billing.settlePayment(p.id, proof(p));
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    await expect(billing.settlePayment(p.id, proof(p))).rejects.toThrow('different capture');
    expect(await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).toEqual(before);
    expect(await receiptCount(p.id)).toBe(1);
    expect(await auditCount(p.id)).toBe(1);
  });

  it('keeps Stripe test provider references separate from historical Razorpay columns', async () => {
    const firm = await fixture(),
      p = await payment(firm, { provider: 'STRIPE_TEST', stripeCheckoutSessionId: 'cs_test_' + randomUUID().replace(/-/g, '') });
    const captured = { ...proof(p), providerPaymentId: 'pi_' + randomUUID().replace(/-/g, '') };
    await Promise.all([billing.settlePayment(p.id, captured), billing.settlePayment(p.id, captured)]);
    expect(await db.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({
      status: 'PAID',
      stripePaymentIntentId: captured.providerPaymentId,
      razorpayPaymentId: null,
    });
    expect(await receiptCount(p.id)).toBe(1);
  });

  it('records an older different-plan capture for review instead of replacing a newer purchased plan', async () => {
    const firm = await fixture();
    const old = await payment(firm, { createdAt: new Date(Date.now() - 20_000) });
    const recent = await payment(firm, { planId: plans.PRO.id, createdAt: new Date(Date.now() - 1_000) });
    await billing.settlePayment(recent.id, proof(recent));
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    const result = await billing.settlePayment(old.id, proof(old));
    expect(result.payment).toMatchObject({ status: 'PAID', meta: expect.objectContaining({ entitlementReview: 'EARLIER_DIFFERENT_PLAN_ORDER' }) });
    const after = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    expect(after).toEqual(before);
    expect(await receiptCount(old.id)).toBe(1);
  });

  async function heldCreditFixture() {
    const firm = await fixture();
    const old = await payment(firm, { createdAt: new Date(Date.now() - 20000) });
    const recent = await payment(firm, { planId: plans.PRO.id, createdAt: new Date(Date.now() - 1000) });
    await billing.settlePayment(recent.id, proof(recent));
    const capture = proof(old);
    await billing.settlePayment(old.id, capture);
    return { firm, payment: old, capture };
  }
  it('holds the full late payment once and keeps paid plan unchanged after replay', async () => {
    const { firm, payment: p, capture } = await heldCreditFixture();
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    await billing.settlePayment(p.id, capture);
    const rows = await billing.credits(firm.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0].credit).toEqual({ initial: p.amount, remaining: p.amount, revision: 1, entries: [] });
    expect(await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).toEqual(before);
  });
  it('records a referenced partial credit adjustment once and retains it after webhook replay', async () => {
    const { firm, payment: p, capture } = await heldCreditFixture();
    const input = {
      action: 'ADJUSTMENT' as const,
      amount: 10000,
      reference: 'Reviewed external adjustment INV-123',
      reason: 'Verified completed adjustment',
      revision: 1,
      idempotencyKey: randomUUID(),
    };
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    const [a, b] = await Promise.all([billing.reviewCredit(superActor, firm.orgId, p.id, input), billing.reviewCredit(superActor, firm.orgId, p.id, input)]);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect(a.credit.remaining).toBe(p.amount - 10000);
    await billing.settlePayment(p.id, capture);
    const credit = (await billing.credits(firm.orgId))[0].credit;
    expect(credit.entries).toHaveLength(1);
    expect(credit.remaining).toBe(p.amount - 10000);
    expect(await db.auditLog.count({ where: { entityId: p.id, action: 'billing.credit.review' } })).toBe(1);
    expect(await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).toEqual(before);
    await expect(billing.reviewCredit(superActor, firm.orgId, p.id, { ...input, reason: 'Changed retry' })).rejects.toThrow('request changed');
  });
  it('keeps credit after an audited review and rejects stale or excessive adjustments', async () => {
    const { firm, payment: p } = await heldCreditFixture();
    const input = {
      action: 'KEEP' as const,
      amount: 0,
      reference: '',
      reason: 'Retain for a future reviewed adjustment',
      revision: 1,
      idempotencyKey: randomUUID(),
    };
    const kept = await billing.reviewCredit(superActor, firm.orgId, p.id, input);
    expect(kept.credit.remaining).toBe(p.amount);
    expect(kept.credit.revision).toBe(2);
    await expect(billing.reviewCredit(superActor, firm.orgId, p.id, { ...input, idempotencyKey: randomUUID() })).rejects.toThrow('Credit changed');
    await expect(
      billing.reviewCredit(superActor, firm.orgId, p.id, {
        ...input,
        action: 'ADJUSTMENT',
        amount: p.amount + 1,
        reference: 'EXT-123',
        revision: 2,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow('Invalid credit');
  });
  it('isolates credits by firm, permits only Super Admin review and requires a completed reference', async () => {
    const { firm, payment: p } = await heldCreditFixture();
    const other = await fixture();
    const input = { action: 'ADJUSTMENT' as const, amount: 100, reference: 'EXT-123', reason: 'Checked reference', revision: 1, idempotencyKey: randomUUID() };
    expect(await billing.credits(other.orgId)).toEqual([]);
    await expect(billing.reviewCredit(superActor, other.orgId, p.id, input)).rejects.toThrow('Payment not found');
    await expect(billing.reviewCredit(firm.admin, firm.orgId, p.id, input)).rejects.toThrow('not available');
    const endpoint = '/api/admin/billing/organizations/' + firm.orgId + '/credits/' + p.id + '/review';
    await http().post(endpoint).auth(firm.token, { type: 'bearer' }).send(input).expect(403);
    await http()
      .post(endpoint)
      .auth(superToken, { type: 'bearer' })
      .send({ ...input, reference: '' })
      .expect(400);
    const result = await http().post(endpoint).auth(superToken, { type: 'bearer' }).send(input).expect(201);
    expect(result.body.credit.remaining).toBe(p.amount - 100);
  });

  it('preserves signup Business trial and starts the paid calendar term at its exact deadline', async () => {
    const firm = await fixture('BUSINESS');
    const trialEnds = new Date(Date.now() + 12 * 86400000),
      starts = new Date(Date.now() - 18 * 86400000);
    await db.subscription.update({
      where: { organizationId: firm.orgId },
      data: { status: 'TRIALING', currentPeriodStart: starts, currentPeriodEnd: trialEnds, trialEndsAt: trialEnds },
    });
    await db.organizationTrial.create({ data: { organizationId: firm.orgId, startsAt: starts, endsAt: trialEnds, source: 'PUBLIC_SIGNUP' } });
    const p = await payment(firm),
      capture = proof(p);
    await billing.settlePayment(p.id, capture);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    expect(sub).toMatchObject({
      planId: plans.STARTER.id,
      status: 'ACTIVE',
      currentPeriodStart: trialEnds,
      currentPeriodEnd: nextMonthClamped(trialEnds),
      trialEndsAt: null,
    });
    expect((await access.resolve(firm.orgId)).source).toBe('SIGNUP_TRIAL');
    expect((await access.resolve(firm.orgId, undefined, new Date(trialEnds.valueOf() - 1))).plan.code).toBe('BUSINESS');
    expect((await access.resolve(firm.orgId, undefined, trialEnds)).plan.code).toBe('STARTER');
    await billing.settlePayment(p.id, capture);
    expect(await db.planGrant.count({ where: { organizationId: firm.orgId, source: 'SIGNUP_TRIAL' } })).toBe(1);
    expect((await db.organizationTrial.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).endsAt).toEqual(trialEnds);
  });
  it('preserves an activation trial and a later paid renewal without resetting its original paid start', async () => {
    const firm = await fixture(),
      trialEnds = new Date(Date.now() + 10 * 86400000);
    await db.planGrant.create({
      data: {
        organizationId: firm.orgId,
        planId: plans.BUSINESS.id,
        source: 'ACTIVATION_TRIAL',
        startsAt: new Date(Date.now() - 86400000),
        endsAt: trialEnds,
        reason: 'Isolated original activation trial',
      },
    });
    const p = await payment(firm);
    await billing.settlePayment(p.id, proof(p));
    const first = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    expect(first.currentPeriodStart).toEqual(trialEnds);
    expect(first.currentPeriodEnd).toEqual(nextMonthClamped(trialEnds));
    const renewal = await payment(firm);
    await billing.settlePayment(renewal.id, proof(renewal));
    const second = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    expect(second.currentPeriodStart).toEqual(trialEnds);
    expect(second.currentPeriodEnd).toEqual(nextMonthClamped(first.currentPeriodEnd!));
    expect((await access.resolve(firm.orgId)).source).toBe('ACTIVATION_TRIAL');
    expect(await db.planGrant.count({ where: { organizationId: firm.orgId } })).toBe(1);
  });
  it('holds a second different-plan capture as reviewable credit instead of destroying an already purchased future term', async () => {
    const firm = await fixture('BUSINESS'),
      endsAt = new Date(Date.now() + 10 * 86400000);
    await db.subscription.update({ where: { organizationId: firm.orgId }, data: { status: 'TRIALING', trialEndsAt: endsAt, currentPeriodEnd: endsAt } });
    const first = await payment(firm);
    await billing.settlePayment(first.id, proof(first));
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    const next = await payment(firm, { planId: plans.PRO.id });
    const result = await billing.settlePayment(next.id, proof(next));
    expect(result.payment.meta).toMatchObject({ entitlementReview: 'SCHEDULED_DIFFERENT_PLAN_ORDER', credit: { remaining: next.amount } });
    expect(await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).toEqual(before);
    expect((await billing.credits(firm.orgId))[0].id).toBe(next.id);
    expect((await access.resolve(firm.orgId, undefined, endsAt)).plan.code).toBe('STARTER');
  });

  it('does not defer purchases behind expired or revoked trials', async () => {
    for (const revoked of [false, true]) {
      const firm = await fixture();
      await db.planGrant.create({
        data: {
          organizationId: firm.orgId,
          planId: plans.BUSINESS.id,
          source: 'ACTIVATION_TRIAL',
          startsAt: new Date(Date.now() - 20 * 86400000),
          endsAt: new Date(Date.now() + (revoked ? 1 : -1) * 86400000),
          revokedAt: revoked ? new Date() : null,
          reason: 'Isolated unavailable trial',
        },
      });
      const before = Date.now(),
        p = await payment(firm);
      await billing.settlePayment(p.id, proof(p));
      const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
      expect(sub.currentPeriodStart.valueOf()).toBeGreaterThanOrEqual(before);
      expect(sub.currentPeriodStart.valueOf()).toBeLessThanOrEqual(Date.now());
      expect((await access.resolve(firm.orgId)).plan.code).toBe('STARTER');
    }
  });
  it('settles cold-configuration concurrent captures without an extra connection inside the transaction', async () => {
    const firm = await fixture(),
      p = await payment(firm),
      capture = proof(p);
    app.get(SettingsService).invalidate();
    const results = await Promise.all(Array.from({ length: 8 }, () => billing.settlePayment(p.id, capture)));
    expect(results.every((x) => x.payment.status === 'PAID')).toBe(true);
    expect(await receiptCount(p.id)).toBe(1);
    expect(await auditCount(p.id)).toBe(1);
  });

  it('extends a same-plan renewal once and clamps Jan31 to February instead of skipping a month', async () => {
    const firm = await fixture('STARTER');
    const end = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 31, 12));
    await db.subscription.update({ where: { organizationId: firm.orgId }, data: { currentPeriodEnd: end, cancelAtPeriodEnd: true } });
    const p = await payment(firm),
      captured = proof(p);
    await Promise.all(Array.from({ length: 4 }, () => billing.settlePayment(p.id, captured)));
    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    expect(sub.currentPeriodEnd).toEqual(nextMonthClamped(end));
    expect(sub.cancelAtPeriodEnd).toBe(false);
  });

  it('preserves an active manual grant while a delayed provider capture updates the underlying subscription', async () => {
    const firm = await fixture(),
      p = await payment(firm);
    const grant = await access.grant(superActor, firm.orgId, {
      planCode: 'BUSINESS',
      startsAt: new Date(Date.now() - 1000).toISOString(),
      endsAt: new Date(Date.now() + 86400_000).toISOString(),
      reason: 'Isolated grant preservation',
      idempotencyKey: randomUUID(),
    });
    const saved = await db.planGrant.findUniqueOrThrow({ where: { id: grant.id } });
    const captured = proof(p);
    await billing.settlePayment(p.id, captured);
    expect(await db.planGrant.findUniqueOrThrow({ where: { id: grant.id } })).toEqual(saved);
    expect((await access.resolve(firm.orgId)).plan.code).toBe('BUSINESS');
    expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).planId).toBe(plans.STARTER.id);
    await access.revoke(superActor, firm.orgId, grant.id, 'Finish isolated temporary grant', grant.revision);
    expect((await access.resolve(firm.orgId)).plan.code).toBe('STARTER');
    await billing.settlePayment(p.id, captured);
    expect((await access.resolve(firm.orgId)).plan.code).toBe('STARTER');
  });

  it('increments coupon redemption only once despite concurrent repeated captures', async () => {
    const code = 'SETTLE' + stamp.replace(/-/g, '').toUpperCase();
    coupons.push(code);
    await db.coupon.create({ data: { code, percentOff: 10, maxRedemptions: 1 } });
    const firm = await fixture(),
      p = await payment(firm, { couponCode: code }),
      captured = proof(p);
    await Promise.all(Array.from({ length: 6 }, () => billing.settlePayment(p.id, captured)));
    expect((await db.coupon.findUniqueOrThrow({ where: { code } })).redeemed).toBe(1);
  });

  it('reserves the last coupon slot atomically across organizations without contacting a provider', async () => {
    const code = 'CAP' + randomUUID().replace(/-/g, '').toUpperCase();
    coupons.push(code);
    await db.coupon.create({ data: { code, percentOff: 10, maxRedemptions: 1 } });
    const a = await fixture(),
      b = await fixture();
    const results = await Promise.allSettled(
      [a, b].map((firm) =>
        billing.prepareSubscriptionPayment(
          firm.admin,
          firm.orgId,
          { planCode: 'STARTER', cycle: 'MONTHLY', coupon: code, idempotencyKey: randomUUID() },
          'STRIPE_TEST',
        ),
      ),
    );
    const stored = await db.payment.findMany({ where: { organizationId: { in: [a.orgId, b.orgId] }, couponCode: code } });
    payments.push(...stored.map((p) => p.id));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(stored).toHaveLength(1);
    expect(stored[0].status).toBe('CREATED');
    expect((await db.coupon.findUniqueOrThrow({ where: { code } })).redeemed).toBe(0);
    expect(await receiptCount(stored[0].id)).toBe(0);
  });

  it('reuses an unchanged prepared checkout and rejects changed options under the same key', async () => {
    const firm = await fixture(),
      key = randomUUID();
    const input = { planCode: 'STARTER', cycle: 'MONTHLY' as const, idempotencyKey: key };
    const results = await Promise.all(Array.from({ length: 4 }, () => billing.prepareSubscriptionPayment(firm.admin, firm.orgId, input, 'STRIPE_TEST')));
    payments.push(results[0].payment.id);
    expect(new Set(results.map((r) => r.payment.id)).size).toBe(1);
    expect(await db.payment.count({ where: { organizationId: firm.orgId, checkoutKey: key } })).toBe(1);
    await expect(billing.prepareSubscriptionPayment(firm.admin, firm.orgId, { ...input, cycle: 'YEARLY' }, 'STRIPE_TEST')).rejects.toThrow(
      'different plan options',
    );
    await expect(billing.prepareSubscriptionPayment(firm.admin, firm.orgId, input, 'RAZORPAY')).rejects.toThrow('different plan options');
  });

  it('serializes cancellation with the same organization lock used by settlement', async () => {
    const firm = await fixture('STARTER');
    let release!: () => void, acquired!: () => void;
    const held = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const lock = db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${firm.orgId}`}))`;
      acquired();
      await gate;
    });
    await held;
    let finished = false;
    const cancelled = billing.cancel(firm.orgId, true).then((value) => {
      finished = true;
      return value;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(finished).toBe(false);
    } finally {
      release();
      await lock;
      await cancelled;
    }
    expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).cancelAtPeriodEnd).toBe(true);
  });

  it('does not undo a later cancellation when an already-settled provider event is replayed', async () => {
    const firm = await fixture(),
      p = await payment(firm),
      captured = proof(p);
    await billing.settlePayment(p.id, captured);
    await billing.cancel(firm.orgId, true);
    await billing.settlePayment(p.id, captured);
    expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).cancelAtPeriodEnd).toBe(true);
  });

  it('rolls settlement, plan term, coupon, invoice number and delivery jobs back when audit persistence fails', async () => {
    const code = 'ROLLBACK' + randomUUID().replace(/-/g, '').toUpperCase();
    coupons.push(code);
    await db.coupon.create({ data: { code, percentOff: 5 } });
    const firm = await fixture(),
      p = await payment(firm, { couponCode: code });
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } });
    const trigger = 'billing_rollback_' + randomUUID().replace(/-/g, '');
    try {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${firm.orgId}' AND NEW.action = 'payment.paid' THEN RAISE EXCEPTION 'Isolated settlement audit failure'; END IF; RETURN NEW; END; $$`,
      );
      await db.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
      await expect(billing.settlePayment(p.id, proof(p))).rejects.toThrow('Isolated settlement audit failure');
      expect(await db.subscription.findUniqueOrThrow({ where: { organizationId: firm.orgId } })).toEqual(before);
      expect(await db.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({
        status: 'CREATED',
        invoiceNumber: null,
        paidAt: null,
        razorpayPaymentId: null,
      });
      expect(await receiptCount(p.id)).toBe(0);
      expect(await auditCount(p.id)).toBe(0);
      expect((await db.coupon.findUniqueOrThrow({ where: { code } })).redeemed).toBe(0);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    }
  });

  it('keeps firm subscription PDFs out of anonymous, cross-firm, Agent and delegated accounts', async () => {
    const firm = await fixture(),
      other = await fixture(),
      p = await payment(firm);
    await billing.settlePayment(p.id, proof(p));
    const agent = await actor('BROKER_AGENT', firm.orgId),
      sub = await actor('SUB_BROKER_ADMIN', firm.orgId),
      restricted = await actor('BROKER_ADMIN', firm.orgId, ['inventory:view']);
    const path = `/api/billing/payments/${p.id}/invoice`;
    await http().get(path).expect(401);
    for (const [name, token] of [
      ['foreign', other.token],
      ['agent', agent.token],
      ['sub-admin', sub.token],
      ['restricted-admin', restricted.token],
    ])
      await http()
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .expect((response) => {
          if (![403, 404].includes(response.status)) throw new Error(`${name} unexpectedly read financial PDF: HTTP ${response.status}`);
        });
    const response = await http().get(path).set('Authorization', `Bearer ${firm.token}`).expect(200);
    expect(response.headers['content-type']).toMatch(/application\/pdf/);
    expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
    const superUser = await actor('SUPER_ADMIN', null);
    await http().get(path).set('Authorization', `Bearer ${superUser.token}`).expect(200);
    const viewer = await actor('BROKER_ADMIN', firm.orgId, ['billing:view']);
    await http().get(path).set('Authorization', `Bearer ${viewer.token}`).expect(200);
  });

  it('removes old firm subscription-PDF access after a payer is demoted or changes firms', async () => {
    const firm = await fixture(),
      foreign = await fixture(),
      p = await payment(firm);
    await billing.settlePayment(p.id, proof(p));
    const path = `/api/billing/payments/${p.id}/invoice`;
    await db.user.update({ where: { id: firm.admin.id }, data: { role: 'BROKER_AGENT' } });
    await http()
      .get(path)
      .set('Authorization', `Bearer ${firm.token}`)
      .expect((response) => expect([403, 404]).toContain(response.status));
    await db.user.update({ where: { id: firm.admin.id }, data: { role: 'BROKER_ADMIN', organizationId: foreign.orgId } });
    await http()
      .get(path)
      .set('Authorization', `Bearer ${firm.token}`)
      .expect((response) => expect([403, 404]).toContain(response.status));
  });

  it('retains a consumer payer’s own historical Boost PDF without exposing it to others', async () => {
    const firm = await fixture(),
      consumer = await actor('USER', null),
      foreign = await actor('USER', null);
    const p = await payment(firm, {
      organizationId: null,
      userId: consumer.actor.id,
      purpose: 'BOOST',
      planId: null,
      status: 'PAID',
      invoiceNumber: `BOOST-${randomUUID()}`,
      paidAt: new Date(),
      meta: { weeks: 1, gstPercent: 18 },
    });
    const path = `/api/billing/payments/${p.id}/invoice`;
    await http().get(path).set('Authorization', `Bearer ${consumer.token}`).expect(200);
    await http().get(path).set('Authorization', `Bearer ${foreign.token}`).expect(404);
  });

  it('lets public catalogue and signature-guarded provider callbacks reach their own handlers in broker-first mode', async () => {
    const before = await db.webhookEvent.count({ where: { provider: { in: ['razorpay', 'stripe_test'] } } });
    const previous = env().BROKER_FIRST;
    env().BROKER_FIRST = true;
    try {
      const catalogue = await http().get('/api/billing/plans').expect(200);
      expect(Array.isArray(catalogue.body)).toBe(true);
      const config = await app.get(SettingsService).getAppConfig();
      if (config.monetization.freeMode) expect(catalogue.body).toEqual([]);
      else expect(catalogue.body.some((plan: { code: string }) => plan.code === 'FREE')).toBe(true);
      for (const path of ['/api/billing/razorpay/webhook', '/api/billing/stripe/test/webhook'])
        await http()
          .post(path)
          .send({})
          .expect((response) => expect([400, 424]).toContain(response.status));
    } finally {
      env().BROKER_FIRST = previous;
    }
    expect(await db.webhookEvent.count({ where: { provider: { in: ['razorpay', 'stripe_test'] } } })).toBe(before);
  });
});
