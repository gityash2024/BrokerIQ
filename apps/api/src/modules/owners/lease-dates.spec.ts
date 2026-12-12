import { addLeaseMonths, assertLeaseDates, assertOwnerVersion, nextOwnerVersion } from './lease-dates';

describe('lease calendar and revision safety', () => {
  it.each([
    ['2027-01-31T12:30:00Z', 1, '2027-02-28T12:30:00.000Z'],
    ['2028-01-31T12:30:00Z', 1, '2028-02-29T12:30:00.000Z'],
    ['2026-12-31T12:30:00Z', 2, '2027-02-28T12:30:00.000Z'],
  ])('clamps month-end renewal %s without mutating the original', (value, months, expected) => {
    const original = new Date(value);
    expect(addLeaseMonths(original, months).toISOString()).toBe(expected);
    expect(original.toISOString()).toBe(new Date(value).toISOString());
  });

  it('rejects invalid or reversed dates and preserves a same-day term', () => {
    expect(() => assertLeaseDates(new Date('invalid'), new Date())).toThrow();
    expect(() => assertLeaseDates(new Date('2027-02-01'), new Date('2027-01-31'))).toThrow();
    expect(() => assertLeaseDates(new Date('2027-02-01'), new Date('2027-02-01'))).not.toThrow();
  });

  it('rejects stale versions and advances revisions even when the clock has moved backwards', () => {
    const current = new Date('2099-01-01');
    expect(() => assertOwnerVersion(current, '2098-01-01')).toThrow();
    expect(() => assertOwnerVersion(current, current.toISOString())).not.toThrow();
    expect(nextOwnerVersion(current).getTime()).toBe(current.getTime() + 1);
  });
});
