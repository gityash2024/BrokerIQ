import { BadRequestException, ConflictException } from '@nestjs/common';

/** Keep the time instant and clamp a month-end rather than silently overflowing into the next month. */
export function addLeaseMonths(date: Date, months: number) {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}
export function assertLeaseDates(start: Date, end: Date) {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start)
    throw new BadRequestException('Lease end date must not precede its start date');
}
export function assertOwnerVersion(current: Date, expected?: Date | string) {
  if (expected !== undefined && current.getTime() !== new Date(expected).getTime())
    throw new ConflictException('This record changed. Refresh it and review the current details before saving.');
}
export const nextOwnerVersion = (current: Date) => new Date(Math.max(Date.now(), current.getTime() + 1));
