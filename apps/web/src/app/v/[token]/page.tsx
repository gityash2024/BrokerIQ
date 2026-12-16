import type { Metadata } from 'next';
import { VideoVisitInvitation } from '@/components/site/video-visit-invitation';

export const metadata: Metadata = { title: 'Video visit | BrokerIQ', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function VideoInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <VideoVisitInvitation token={token} />;
}
