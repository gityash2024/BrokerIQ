import 'server-only';
import { redirect } from 'next/navigation';
import { API_URL } from './utils';

/** Server-side fetch for SEO pages (ISR). Returns null on 404. */
export async function sget<T = any>(path: string, revalidate = 60): Promise<T | null> {
  try {
    const res = await fetch(`${process.env.API_INTERNAL_URL || API_URL}/api${path}`, { next: { revalidate } });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getConfig() {
  return sget<any>('/public/config', 120);
}

/** Sale / new-project pages exist only while Super Admin has "sale_listings" on (off by default). */
export async function requireSaleListings() {
  const cfg = await sget('/public/config', 0);
  if (cfg?.flags?.sale_listings !== true) redirect('/rent');
}

/** Core resale/ordinary properties do not enable upcoming New Projects. */
export async function requireOrdinarySaleListings() {
  const cfg = await getConfig();
  if (cfg?.flags?.ordinary_sale_listings !== true && cfg?.flags?.sale_listings !== true) redirect('/rent');
}
