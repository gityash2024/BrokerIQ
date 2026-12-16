'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Truck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MOVE_IN_SERVICES, type MoveInVendor, type ServiceRequestDetails } from '@brokeriq/shared';
import { formatDateTime, img } from '@/lib/utils';
import { Dialog } from '../ui/dialog';
import { Button } from '../ui/button';
import { Field, Input, Textarea } from '../ui/field';
import { ApiErrorState } from '../ui/api-error';
import { LoadingArtwork } from '../ui/request-loader';
import { Avatar, Empty } from '../ui/misc';
import { useFlag } from '@/lib/config';

export const SERVICE_LABELS: Record<string, string> = MOVE_IN_SERVICES;

/** Hidden while Super Admin has "move_in_services" switched off. */
export function MoveInServices(props: { localityId?: string; listingId?: string; title?: string; standalone?: boolean }) {
  return useFlag('move_in_services') ? <MoveInServicesInner {...props} /> : null;
}

/** Move-in partners (added by BrokerIQ) — request a callback; hidden when there are none. */
function MoveInServicesInner({
  localityId,
  listingId,
  title = 'Move-in services',
  standalone = false,
}: {
  localityId?: string;
  listingId?: string;
  title?: string;
  standalone?: boolean;
}) {
  const q = useQuery({
    queryKey: ['services', localityId ?? ''],
    queryFn: () => api<MoveInVendor[]>(`/public/services${localityId ? `?localityId=${localityId}` : ''}`, { auth: false }),
  });
  const [pick, setPick] = useState<MoveInVendor | null>(null);
  if (!q.data?.length) {
    if (!standalone) return null;
    if (q.isError) return <ApiErrorState error={q.error} onRetry={() => q.refetch()} />;
    if (q.isPending) return <LoadingArtwork className="h-40" />;
    return <Empty icon={<Truck className="size-6" />} title="No partners available" />;
  }
  return (
    <section>
      {!standalone && (
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
          <Truck className="size-5 text-brand-600" /> {title}
        </h2>
      )}
      <p className="mt-1 text-sm text-muted">Shifting, furniture, internet — BrokerIQ के भरोसेमंद partners से callback लें।</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {q.data.map((p) => (
          <button key={p.id} onClick={() => setPick(p)} className="card flex items-center gap-3 p-4 text-left transition hover:border-brand-300">
            {p.logoUrl ? <img src={img(p.logoUrl, 96)} alt="" className="size-11 rounded-xl object-cover" /> : <Avatar name={p.name} size={44} />}
            <div className="min-w-0">
              <p className="truncate font-semibold" data-no-i18n>
                {p.name}
              </p>
              <p className="text-xs text-muted">
                {SERVICE_LABELS[p.category] ?? p.category}
                {p.offer ? (
                  <>
                    {' '}
                    ·{' '}
                    <span className="font-semibold text-emerald-600" data-no-i18n>
                      {p.offer}
                    </span>
                  </>
                ) : null}
              </p>
            </div>
          </button>
        ))}
      </div>
      {pick && <RequestDialog key={pick.id} partner={pick} listingId={listingId} onClose={() => setPick(null)} />}
    </section>
  );
}

function RequestDialog({ partner, listingId, onClose }: { partner: MoveInVendor; listingId?: string; onClose: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const cache = useQueryClient();
  const attempt = useRef<{ key: string; value: string } | null>(null);
  const [f, setF] = useState({ name: user?.name ?? '', phone: user?.phone ?? '', preferredDate: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!user) return router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    setBusy(true);
    try {
      const body = {
        partnerId: partner.id,
        listingId,
        name: f.name.trim(),
        phone: f.phone,
        preferredDate: f.preferredDate || undefined,
        notes: f.notes || undefined,
      };
      const value = JSON.stringify(body);
      if (attempt.current?.value !== value) attempt.current = { value, key: crypto.randomUUID() };
      await api('/services/requests', { method: 'POST', body: { ...body, clientKey: attempt.current.key } });
      void cache.invalidateQueries({ queryKey: ['move-in-requests'] });
      toast.success('Request sent');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={!!partner}
      onOpenChange={(v) => !v && onClose()}
      title={partner?.name}
      description={partner?.description}
      footer={
        <Button onClick={send} loading={busy} disabled={!f.name || !f.phone}>
          Callback माँगें
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="नाम">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Mobile">
          <Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="कब चाहिए">
          <Input type="date" value={f.preferredDate} onChange={(e) => setF({ ...f, preferredDate: e.target.value })} />
        </Field>
        <div />
        <Field label="Details">
          <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="जैसे: 2 BHK का सामान, lift है" />
        </Field>
      </div>
    </Dialog>
  );
}

export function ServiceTimeline({ events }: { events: ServiceRequestDetails['timeline'] }) {
  if (!events.length) return <p className="text-sm text-muted">No updates yet.</p>;
  return (
    <ol className="space-y-3">
      {events.map((event) => (
        <li key={event.id} className="rounded-xl border border-line p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-semibold capitalize">
              {event.action === 'message' ? (event.author === 'STAFF' ? 'Support reply' : 'Support message') : event.action}
            </span>
            <time className="text-xs text-muted">{formatDateTime(event.createdAt)}</time>
          </div>
          {event.note && (
            <p className="mt-1 break-words whitespace-pre-wrap" data-no-i18n>
              {event.note}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
