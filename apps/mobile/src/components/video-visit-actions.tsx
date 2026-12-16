import { useState } from 'react';
import { Linking, Share } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { formatUiDateTime, type VideoVisitAccess } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useFlag } from '@/lib/config';
import { showError } from '@/lib/hooks';
import { Button, Chip, ErrorView, Loader, Sheet, Txt } from '@/ui';

export function VideoVisitActions({ visit, tenant = false }: { visit: { id: string; mode?: string; status?: string }; tenant?: boolean }) {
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
  const data = access.data;
  if (!enabled || !active) return null;
  return (
    <>
      <Chip label="Video visit" onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Video visit">
        {access.isError ? (
          <ErrorView error={access.error} onRetry={() => access.refetch()} />
        ) : data ? (
          <>
            <Txt color="muted">{formatUiDateTime(new Date(data.scheduledAt))}</Txt>
            {data.joinUrl ? (
              <Button title={tenant ? 'Join video call' : 'Start or join in Jitsi'} onPress={() => void Linking.openURL(data.joinUrl!).catch(showError)} />
            ) : (
              <Txt>Joining opens at {formatUiDateTime(new Date(data.opensAt))}.</Txt>
            )}
            {!tenant && <Txt color="muted">The host signs in to Jitsi to open the room.</Txt>}
            {data.inviteUrl && (
              <Button variant="secondary" title="Share client invitation" onPress={() => void Share.share({ message: data.inviteUrl! }).catch(showError)} />
            )}
          </>
        ) : (
          <Loader />
        )}
      </Sheet>
    </>
  );
}
