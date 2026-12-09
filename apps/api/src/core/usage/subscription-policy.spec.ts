import type { Plan, PlanGrant, Subscription } from '@prisma/client';
import { resolveSubscriptionPolicy } from './subscription-policy';

const now = new Date('2026-12-09T10:00:00Z');
const date = (hours: number) => new Date(now.valueOf() + hours * 3600000);
const plan = (code: string) => ({ id: code, code, limits: { agents: code === 'FREE' ? 1 : 10 } }) as unknown as Plan;
const free = plan('FREE');
const sub = (extra: Partial<Subscription> = {}) =>
  ({
    id: 'subscription',
    plan: plan('PRO'),
    status: 'ACTIVE',
    currentPeriodStart: date(-24),
    currentPeriodEnd: date(24),
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
    ...extra,
  }) as Subscription & { plan: Plan };
const grant = (id: string, code: string, start: number, end: number, extra: Partial<PlanGrant> = {}) =>
  ({ id, plan: plan(code), startsAt: date(start), endsAt: date(end), createdAt: date(-24), source: 'MANUAL', revokedAt: null, ...extra }) as PlanGrant & {
    plan: Plan;
  };

describe('effective plan precedence without rewriting underlying data', () => {
  it('uses newest active manual start, including an explicit downgrade', () => {
    expect(resolveSubscriptionPolicy(sub(), [grant('first', 'BUSINESS', -10, 10), grant('second', 'FREE', -1, 1)], free, now).plan.code).toBe('FREE');
  });
  it('falls back to older valid grant at exact expiry', () => {
    expect(resolveSubscriptionPolicy(sub(), [grant('first', 'BUSINESS', -10, 10), grant('second', 'FREE', -1, 0)], free, now).plan.code).toBe('BUSINESS');
  });
  it('excludes future and revoked grants and includes exact start', () => {
    const result = resolveSubscriptionPolicy(
      sub(),
      [grant('future', 'FREE', 1, 2), grant('revoked', 'FREE', -1, 2, { revokedAt: date(-1) }), grant('now', 'STARTER', 0, 1)],
      free,
      now,
    );
    expect(result.plan.code).toBe('STARTER');
    expect(result.source).toBe('MANUAL_GRANT');
  });
  it('keeps manual grants above launch trials regardless of plan rank', () => {
    expect(
      resolveSubscriptionPolicy(sub(), [grant('trial', 'BUSINESS', -1, 30, { source: 'ACTIVATION_TRIAL' }), grant('manual', 'STARTER', -10, 10)], free, now)
        .plan.code,
    ).toBe('STARTER');
  });
  it('returns the still-valid paid plan after grants expire', () => {
    expect(resolveSubscriptionPolicy(sub(), [grant('expired', 'BUSINESS', -2, -1)], free, now).source).toBe('SUBSCRIPTION');
  });
  it('does not revive expired paid plans after a manual grant expires', () => {
    expect(resolveSubscriptionPolicy(sub({ currentPeriodEnd: date(0) }), [grant('expired', 'BUSINESS', -2, -1)], free, now).source).toBe('FREE');
  });
  it('ends a trial at either authoritative deadline even without a worker', () => {
    for (const extra of [
      { trialEndsAt: date(0), currentPeriodEnd: date(1) },
      { trialEndsAt: date(1), currentPeriodEnd: date(0) },
    ])
      expect(resolveSubscriptionPolicy(sub({ status: 'TRIALING', ...extra }), [], free, now).source).toBe('FREE');
  });
  it('preserves legacy lifetime and past-due access', () => {
    expect(resolveSubscriptionPolicy(sub({ currentPeriodEnd: null }), [], free, now).plan.code).toBe('PRO');
    expect(resolveSubscriptionPolicy(sub({ status: 'PAST_DUE', currentPeriodEnd: date(-1) }), [], free, now).plan.code).toBe('PRO');
  });
  it.each(['CANCELLED', 'EXPIRED'] as const)('does not grant access for terminal status %s', (status) => {
    expect(resolveSubscriptionPolicy(sub({ status }), [], free, now).source).toBe('FREE');
  });
  it('keeps an active cancelled-at-period-end plan until the actual deadline', () => {
    expect(resolveSubscriptionPolicy(sub({ cancelAtPeriodEnd: true }), [], free, now).source).toBe('SUBSCRIPTION');
  });
  it('uses the preserved signup trial until the exact paid start and then applies the purchased plan', () => {
    const paid = sub({ currentPeriodStart: date(10), currentPeriodEnd: date(40) });
    const trial = grant('original-signup', 'BUSINESS', -20, 10, { source: 'SIGNUP_TRIAL' });
    expect(resolveSubscriptionPolicy(paid, [trial], free, now)).toMatchObject({ source: 'SIGNUP_TRIAL', status: 'TRIALING', plan: { code: 'BUSINESS' } });
    expect(resolveSubscriptionPolicy(paid, [trial], free, date(10))).toMatchObject({ source: 'SUBSCRIPTION', plan: { code: 'PRO' } });
    expect(resolveSubscriptionPolicy(paid, [], free, now).source).toBe('FREE');
  });
  it('an explicit manual grant overrides a preserved signup trial without destroying the scheduled paid plan', () => {
    const paid = sub({ currentPeriodStart: date(10), currentPeriodEnd: date(40) });
    const trial = grant('original-signup', 'BUSINESS', -20, 10, { source: 'SIGNUP_TRIAL' }),
      manual = grant('admin-choice', 'FREE', -1, 1);
    expect(resolveSubscriptionPolicy(paid, [trial, manual], free, now).source).toBe('MANUAL_GRANT');
    expect(resolveSubscriptionPolicy(paid, [trial, manual], free, date(1)).source).toBe('SIGNUP_TRIAL');
  });

  it('does not modify supplied subscription, grants or plan objects', () => {
    const s = sub(),
      grants = [grant('a', 'BUSINESS', -1, 1)],
      before = JSON.stringify({ s, grants, free });
    resolveSubscriptionPolicy(s, grants, free, now);
    expect(JSON.stringify({ s, grants, free })).toBe(before);
  });
});
