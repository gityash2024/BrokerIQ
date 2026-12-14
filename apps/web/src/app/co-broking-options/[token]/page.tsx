import type { Metadata } from 'next';
import { CoBrokeClientOptionsPage } from '@/components/broker/cobroking-client-options';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata: Metadata = { title: 'Property options | BrokerIQ', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CoBrokeClientOptionsPage key={token} token={token} />;
}
