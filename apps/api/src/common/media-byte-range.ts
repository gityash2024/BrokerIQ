/** One bounded range is sufficient for native audio/video; multipart requests are rejected. */
export function chatMediaRange(value: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return null;
  const start = first === null ? Math.max(0, size - last!) : first;
  const end = first === null || last === null ? size - 1 : Math.min(last, size - 1);
  return start >= 0 && start < size && end >= start ? { start, end } : null;
}
