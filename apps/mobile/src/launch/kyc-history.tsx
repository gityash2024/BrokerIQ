import { useAuth } from '@/lib/auth';
import { formatUiDateTime } from '@brokeriq/shared';
import { InlineLoader } from '@/components/request-loader';
import { useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button, Sheet, Txt } from '@/ui';
import { KycMedia } from './kyc-media';
export function KycHistory({ member }: { member?: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const q = useInfiniteQuery({
    queryKey: ['kyc-history', user?.id, member],
    enabled: !!user,
    staleTime: 15000,
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ items: any[]; nextCursor: string | null }>(
        `/broker/team/agent-kyc/history?member=${encodeURIComponent(member ?? '')}&cursor=${encodeURIComponent(pageParam)}`,
      ),
    getNextPageParam: (last) => last.nextCursor || undefined,
  });
  if (q.isPending || (!q.isError && !q.data?.pages.some((page) => page.items.length))) return null;
  return (
    <>
      <Button title="पिछली KYC submissions" size="sm" variant="secondary" onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="KYC इतिहास">
        <ScrollView contentContainerStyle={{ gap: 14 }}>
          {q.isError ? (
            <>
              <Txt>{q.error.message}</Txt>
              <Button title="Retry" onPress={() => q.refetch()} />
            </>
          ) : q.isPending ? (
            <InlineLoader />
          ) : (
            <>
              {!q.data?.pages.some((p) => p.items.length) && <Txt>पिछली submission नहीं है।</Txt>}
              {q.data?.pages
                .flatMap((p) => p.items)
                .map((d) => (
                  <View key={d.id} style={{ gap: 8 }}>
                    <Txt v="caption">
                      {d.docType} · {d.docNumber?.startsWith('LIVELINESS_') ? d.docNumber : ''} · {d.status} ·{' '}
                      {formatUiDateTime(new Date(d.createdAt), { hour: '2-digit', minute: '2-digit' })}
                    </Txt>
                    {!!d.reviewNote && <Txt>{d.reviewNote}</Txt>}
                    <KycMedia uri={d.fileUrl} style={{ height: 250 }} />
                  </View>
                ))}
              {q.hasNextPage && <Button title="और देखें" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} />}
            </>
          )}
        </ScrollView>
      </Sheet>
    </>
  );
}
