import { displayCalendarDate, parseCalendarInput } from '@brokeriq/shared';

export type ReportingPeriod = '7' | '30' | '90' | '365' | 'FY' | 'custom';
export type ReportingRange = { from: string; to: string };
const DAY = 86_400_000;
const IST = 330 * 60_000;

/** Reporting presets use complete India calendar dates, independent of the device timezone. */
export function reportingRange(period: Exclude<ReportingPeriod, 'custom'>, now = new Date()): ReportingRange {
  const india = new Date(now.getTime() + IST);
  const to = india.toISOString().slice(0, 10);
  if (period === 'FY') {
    const year = india.getUTCFullYear() - (india.getUTCMonth() < 3 ? 1 : 0);
    return { from: `${year}-04-01`, to };
  }
  const midnight = Date.parse(`${to}T00:00:00.000Z`);
  return { from: new Date(midnight - (Number(period) - 1) * DAY).toISOString().slice(0, 10), to };
}

export function reportingRangeDraft(range: ReportingRange) {
  return { from: displayCalendarDate(range.from), to: displayCalendarDate(range.to) };
}

/** Keep partially entered dates out of requests and exports until explicitly applied. */
export function parseReportingRange(draft: ReportingRange): ReportingRange | null {
  const from = parseCalendarInput(draft.from);
  const to = parseCalendarInput(draft.to);
  if (!from || !to || from > to) return null;
  if (Date.parse(to) - Date.parse(from) > 3 * 366 * DAY) return null;
  return { from, to };
}
