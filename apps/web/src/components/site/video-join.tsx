'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Video } from 'lucide-react';
import { api } from '@/lib/api';
import { useFlag } from '@/lib/config';
import { formatDateTime } from '@/lib/utils';
import type { VideoVisitAccess } from '@brokeriq/shared';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { ApiErrorState } from '../ui/api-error';
import { CopyField } from '../panel/integration-card';

export function VideoJoin({
  visit,
  size = 'sm',
  tenant = false,
}: {
  visit: { id: string; mode?: string; status?: string };
  size?: 'xs' | 'sm';
  tenant?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const enabled = useFlag('video_visits');
  const active = visit.mode === 'VIDEO' && ['SCHEDULED', 'CONFIRMED'].includes(visit.status ?? '');
  const path = `${tenant ? '/me' : ''}/visits/${encodeURIComponent(visit.id)}/video`;
  const access = useQuery({
    queryKey: ['video-visit', path],
    queryFn: () => api<VideoVisitAccess>(path),
    enabled: enabled && active && open,
    refetchInterval: open ? 15000 : false,
  });
  if (!enabled || !active) return null;
  return (
    <>
      <Button size={size} variant="secondary" onClick={() => setOpen(true)}>
        <Video className="size-4" /> Video visit
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Video visit" size="sm">
        {access.isError ? (
          <ApiErrorState error={access.error} onRetry={() => access.refetch()} />
        ) : access.data ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">{formatDateTime(access.data.scheduledAt)}</p>
            {access.data.joinUrl ? (
              <Button href={access.data.joinUrl} external>
                {tenant ? 'Join video call' : 'Start or join in Jitsi'}
              </Button>
            ) : (
              <p>Joining opens at {formatDateTime(access.data.opensAt)}.</p>
            )}
            {!tenant && <p className="text-sm text-muted">The host signs in to Jitsi to open the room.</p>}
            {access.data.inviteUrl && <CopyField label="Client invitation" value={access.data.inviteUrl} />}
          </div>
        ) : (
          <p className="text-sm text-muted">Opening video visit…</p>
        )}
      </Dialog>
    </>
  );
}
