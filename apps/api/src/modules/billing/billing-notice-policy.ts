import { createHash } from 'node:crypto';

export type NoticeMilestone = 7 | 3 | 1 | 0;
export type NoticeSource = 'MANUAL_GRANT' | 'ACTIVATION_TRIAL' | 'SIGNUP_TRIAL' | 'SUBSCRIPTION';
export interface NoticePlan {
  code: string;
  name: string;
}
export interface NoticePeriod {
  source: NoticeSource;
  sourceId: string;
  plan: NoticePlan;
  startsAt: Date;
  endsAt: Date | null;
  createdAt: Date;
}
export type EndingNoticePeriod = NoticePeriod & { endsAt: Date };

/** Missed ticks send the current threshold, never a burst of obsolete reminders. */
export function billingNoticeMilestone(endsAt: Date, now: Date): NoticeMilestone | null {
  const left = endsAt.getTime() - now.getTime();
  if (!Number.isFinite(left)) return null;
  if (left <= 0) return 0;
  if (left <= 86400_000) return 1;
  if (left <= 3 * 86400_000) return 3;
  if (left <= 7 * 86400_000) return 7;
  return null;
}

/** A receipt binds to one owner, source revision/deadline and threshold. */
export function billingNoticeKey(orgId: string, userId: string, period: EndingNoticePeriod, milestone: NoticeMilestone) {
  const identity = JSON.stringify([orgId, userId, period.source, period.sourceId, period.endsAt.toISOString(), milestone]);
  return 'billing-notice:' + createHash('sha256').update(identity).digest('hex');
}

export function latestNoticePeriod(periods: EndingNoticePeriod[]): EndingNoticePeriod | null {
  return (
    [...periods].sort(
      (a, b) => b.endsAt.getTime() - a.endsAt.getTime() || b.startsAt.getTime() - a.startsAt.getTime() || b.sourceId.localeCompare(a.sourceId),
    )[0] ?? null
  );
}

/** An obscured underlying period must not advertise an expiry as effective access. */
export function effectivePeriodAt(periods: NoticePeriod[], at: Date): NoticePeriod | null {
  const active = periods.filter((period) => period.startsAt <= at && (!period.endsAt || period.endsAt > at));
  for (const source of ['MANUAL_GRANT', 'ACTIVATION_TRIAL', 'SIGNUP_TRIAL', 'SUBSCRIPTION'] as const) {
    const matching = active.filter((period) => period.source === source);
    const winner = matching.sort(
      (a, b) => b.startsAt.getTime() - a.startsAt.getTime() || b.createdAt.getTime() - a.createdAt.getTime() || b.sourceId.localeCompare(a.sourceId),
    )[0];
    if (winner) return winner;
  }
  return null;
}

/** Only the last meaningful ended period needs a catch-up expiry notice. */
export function expiredNoticePeriod(periods: NoticePeriod[], now: Date): EndingNoticePeriod | null {
  const ended = latestNoticePeriod(periods.filter((period): period is EndingNoticePeriod => !!period.endsAt && period.endsAt <= now));
  if (!ended) return null;
  const previous = effectivePeriodAt(periods, new Date(ended.endsAt.getTime() - 1));
  return previous?.source === ended.source && previous.sourceId === ended.sourceId ? ended : null;
}
