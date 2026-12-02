/** Display dates as day/month/year while API values remain ISO calendar dates. */
export function displayCalendarDate(value: string): string {
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1').replace('T', ' ');
}
export function parseCalendarInput(value: string, mode: 'date' | 'datetime-local' | 'month' = 'date'): string | null {
  if (!value.trim()) return '';
  let iso = value
    .trim()
    .replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1')
    .replace(' ', 'T');
  if (mode === 'month') {
    iso = value.trim().replace(/^(\d{2})\/(\d{4})$/, '$2-$1');
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(iso) ? iso : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(iso)) return null;
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (mode === 'datetime-local' && (!iso.includes('T') || Number(iso.slice(11, 13)) > 23 || Number(iso.slice(14, 16)) > 59)) return null;
  return mode === 'date' ? iso.slice(0, 10) : iso;
}
export const budgetScale = (purpose?: string) =>
  purpose === 'SALE' ? { max: 1_000_000_000, step: 100_000, label: 'Sale' } : { max: 500_000, step: 500, label: 'Rent / month' };
export function budgetSliderAmount(position: number, purpose?: string): number {
  const scale = budgetScale(purpose);
  return Math.round((Math.max(0, Math.min(1, position)) * scale.max) / scale.step) * scale.step;
}
/** Calendar displays use numeric day/month/year; month-only chart labels keep their granularity. */
export function formatUiDate(value: Date | string, options: Intl.DateTimeFormatOptions = {}): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  const { dateStyle, timeStyle, ...rest } = options;
  const monthOnly = !dateStyle && !options.day && !!(options.month || options.year);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    ...rest,
    ...(monthOnly ? { month: '2-digit', year: 'numeric' } : { day: '2-digit', month: '2-digit', year: 'numeric' }),
    ...(timeStyle ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

/** Shared timestamp presentation; storage and timezone comparisons stay ISO-based. */
export function formatUiDateTime(value: Date | string, options: Intl.DateTimeFormatOptions = {}): string {
  return formatUiDate(value, { hour: '2-digit', minute: '2-digit', ...options });
}

export function areaScale(unit?: string | null) {
  return (
    (
      {
        SQ_FT: { max: 50000, step: 50, label: 'sq ft' },
        SQ_YD: { max: 10000, step: 10, label: 'sq yd' },
        SQ_M: { max: 5000, step: 5, label: 'sq m' },
        ACRE: { max: 100, step: 0.1, label: 'acre' },
        HECTARE: { max: 100, step: 0.1, label: 'hectare' },
      } as Record<string, { max: number; step: number; label: string }>
    )[unit || 'SQ_FT'] || { max: 50000, step: 50, label: '' }
  );
}
export function areaSliderAmount(ratio: number, unit?: string | null) {
  const scale = areaScale(unit);
  const value = Math.round((Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0)) * scale.max) / scale.step) * scale.step;
  return Number(value.toFixed(4));
}
export function formatAreaAmount(value: number) {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 }).format(value);
}
