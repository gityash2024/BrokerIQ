import {
  coBrokeDispatchDue,
  coBrokeOfferCurrent,
  coBrokeAssistedNext,
  rankCoBrokeCandidates,
  type CoBrokeDispatchCandidate,
  type CoBrokeDispatchRanking,
} from './cobroking-dispatch-policy';
const visit = new Date('2026-12-15T10:00:00Z'),
  ready = new Date('2026-12-15T06:00:00Z');
it.each([
  ['NORMAL', '2026-12-15T08:00:00.000Z'],
  ['URGENT', '2026-12-15T09:15:00.000Z'],
  ['EMERGENCY', '2026-12-15T06:00:00.000Z'],
] as const)('uses the agreed %s dispatch window', (priority, expected) => expect(coBrokeDispatchDue(visit, ready, priority).toISOString()).toBe(expected));
it('dispatches immediately when a normal or urgent visit becomes ready late', () => {
  const late = new Date('2026-12-15T09:40:00Z');
  for (const priority of ['NORMAL', 'URGENT'] as const) expect(coBrokeDispatchDue(visit, late, priority)).toEqual(late);
});
it('caps Assisted at initial plus two retries and then Operations escalation', () => {
  expect([0, 1, 2].map((n) => coBrokeAssistedNext(n))).toEqual([
    { action: 'OFFER', round: 1 },
    { action: 'OFFER', round: 2 },
    { action: 'OFFER', round: 3 },
  ]);
  expect(coBrokeAssistedNext(3)).toEqual({ action: 'ESCALATE_OPERATIONS' });
  expect(coBrokeAssistedNext(4)).toEqual({ action: 'ESCALATE_OPERATIONS' });
  expect(() => coBrokeAssistedNext(-1)).toThrow();
});
it('expires an acknowledgement exactly at120seconds and rejects rescheduled/accepted offers', () => {
  const offer = {
    state: 'OFFERED',
    visitRevision: 2,
    offeredRevision: 2,
    expiresAt: new Date(ready.getTime() + 120000),
    now: new Date(ready.getTime() + 119999),
    acceptedUserId: null,
  };
  expect(coBrokeOfferCurrent(offer)).toBe(true);
  expect(coBrokeOfferCurrent({ ...offer, now: offer.expiresAt })).toBe(false);
  expect(coBrokeOfferCurrent({ ...offer, visitRevision: 3 })).toBe(false);
  expect(coBrokeOfferCurrent({ ...offer, acceptedUserId: 'another-agent' })).toBe(false);
  expect(coBrokeOfferCurrent({ ...offer, state: 'CANCELLED' })).toBe(false);
});
const candidate = (userId: string, patch: Partial<CoBrokeDispatchCandidate> = {}): CoBrokeDispatchCandidate => ({
  userId,
  organizationId: 'approved-firm',
  approved: true,
  actorAllowed: true,
  optedIn: true,
  onDuty: true,
  conflicting: false,
  breakUntil: null,
  activeAssignments: 0,
  assignmentsToday: 0,
  distanceKm: 2,
  responseSeconds: 40,
  lastAssignedAt: null,
  ...patch,
});
const policy: CoBrokeDispatchRanking = { rankBy: ['workload', 'distance', 'response'], maxActive: 2, maxDaily: 8, maxDistanceKm: 10 };
it('never ranks unapproved, revoked, off-duty, opted-out, conflicting or capped partners', () => {
  const blocked = [
    { approved: false },
    { actorAllowed: false },
    { optedIn: false },
    { onDuty: false },
    { conflicting: true },
    { activeAssignments: 2 },
    { assignmentsToday: 8 },
    { distanceKm: 11 },
    { distanceKm: null },
    { breakUntil: new Date(ready.getTime() + 1) },
  ];
  expect(rankCoBrokeCandidates([...blocked.map((p, i) => candidate('blocked-' + i, p)), candidate('eligible')], policy, ready).map((c) => c.userId)).toEqual([
    'eligible',
  ]);
});
it('honors configured workload/distance/response order without mutating the source', () => {
  const all = [
      candidate('near', { activeAssignments: 1, distanceKm: 1 }),
      candidate('free-far', { distanceKm: 8, responseSeconds: 10 }),
      candidate('free-near', { distanceKm: 2, responseSeconds: 20 }),
    ],
    copy = [...all];
  expect(rankCoBrokeCandidates(all, policy, ready).map((c) => c.userId)).toEqual(['free-near', 'free-far', 'near']);
  expect(rankCoBrokeCandidates(all, { ...policy, rankBy: ['response', 'distance'] }, ready).map((c) => c.userId)).toEqual(['free-far', 'free-near', 'near']);
  expect(all).toEqual(copy);
});
it('uses oldest assignment then stable identity only after equal configured scores', () => {
  const all = [candidate('b'), candidate('a'), candidate('recent', { lastAssignedAt: ready })];
  expect(rankCoBrokeCandidates(all, policy, ready).map((c) => c.userId)).toEqual(['a', 'b', 'recent']);
});
it('treats a break ending now as eligible and never fabricates missing distance or response', () => {
  const all = [candidate('unknown', { distanceKm: null, responseSeconds: null }), candidate('ready', { breakUntil: ready })];
  expect(rankCoBrokeCandidates(all, { ...policy, maxDistanceKm: null }, ready).map((c) => c.userId)).toEqual(['ready', 'unknown']);
  expect(rankCoBrokeCandidates(all, policy, ready).map((c) => c.userId)).toEqual(['ready']);
});
it('rejects invalid caps/ranking or malformed candidate metrics instead of coercing them', () => {
  expect(() => rankCoBrokeCandidates([], { ...policy, maxActive: 0 }, ready)).toThrow();
  expect(() => rankCoBrokeCandidates([], { ...policy, rankBy: ['distance', 'distance'] }, ready)).toThrow();
  expect(rankCoBrokeCandidates([candidate('bad', { responseSeconds: NaN }), candidate('bad-count', { activeAssignments: -1 })], policy, ready)).toEqual([]);
});

it('honors the explicit configurable tie-break when ranking scores are equal', () => {
  const all = [candidate('a', { assignmentsToday: 5 }), candidate('b', { assignmentsToday: 1 })];
  expect(rankCoBrokeCandidates(all, { ...policy, tieBreak: 'FEWEST_TODAY_THEN_ID' }, ready).map((c) => c.userId)).toEqual(['b', 'a']);
  expect(rankCoBrokeCandidates(all, { ...policy, tieBreak: 'STABLE_ID' }, ready).map((c) => c.userId)).toEqual(['a', 'b']);
});
