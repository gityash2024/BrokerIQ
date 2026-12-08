'use client';
import { inventoryNavigation, googleDirections } from '@brokeriq/shared';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useAuth } from '@/lib/auth';
import { useRouteState } from '@/lib/navigation';
import { canUseBrokerChat, hasDelegatedAccess } from '@brokeriq/shared';
import { leadInboxUrl } from '@/lib/inbox-composer';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { CalendarCheck, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, MapPin, MessageCircle, Navigation, Phone, Star, X } from 'lucide-react';
import { VISIT_STATUS_LABELS, parseVisitLocalDateTime, type VisitStatus } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { del, patch, useApiMutation } from '@/lib/hooks';
import { cn, formatDate, img, qs, toLocalInput } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { VisitSlotsButton } from '@/components/broker/visit-slots';
import { VisitItinerary } from '@/components/broker/visit-itinerary';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { VideoJoin } from '@/components/site/video-join';
import { ApiErrorState } from '@/components/ui/api-error';

const STATUS_TONE: Record<VisitStatus, 'brand' | 'info' | 'success' | 'danger' | 'neutral'> = {
  SCHEDULED: 'brand',
  CONFIRMED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  NO_SHOW: 'danger',
};

/** Rolling 7-day window that starts today (so upcoming visits are always visible). */
function startOfWeek(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export default function VisitsPage() {
  const { user } = useAuth();
  const canEdit = hasDelegatedAccess(user, 'leads', 'view', 'edit');
  const canCancel = hasDelegatedAccess(user, 'leads', 'view', 'delete');
  const [week, setWeek] = useRouteState('visits.week', () => startOfWeek(new Date()));
  const [day, setDay] = useRouteState<Date | null>('visits.day', null);
  const [complete, setComplete] = useState<any>(null);
  const [reschedule, setReschedule] = useState<any>(null);
  const [rescheduleAt, setRescheduleAt] = useState('');
  const end = new Date(week.getTime() + 7 * 86400_000);
  const q = useInfiniteQuery({
    queryKey: ['visits', week.toISOString()],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<{ items: any[]; total: number; pages: number }>(
        `/visits${qs({ directions: true, from: week.toISOString(), to: end.toISOString(), paginated: true, page: pageParam, pageSize: 100 })}`,
      ),
    getNextPageParam: (last, pages) => (pages.length < last.pages ? pages.length + 1 : undefined),
  });
  const visits = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const update = useApiMutation(({ id, ...b }: any) => patch(`/visits/${id}`, b), { invalidate: [['visits'], ['broker-dashboard']] });
  const cancel = useApiMutation((id: string) => del('/visits/' + id), { invalidate: [['visits'], ['broker-dashboard']] });
  const days = Array.from({ length: 7 }, (_, i) => new Date(week.getTime() + i * 86400_000));
  const list = useMemo(() => visits.filter((v) => !day || sameDay(new Date(v.scheduledAt), day)), [visits, day]);

  const checkIn = (v: any) => {
    if (!navigator.geolocation) return toast.error('इस browser में location नहीं है');
    navigator.geolocation.getCurrentPosition(
      (p) =>
        update.mutate({ id: v.id, checkInLat: p.coords.latitude, checkInLng: p.coords.longitude }, { onSuccess: () => toast.success('Check-in हो गया 📍') }),
      () => toast.error('Location permission दें'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <>
      <PageHeader
        title="Site visits"
        subtitle="Client को visit से पहले automatic reminder जाता है (WhatsApp/push, अगर connected है)"
        actions={
          <div className="flex gap-2">
            <VisitSlotsButton />
            <Button size="sm" href="/broker/visits/new">
              <CalendarPlus className="size-4" /> Visit schedule करें
            </Button>
          </div>
        }
      />

      <div className="card mb-5 p-3">
        <div className="mb-3 flex items-center justify-between px-1">
          <p className="font-display font-semibold">{formatDate(week, { month: 'long', year: 'numeric' })}</p>
          <div className="flex gap-1">
            <Button size="icon-sm" variant="ghost" onClick={() => (setWeek(new Date(week.getTime() - 7 * 86400_000)), setDay(null))} aria-label="Previous week">
              <ChevronLeft className="size-4" />
            </Button>
            <Button size="xs" variant="secondary" onClick={() => (setWeek(startOfWeek(new Date())), setDay(null))}>
              आज से
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => (setWeek(new Date(week.getTime() + 7 * 86400_000)), setDay(null))} aria-label="Next week">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {days.map((d) => {
            const n = visits.filter((v) => sameDay(new Date(v.scheduledAt), d) && v.status !== 'CANCELLED').length;
            const active = day && sameDay(day, d);
            const today = sameDay(d, new Date());
            return (
              <button
                key={d.toISOString()}
                onClick={() => setDay(active ? null : d)}
                className={cn('relative flex flex-col items-center rounded-xl py-2.5 transition', active ? 'text-white' : 'hover:bg-surface-2')}
              >
                {active && <motion.span layoutId="visit-day" className="absolute inset-0 rounded-xl bg-brand-600" />}
                <span className={cn('relative text-[11px] font-semibold uppercase', active ? 'text-white/80' : 'text-subtle')}>
                  {formatDate(d, { weekday: 'short' })}
                </span>
                <span className={cn('relative font-display text-lg font-semibold', today && !active && 'text-brand-600')}>{d.getDate()}</span>
                <span className="relative flex h-2 gap-0.5">
                  {Array.from({ length: Math.min(n, 4) }, (_, i) => (
                    <span key={i} className={cn('size-1.5 rounded-full', active ? 'bg-white' : 'bg-saffron-500')} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {q.isError ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <div className="grid gap-3 md:grid-cols-2">{<LoadingArtwork className="col-span-full h-40 rounded-2xl" />}</div>
      ) : !list.length ? (
        <Empty
          icon={<CalendarCheck className="size-7" />}
          title={day ? 'इस दिन कोई visit नहीं' : 'इन 7 दिनों में कोई visit नहीं'}
          text="Lead page से या ऊपर वाले button से visit schedule करें।"
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((v, i) => {
            const past = new Date(v.scheduledAt) < new Date();
            const open = v.status === 'SCHEDULED' || v.status === 'CONFIRMED';
            const loc =
              v.listing?.latitude != null && v.listing.longitude != null ? `${v.listing.latitude},${v.listing.longitude}` : (v.address ?? v.listing?.address);
            const route = inventoryNavigation(v.propertySnapshot ?? {}).route ?? (loc ? googleDirections(loc) : null);
            return (
              <motion.div
                key={v.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
                className="card overflow-hidden"
              >
                <div className="flex gap-3 p-4">
                  <div className="grid w-14 shrink-0 place-items-center rounded-xl bg-surface-2 py-2 text-center">
                    <span className="text-[11px] font-semibold text-subtle uppercase">{formatDate(v.scheduledAt, { weekday: 'short' })}</span>
                    <span className="font-display text-xl leading-none font-semibold">{new Date(v.scheduledAt).getDate()}</span>
                    <span className="text-[11px] font-semibold text-brand-600">{formatDate(v.scheduledAt, { timeStyle: 'short' })}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/broker/leads/${v.lead.id}`} className="font-semibold hover:text-brand-600">
                        {v.lead.name || v.lead.phone}
                      </Link>
                      <Badge tone={STATUS_TONE[v.status as VisitStatus]}>{VISIT_STATUS_LABELS[v.status as VisitStatus]}</Badge>
                      {v.mode === 'VIDEO' && <Badge tone="info">Video</Badge>}
                    </div>
                    <VisitItinerary snapshot={v.propertySnapshot} />
                    {v.propertySnapshot && (
                      <p className="mt-1 text-sm text-muted">
                        {v.propertySnapshot.title} · {v.propertySnapshot.bhk != null ? `${v.propertySnapshot.bhk} BHK · ` : ''}
                        {v.propertySnapshot.purpose} {v.propertySnapshot.price != null ? ` · ₹${Number(v.propertySnapshot.price).toLocaleString('en-IN')}` : ''}{' '}
                        · {v.propertySnapshot.availability}
                      </p>
                    )}
                    {v.listing ? (
                      <Link href={`/property/${v.listing.slug}`} target="_blank" className="mt-1 flex items-center gap-2 text-sm text-muted hover:text-fg">
                        {v.listing.coverUrl && <img src={img(v.listing.coverUrl, 80)} alt="" className="size-8 rounded-lg object-cover" />}
                        <span className="line-clamp-1">{v.listing.title}</span>
                      </Link>
                    ) : (
                      v.address && (
                        <p className="mt-1 flex items-center gap-1 text-sm text-muted">
                          <MapPin className="size-3.5" /> {v.address}
                        </p>
                      )
                    )}
                    {v.checkInAt && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-emerald-600">
                        <Navigation className="size-3" /> Checked-in {formatDate(v.checkInAt, { timeStyle: 'short' })}
                      </p>
                    )}
                    {v.feedback && <p className="mt-1 line-clamp-2 text-xs text-muted">“{v.feedback}”</p>}
                    {v.rating && (
                      <p className="mt-1 flex">
                        {Array.from({ length: 5 }, (_, k) => (
                          <Star key={k} className={cn('size-3.5', k < v.rating ? 'fill-saffron-500 text-saffron-500' : 'text-line')} />
                        ))}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-surface-2/50 px-4 py-2.5">
                  {!past && <VideoJoin visit={v} size="xs" />}
                  <Button size="icon-sm" variant="ghost" href={`tel:${v.lead.phone}`} aria-label="Call">
                    <Phone className="size-4" />
                  </Button>
                  {canUseBrokerChat(user) && (
                    <>
                      <Button size="icon-sm" variant="ghost" href={leadInboxUrl(v.lead.id)} aria-label="WhatsApp">
                        <MessageCircle className="size-4 text-emerald-600" />
                      </Button>
                      <Button size="xs" variant="secondary" href={leadInboxUrl(v.lead.id, 'SMS')} aria-label="SMS">
                        SMS
                      </Button>
                      <Button size="xs" variant="secondary" href={leadInboxUrl(v.lead.id, 'EMAIL')}>
                        Email
                      </Button>
                    </>
                  )}
                  {route && (
                    <Button size="icon-sm" variant="ghost" external href={route} aria-label="Directions">
                      <Navigation className="size-4" />
                    </Button>
                  )}
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    {open && canEdit && (
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => {
                          setReschedule(v);
                          setRescheduleAt(toLocalInput(new Date(v.scheduledAt)));
                        }}
                      >
                        Reschedule
                      </Button>
                    )}
                    {open && v.status === 'SCHEDULED' && !past && (
                      <Button size="xs" variant="secondary" onClick={() => update.mutate({ id: v.id, status: 'CONFIRMED' })}>
                        Confirm
                      </Button>
                    )}
                    {open && !v.checkInAt && (
                      <Button size="xs" variant="secondary" onClick={() => checkIn(v)}>
                        <MapPin className="size-3.5" /> Check-in
                      </Button>
                    )}
                    {open && (
                      <Button size="xs" variant="success" onClick={() => setComplete(v)}>
                        <Check className="size-3.5" /> Done
                      </Button>
                    )}
                    {open && past && (
                      <Button size="xs" variant="ghost" onClick={() => update.mutate({ id: v.id, status: 'NO_SHOW' })}>
                        No-show
                      </Button>
                    )}
                    {open && canCancel && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={cancel.isPending}
                        aria-label="Cancel visit"
                        onClick={() => {
                          if (window.confirm('Cancel this site visit?')) cancel.mutate(v.id);
                        }}
                      >
                        <X className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
      <CompleteVisit
        visit={complete}
        onClose={() => setComplete(null)}
        onSave={(b) =>
          update.mutate({ id: complete.id, status: 'COMPLETED', ...b }, { onSuccess: () => (setComplete(null), toast.success('Visit completed')) })
        }
        saving={update.isPending}
      />
      {q.hasNextPage && (
        <Button loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          Load more visits ({visits.length} / {q.data?.pages[0].total})
        </Button>
      )}
      <Dialog
        open={!!reschedule}
        onOpenChange={(open) => !open && setReschedule(null)}
        title="Reschedule visit"
        footer={
          <Button
            disabled={!parseVisitLocalDateTime(rescheduleAt)}
            loading={update.isPending}
            onClick={() =>
              update.mutate(
                { id: reschedule.id, scheduledAt: parseVisitLocalDateTime(rescheduleAt)!.toISOString(), expectedUpdatedAt: reschedule.updatedAt },
                { onSuccess: () => setReschedule(null) },
              )
            }
          >
            Save
          </Button>
        }
      >
        <Field label="Date & time">
          <Input type="datetime-local" value={rescheduleAt} onChange={(e) => setRescheduleAt(e.target.value)} />
        </Field>
      </Dialog>
    </>
  );
}

function CompleteVisit({
  visit,
  onClose,
  onSave,
  saving,
}: {
  visit: any;
  onClose: () => void;
  onSave: (b: { feedback: string | null; rating: number | null }) => void;
  saving: boolean;
}) {
  const [feedback, setFeedback] = useState('');
  const [rating, setRating] = useState(0);
  return (
    <Dialog
      open={!!visit}
      onOpenChange={(v) => !v && onClose()}
      title="Visit कैसी रही?"
      description="Client का interest और feedback — अगला step तय करने में मदद करेगा।"
      size="sm"
      footer={
        <Button variant="success" loading={saving} onClick={() => onSave({ feedback: feedback || null, rating: rating || null })}>
          Save
        </Button>
      }
    >
      <p className="mb-2 text-sm font-semibold">Client interest</p>
      <div className="mb-4 flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} onClick={() => setRating(n)} aria-label={`${n} star`}>
            <Star className={cn('size-8 transition', n <= rating ? 'scale-110 fill-saffron-500 text-saffron-500' : 'text-line hover:text-saffron-300')} />
          </button>
        ))}
      </div>
      <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="जैसे: Layout पसंद आया, price पर negotiate करना चाहते हैं" />
    </Dialog>
  );
}
