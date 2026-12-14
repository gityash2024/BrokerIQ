/** Deterministic scheduling/ranking policy, not authorization or atomic DB acceptance.
 * Callers must load current approved membership, permissions and private conflict facts.
 */
export const CO_BROKE_ACK_MS = 120_000;
export const CO_BROKE_ASSISTED_ROUNDS = 3; // Initial offer plus two retries.
export type CoBrokePriority = 'NORMAL' | 'URGENT' | 'EMERGENCY';
export function coBrokeDispatchDue(scheduledAt: Date, readyAt: Date, priority: CoBrokePriority) {
  if (![scheduledAt, readyAt].every((d) => Number.isFinite(d.getTime()))) throw new Error('Valid scheduling timestamps required');
  const lead = { NORMAL: 120, URGENT: 45, EMERGENCY: 0 }[priority];
  if (lead === undefined) throw new Error('Valid priority required');
  return new Date(priority === 'EMERGENCY' ? readyAt.getTime() : Math.max(readyAt.getTime(), scheduledAt.getTime() - lead * 60_000));
}
export function coBrokeOfferCurrent(input: {
  state: string;
  visitRevision: number;
  offeredRevision: number;
  expiresAt: Date;
  now: Date;
  acceptedUserId: string | null;
}) {
  return (
    input.state === 'OFFERED' &&
    Number.isInteger(input.visitRevision) &&
    input.visitRevision >= 0 &&
    input.visitRevision === input.offeredRevision &&
    Number.isFinite(input.expiresAt.getTime()) &&
    Number.isFinite(input.now.getTime()) &&
    input.expiresAt > input.now &&
    !input.acceptedUserId
  );
}
export function coBrokeAssistedNext(completedRounds: number) {
  if (!Number.isInteger(completedRounds) || completedRounds < 0) throw new Error('Completed rounds must be a non-negative integer');
  return completedRounds < CO_BROKE_ASSISTED_ROUNDS ? { action: 'OFFER' as const, round: completedRounds + 1 } : { action: 'ESCALATE_OPERATIONS' as const };
}
export interface CoBrokeDispatchCandidate {
  userId: string;
  organizationId: string;
  approved: boolean;
  actorAllowed: boolean;
  optedIn: boolean;
  onDuty: boolean;
  conflicting: boolean;
  breakUntil: Date | null;
  activeAssignments: number;
  assignmentsToday: number;
  distanceKm: number | null;
  responseSeconds: number | null;
  lastAssignedAt: Date | null;
}
export interface CoBrokeDispatchRanking {
  tieBreak?: 'OLDEST_ASSIGNMENT_THEN_ID' | 'FEWEST_TODAY_THEN_ID' | 'STABLE_ID';
  rankBy: ('workload' | 'distance' | 'response')[];
  maxActive: number;
  maxDaily: number;
  maxDistanceKm: number | null;
}
export function rankCoBrokeCandidates(candidates: CoBrokeDispatchCandidate[], policy: CoBrokeDispatchRanking, now: Date) {
  if (
    !Number.isInteger(policy.maxActive) ||
    policy.maxActive < 1 ||
    !Number.isInteger(policy.maxDaily) ||
    policy.maxDaily < 1 ||
    !Number.isFinite(now.getTime()) ||
    !policy.rankBy.length ||
    new Set(policy.rankBy).size !== policy.rankBy.length ||
    policy.rankBy.some((key) => !['workload', 'distance', 'response'].includes(key)) ||
    (policy.maxDistanceKm !== null && (!Number.isFinite(policy.maxDistanceKm) || policy.maxDistanceKm < 0))
  )
    throw new Error('Explicit valid dispatch policy required');
  const nonNegative = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0);
  const allowed = candidates.filter(
    (c) =>
      c.approved &&
      c.actorAllowed &&
      c.optedIn &&
      c.onDuty &&
      !c.conflicting &&
      (!c.breakUntil || (Number.isFinite(c.breakUntil.getTime()) && c.breakUntil <= now)) &&
      Number.isInteger(c.activeAssignments) &&
      c.activeAssignments >= 0 &&
      c.activeAssignments < policy.maxActive &&
      Number.isInteger(c.assignmentsToday) &&
      c.assignmentsToday >= 0 &&
      c.assignmentsToday < policy.maxDaily &&
      (!c.lastAssignedAt || Number.isFinite(c.lastAssignedAt.getTime())) &&
      nonNegative(c.distanceKm) &&
      nonNegative(c.responseSeconds) &&
      (policy.maxDistanceKm === null || (c.distanceKm !== null && c.distanceKm <= policy.maxDistanceKm)),
  );
  const score = (c: CoBrokeDispatchCandidate, key: CoBrokeDispatchRanking['rankBy'][number]) =>
    key === 'workload' ? c.activeAssignments : key === 'distance' ? (c.distanceKm ?? Infinity) : (c.responseSeconds ?? Infinity);
  return [...allowed].sort((a, b) => {
    for (const key of policy.rankBy) {
      const av = score(a, key),
        bv = score(b, key);
      if (av !== bv) return av < bv ? -1 : 1;
    }
    if (policy.tieBreak === 'STABLE_ID') return a.userId.localeCompare(b.userId);
    if (policy.tieBreak === 'FEWEST_TODAY_THEN_ID' && a.assignmentsToday !== b.assignmentsToday) return a.assignmentsToday - b.assignmentsToday;
    const aTime = a.lastAssignedAt?.getTime() ?? 0,
      bTime = b.lastAssignedAt?.getTime() ?? 0;
    if (aTime !== bTime) return aTime - bTime;
    return a.userId.localeCompare(b.userId);
  });
}
