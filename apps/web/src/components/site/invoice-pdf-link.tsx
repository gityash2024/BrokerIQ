'use client';
import type { ComponentProps } from 'react';
import { useI18n } from '@/lib/i18n';
/** The public invoice keeps its token scope; only the selected PDF label locale changes. */
export function InvoicePdfLink({ href, ...props }: ComponentProps<'a'> & { href: string }) {
  const { lang } = useI18n();
  return <a {...props} href={`${href}${href.includes('?') ? '&' : '?'}lang=${encodeURIComponent(lang ?? 'en')}`} />;
}
