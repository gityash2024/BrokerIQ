import type { Plan, PlanGrant, Subscription } from '@prisma/client';

type WithPlan<T> = T & { plan: Plan };
export type EffectiveSubscription = {
  plan: Plan;
  status: string;
  source: 'MANUAL_GRANT' | 'ACTIVATION_TRIAL' | 'SIGNUP_TRIAL' | 'SUBSCRIPTION' | 'FREE';
  sourceId: string;
  grantId?: string;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  trialEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
};

/** Starts are inclusive; expiry is exclusive. No background job is needed to end access. */
export function resolveSubscriptionPolicy(
  subscription: WithPlan<Subscription> | null,
  grants: WithPlan<PlanGrant>[],
  free: Plan,
  now: Date,
): EffectiveSubscription {
  const valid = grants.filter((g) => !g.revokedAt && g.startsAt <= now && g.endsAt > now);
  const byNewestStart = (a: PlanGrant, b: PlanGrant) =>
    b.startsAt.valueOf() - a.startsAt.valueOf() || b.createdAt.valueOf() - a.createdAt.valueOf() || b.id.localeCompare(a.id);
  // Explicit Admin downgrade/upgrade also overrides the launch trial.
  const grant =
    valid.filter((g) => g.source === 'MANUAL').sort(byNewestStart)[0] ??
    valid.filter((g) => g.source === 'ACTIVATION_TRIAL').sort(byNewestStart)[0] ??
    valid.filter((g) => g.source === 'SIGNUP_TRIAL').sort(byNewestStart)[0];
  if (grant)
    return {
      plan: grant.plan,
      status: grant.source === 'MANUAL' ? 'ACTIVE' : 'TRIALING',
      source: grant.source === 'MANUAL' ? 'MANUAL_GRANT' : grant.source === 'SIGNUP_TRIAL' ? 'SIGNUP_TRIAL' : 'ACTIVATION_TRIAL',
      sourceId: grant.id,
      grantId: grant.id,
      currentPeriodStart: grant.startsAt,
      currentPeriodEnd: grant.endsAt,
      trialEndsAt: grant.source !== 'MANUAL' ? grant.endsAt : null,
      cancelAtPeriodEnd: false,
    };
  const s = subscription;
  const trialValid = s?.status !== 'TRIALING' || ((!s.trialEndsAt || s.trialEndsAt > now) && (!s.currentPeriodEnd || s.currentPeriodEnd > now));
  const active =
    s &&
    s.currentPeriodStart <= now &&
    ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(s.status) &&
    trialValid &&
    (!s.currentPeriodEnd || s.currentPeriodEnd > now || s.status !== 'ACTIVE');
  if (active)
    return {
      plan: s.plan,
      status: s.status,
      source: 'SUBSCRIPTION',
      sourceId: s.id,
      currentPeriodStart: s.currentPeriodStart,
      currentPeriodEnd: s.currentPeriodEnd,
      trialEndsAt: s.trialEndsAt,
      cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    };
  return {
    plan: free,
    status: s?.status ?? 'NONE',
    source: 'FREE',
    sourceId: free.id,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
  };
}
