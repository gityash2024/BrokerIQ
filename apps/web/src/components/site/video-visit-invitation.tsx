'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { Button } from '../ui/button';
import type { VideoVisitAccess } from '@brokeriq/shared';

export function VideoVisitInvitation({ token }: { token: string }) {
  const visit = useQuery({
    queryKey: ['video-visit-invitation', token],
    queryFn: () => api<VideoVisitAccess>(`/public/video-visits/${encodeURIComponent(token)}`, { auth: false }),
    retry: false,
    refetchInterval: (query) => (query.state.status === 'success' ? 15000 : false),
  });
  const data = visit.data;
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-16">
      <section className="card space-y-3 p-6">
        <h1 className="font-display text-2xl font-semibold">BrokerIQ video visit</h1>
        {visit.isError ? (
          <p>This invitation is unavailable. Ask your broker for the current link.</p>
        ) : data ? (
          <>
            <p className="text-sm text-muted">{formatDateTime(data.scheduledAt)}</p>
            {data.joinUrl ? (
              <Button href={data.joinUrl} external>
                Join video call
              </Button>
            ) : (
              <p>Joining opens at {formatDateTime(data.opensAt)}.</p>
            )}
            <p className="text-sm text-muted">Your host needs to open the room in Jitsi before guests can join.</p>
          </>
        ) : (
          <p className="text-sm text-muted">Loading visit…</p>
        )}
      </section>
    </main>
  );
}
