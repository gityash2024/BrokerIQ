import type { Metadata } from 'next';
import { FirmSearchProperty } from '@/components/site/firm-search-property';

export const metadata: Metadata = { title: 'Rental from WhatsApp Search | BrokerIQ', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function WhatsAppPropertyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <FirmSearchProperty token={token} />;
}
