import { formatUiDateTime } from '@brokeriq/shared';
import { formatUiDate } from '@brokeriq/shared';
import { JumpFlatList } from '@/components/list-jump';
import { inventoryNavigation, googleDirections } from '@brokeriq/shared';
import { LoadingArtwork } from '@/components/request-loader';
import { VisitItinerary } from '@/components/visit-properties';
import { DateTimeField } from '@/components/date-time-field';
import { VideoVisitActions } from '@/components/video-visit-actions';
import { LeadContactActions } from '@/components/lead-contact-actions';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';
import { router } from 'expo-router';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { CalendarCheck, Check, MapPin, Navigation, Phone, Star, X } from 'lucide-react-native';
import { hasDelegatedAccess, VISIT_STATUS_LABELS, type VisitStatus } from '@brokeriq/shared';
import { api, del, assertAccountContext, captureAccountContext, errorMessage, patch, qs } from '@/lib/api';
import { checkInVisit } from '@/lib/visit-check-in';
import { useApiMutation } from '@/lib/hooks';
import { reconcileLocalReminders } from '@/lib/push';
import { toast } from '@/lib/toast';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, Chip, Empty, ErrorView, Header, IconBtn, Input, PressableScale, Row, Screen, Sheet, Txt } from '@/ui';

const TONE: Record<string, string> = { SCHEDULED: '#4F46E5', CONFIRMED: '#0EA5E9', COMPLETED: '#10B981', CANCELLED: '#94A3B8', NO_SHOW: '#E11D48' };

export default function Visits() {
  const { c } = useTheme();
  const { user } = useAuth();
  const canEdit = hasDelegatedAccess(user, 'leads', 'view', 'edit');
  const canCancel = hasDelegatedAccess(user, 'leads', 'view', 'delete');
  const queryClient = useQueryClient();
  const [days, setDays] = useState(0);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() + days);
  const end = new Date(start.getTime() + 7 * 86400_000);
  const q = useInfiniteQuery({
    queryKey: ['visits', days],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<{ items: any[]; total: number; pages: number }>(
        `/visits${qs({ directions: true, from: start.toISOString(), to: end.toISOString(), paginated: true, page: pageParam, pageSize: 50 })}`,
      ),
    getNextPageParam: (last, pages) => (pages.length < last.pages ? pages.length + 1 : undefined),
  });
  const upd = useApiMutation(({ id, ...b }: any) => patch(`/visits/${id}`, b), {
    invalidate: [['visits'], ['broker-dashboard']],
    onSuccess: () => {
      void reconcileLocalReminders().catch(() => undefined);
    },
  });
  const cancel = useApiMutation((id: string) => del('/visits/' + id), {
    invalidate: [['visits'], ['broker-dashboard']],
    onSuccess: () => {
      void reconcileLocalReminders().catch(() => undefined);
    },
  });
  const [done, setDone] = useState<any>(null);
  const [reschedule, setReschedule] = useState<any>(null);
  const [rescheduleAt, setRescheduleAt] = useState<Date | null>(null);
  const [fb, setFb] = useState({ feedback: '', rating: 0 });
  const checkIn = async (v: any) => {
    const owner = captureAccountContext();
    try {
      await checkInVisit(v.id, owner);
      assertAccountContext(owner);
      await queryClient.invalidateQueries({ queryKey: ['visits'] });
      assertAccountContext(owner);
      toast.success('Check-in हो गया 📍');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <Screen scroll={false} padded={false} edges={['top', 'bottom']}>
      <Header
        title="Site visits"
        subtitle={`${formatUiDate(start, { day: 'numeric', month: 'short' })} – ${formatUiDate(new Date(end.getTime() - 1), { day: 'numeric', month: 'short' })}`}
      />
      <Row style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
        <Chip label="← पिछले 7 दिन" onPress={() => setDays(days - 7)} />
        <Chip label="आज से" active={days === 0} onPress={() => setDays(0)} />
        <Chip label="अगले 7 दिन →" onPress={() => setDays(days + 7)} />
      </Row>
      {q.isError ? (
        <ErrorView error={q.error} />
      ) : (
        <JumpFlatList
          data={q.data?.pages.flatMap((page) => page.items) ?? []}
          onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
          ListFooterComponent={q.hasNextPage ? <Button title="Load more visits" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} /> : null}
          keyExtractor={(x) => x.id}
          refreshing={q.isRefetching}
          onRefresh={() => q.refetch()}
          contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10, paddingBottom: 40 }}
          ListEmptyComponent={
            q.isLoading ? (
              <LoadingArtwork h={120} />
            ) : (
              <Empty icon={<CalendarCheck size={28} color={c.brand} />} title="कोई visit नहीं" text="Lead page से visit schedule करें।" />
            )
          }
          renderItem={({ item: v, index }) => {
            const open = v.status === 'SCHEDULED' || v.status === 'CONFIRMED';
            const loc =
              v.listing?.latitude != null && v.listing.longitude != null ? `${v.listing.latitude},${v.listing.longitude}` : (v.address ?? v.listing?.address);
            const route = inventoryNavigation(v.propertySnapshot ?? {}).route ?? (loc ? googleDirections(loc) : null);
            return (
              <Animated.View entering={FadeInDown.delay(Math.min(index, 10) * 30)}>
                <Card style={{ padding: 14, gap: 8 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Txt v="bodyStrong" onPress={() => router.push(`/lead/${v.lead.id}`)}>
                      {v.lead.name}
                    </Txt>
                    <Badge label={VISIT_STATUS_LABELS[v.status as VisitStatus]} color={TONE[v.status]} />
                  </Row>
                  <Txt v="small" color="brand">
                    {formatUiDateTime(new Date(v.scheduledAt), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  </Txt>
                  {!!(v.propertySnapshot?.title || v.listing?.title || v.address) && (
                    <Row gap={4}>
                      <MapPin size={13} color={c.muted} />
                      <Txt v="small" color="muted" style={{ flex: 1 }}>
                        {v.propertySnapshot?.title ?? v.listing?.title ?? v.address}
                      </Txt>
                    </Row>
                  )}
                  {v.propertySnapshot && (
                    <Txt v="caption" color="muted">
                      {v.propertySnapshot.bhk != null ? `${v.propertySnapshot.bhk} BHK · ` : ''}
                      {v.propertySnapshot.purpose}
                      {v.propertySnapshot.price != null ? ` · ₹${Number(v.propertySnapshot.price).toLocaleString('en-IN')}` : ''} ·{' '}
                      {v.propertySnapshot.availability}
                    </Txt>
                  )}
                  <VisitItinerary snapshot={v.propertySnapshot} />
                  {v.checkInAt && (
                    <Txt v="caption" color="success">
                      📍 Checked-in {new Date(v.checkInAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                    </Txt>
                  )}
                  <Row wrap gap={6}>
                    <VideoVisitActions visit={v} />
                    <LeadContactActions lead={v.lead} />
                    <IconBtn onPress={() => Linking.openURL(`tel:${v.lead.phone}`)} style={{ backgroundColor: c.surface2 }}>
                      <Phone size={17} color={c.brand} />
                    </IconBtn>
                    {!!route && (
                      <IconBtn onPress={() => Linking.openURL(route)} style={{ backgroundColor: c.surface2 }}>
                        <Navigation size={17} color={c.brand} />
                      </IconBtn>
                    )}
                    {open && canEdit && (
                      <Chip
                        label="Reschedule"
                        onPress={() => {
                          setReschedule(v);
                          setRescheduleAt(new Date(v.scheduledAt));
                        }}
                      />
                    )}
                    {open && v.status === 'SCHEDULED' && <Chip label="Confirm" onPress={() => upd.mutate({ id: v.id, status: 'CONFIRMED' })} />}
                    {open && !v.checkInAt && <Chip label="📍 Check-in" onPress={() => checkIn(v)} />}
                    {open && <Chip label="✓ Done" color={c.success} active onPress={() => (setDone(v), setFb({ feedback: '', rating: 0 }))} />}
                    {open && new Date(v.scheduledAt) < new Date() && <Chip label="No-show" onPress={() => upd.mutate({ id: v.id, status: 'NO_SHOW' })} />}
                    {open && canCancel && (
                      <IconBtn
                        accessibilityLabel="Cancel visit"
                        onPress={() =>
                          Alert.alert('Cancel this site visit?', undefined, [
                            { text: 'Keep', style: 'cancel' },
                            { text: 'Cancel visit', style: 'destructive', onPress: () => cancel.mutate(v.id) },
                          ])
                        }
                      >
                        <X size={17} color={c.muted} />
                      </IconBtn>
                    )}
                  </Row>
                </Card>
              </Animated.View>
            );
          }}
        />
      )}
      <Sheet open={!!reschedule} onClose={() => setReschedule(null)} title="Reschedule visit">
        <DateTimeField value={rescheduleAt} onChange={setRescheduleAt} />
        <Button
          title="Save"
          disabled={!rescheduleAt}
          loading={upd.isPending}
          onPress={() =>
            upd.mutate(
              { id: reschedule.id, scheduledAt: rescheduleAt!.toISOString(), expectedUpdatedAt: reschedule.updatedAt },
              { onSuccess: () => setReschedule(null) },
            )
          }
        />
      </Sheet>
      <Sheet open={!!done} onClose={() => setDone(null)} title="Visit कैसी रही?">
        <Row>
          {[1, 2, 3, 4, 5].map((n) => (
            <PressableScale key={n} onPress={() => setFb({ ...fb, rating: n })}>
              <Star size={34} color="#F59E0B" fill={n <= fb.rating ? '#F59E0B' : 'transparent'} />
            </PressableScale>
          ))}
        </Row>
        <Input value={fb.feedback} onChangeText={(v) => setFb({ ...fb, feedback: v })} multiline placeholder="Client का feedback" />
        <Button
          title="Save"
          variant="success"
          icon={<Check size={18} color="#fff" />}
          onPress={() =>
            upd.mutate(
              { id: done.id, status: 'COMPLETED', feedback: fb.feedback || null, rating: fb.rating || null },
              { onSuccess: () => (setDone(null), toast.success('Visit completed')) },
            )
          }
        />
      </Sheet>
    </Screen>
  );
}
