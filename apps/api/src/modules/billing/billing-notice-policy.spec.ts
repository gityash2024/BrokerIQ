import { billingNoticeCopy } from './billing-notice-copy';
import {
  billingNoticeKey,
  billingNoticeMilestone,
  effectivePeriodAt,
  expiredNoticePeriod,
  type EndingNoticePeriod,
  type NoticePeriod,
} from './billing-notice-policy';

const day = 86400_000;
const now = new Date('2026-12-09T06:00:00Z');
const period = (overrides: Partial<NoticePeriod> = {}): EndingNoticePeriod =>
  ({
    source: 'MANUAL_GRANT',
    sourceId: 'grant-a',
    plan: { code: 'BUSINESS', name: 'Business' },
    startsAt: new Date(now.valueOf() - 20 * day),
    endsAt: new Date(now.valueOf() + 7 * day),
    createdAt: new Date(now.valueOf() - 20 * day),
    ...overrides,
  }) as EndingNoticePeriod;

describe('subscription reminder deadlines and identity', () => {
  it.each([
    [7 * day + 1, null],
    [7 * day, 7],
    [3 * day + 1, 7],
    [3 * day, 3],
    [day + 1, 3],
    [day, 1],
    [1, 1],
    [0, 0],
    [-day * 10, 0],
  ])('selects the current threshold at remaining %i ms', (remaining, expected) => {
    expect(billingNoticeMilestone(new Date(now.valueOf() + Number(remaining)), now)).toBe(expected);
  });

  it('does not turn an invalid date into an expiry', () => {
    expect(billingNoticeMilestone(new Date('invalid'), now)).toBeNull();
  });

  it('keys distinguish organization, recipient, source, deadline and milestone', () => {
    const p = period();
    const a = billingNoticeKey('org-a', 'user-a', p, 7);
    expect(billingNoticeKey('org-a', 'user-a', p, 7)).toBe(a);
    expect(
      new Set([
        a,
        billingNoticeKey('org-b', 'user-a', p, 7),
        billingNoticeKey('org-a', 'user-b', p, 7),
        billingNoticeKey('org-a', 'user-a', period({ sourceId: 'grant-b' }), 7),
        billingNoticeKey('org-a', 'user-a', period({ source: 'SUBSCRIPTION' }), 7),
        billingNoticeKey('org-a', 'user-a', period({ endsAt: new Date(p.endsAt.valueOf() + day) }), 7),
        billingNoticeKey('org-a', 'user-a', p, 3),
      ]).size,
    ).toBe(7);
  });

  it('manual newest-start downgrade takes priority and older valid grant returns afterward', () => {
    const old = period();
    const newer = period({
      sourceId: 'grant-b',
      startsAt: new Date(now.valueOf() - day),
      endsAt: new Date(now.valueOf() + day),
      plan: { code: 'STARTER', name: 'Starter' },
    });
    const activation = period({ source: 'ACTIVATION_TRIAL', sourceId: 'trial', startsAt: now });
    expect(effectivePeriodAt([old, newer, activation], now)?.sourceId).toBe('grant-b');
    expect(effectivePeriodAt([old, newer, activation], newer.endsAt)?.sourceId).toBe('grant-a');
  });

  it('does not notify an expiry masked by another grant or a lifetime grant', () => {
    const ended = period({ endsAt: now });
    const mask = period({ sourceId: 'mask', startsAt: new Date(now.valueOf() - day), endsAt: null });
    expect(expiredNoticePeriod([ended, mask], now)).toBeNull();
  });

  it('missed expiry recovery selects only the most recent meaningful ended period', () => {
    const old = period({ sourceId: 'old', endsAt: new Date(now.valueOf() - 4 * day) });
    const latest = period({ sourceId: 'new', startsAt: new Date(now.valueOf() - 5 * day), endsAt: new Date(now.valueOf() - 2 * day) });
    expect(expiredNoticePeriod([old, latest], now)?.sourceId).toBe('new');
  });
});

describe('subscription notice copy', () => {
  it.each(['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'])('renders complete copy in %s', (locale) => {
    const upcoming = billingNoticeCopy(locale, 7, 'Business', 'Starter', now);
    const expired = billingNoticeCopy(locale, 0, 'Business', 'Starter', now);
    expect(upcoming.title).toBeTruthy();
    expect(expired.body).toContain('Business');
    expect(expired.body).toContain('Starter');
    expect(expired.body).not.toMatch(/\{(?:plan|date|fallback)\}/);
    expect(expired.body).toContain('IST');
    if (locale !== 'en') expect(expired.title).not.toBe(billingNoticeCopy('en', 0, 'Business', 'Starter', now).title);
  });

  it('normalizes language tags and safely falls back for an unsupported locale', () => {
    expect(billingNoticeCopy('hi-IN', 1, 'Pro', 'Free', now).title).toBe(billingNoticeCopy('hi', 1, 'Pro', 'Free', now).title);
    expect(billingNoticeCopy('unknown', 1, 'Pro', 'Free', now).title).toBe(billingNoticeCopy('en', 1, 'Pro', 'Free', now).title);
  });
});
