import { formatUiDate } from '@brokeriq/shared';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://brokeriqapi.mymultimeds.com').replace(/\/$/, '');
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://brokeriq.mymultimeds.com').replace(/\/$/, '');

/** On-the-fly resize for Cloudinary and self-hosted (/api/media) URLs; no-op for other hosts. */
export function img(url: string | null | undefined, w = 800): string {
  if (!url) return '';
  if (url.includes('res.cloudinary.com') && url.includes('/upload/') && !url.includes('/upload/w_')) {
    return url.replace('/upload/', `/upload/w_${w},c_limit,q_auto,f_auto/`);
  }
  if (/\/api\/media\/(?:f|property-photo)\//.test(url) && !url.includes('?')) {
    const width = [320, 480, 800, 1200].find((x) => x >= w);
    return width ? `${url}?w=${width}` : url;
  }
  return url;
}

export function qs(params: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function formatDate(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' }) {
  if (!d) return '—';
  return formatUiDate(d, opts);
}

export function formatDateTime(d: string | Date | null | undefined) {
  return formatDate(d, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function safeTimeAgo(date: string | Date | null | undefined): string {
  if (!date) return '—';
  try {
    const d = typeof date === 'string' ? new Date(date) : date;
    const t = d.getTime();
    if (isNaN(t)) return '—';
    const s = Math.floor((Date.now() - t) / 1000);
    if (s < 45) return 'just now';
    if (s < 60) return `${s}s ago`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const days = Math.floor(h / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
  } catch {
    return '—';
  }
}
