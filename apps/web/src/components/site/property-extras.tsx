'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Building2, Car, Flag, Orbit, PlayCircle, Star, TrainFront } from 'lucide-react';
import {
  OFFICE_HUBS,
  estimateCommute,
  commuteOrigin,
  formatINR,
  moveInCost,
  LOCALITY_REVIEW_DIMENSIONS as DIMS,
  LOCALITY_REVIEW_REPORT_REASONS,
  localityReviewForm,
  type LocalityReviewRecord,
  type PublicLocalityReviews,
} from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext, AccountScopeChangedError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Dialog } from '../ui/dialog';
import { Button } from '../ui/button';
import { Field, Input, Select, Textarea } from '../ui/field';
import { useFlag } from '@/lib/config';

// ------------------------------------------------------------------ video tour
function youtubeId(url: string) {
  return url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/)?.[1] ?? null;
}
const isVideoFile = (url: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) || url.includes('/media/f/listing/');

export function VideoTour({ url }: { url: string }) {
  const yt = youtubeId(url);
  if (yt)
    return (
      <div className="card mt-4 aspect-video overflow-hidden">
        <iframe
          className="h-full w-full"
          src={`https://www.youtube-nocookie.com/embed/${yt}`}
          title="Video tour"
          allow="accelerometer; encrypted-media; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
      </div>
    );
  if (isVideoFile(url)) return <video className="card mt-4 aspect-video w-full bg-black" src={url} controls preload="metadata" playsInline />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="card mt-4 flex items-center gap-3 p-4 font-semibold text-brand-600">
      <PlayCircle className="size-8" /> Video देखें
    </a>
  );
}

// ------------------------------------------------------------------ 360° viewer (Pannellum, loaded on demand)
const PANNELLUM = 'https://cdn.jsdelivr.net/npm/pannellum@2.5.6/build';
function loadPannellum(): Promise<any> {
  const w = window as any;
  if (w.pannellum) return Promise.resolve(w.pannellum);
  return new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `${PANNELLUM}/pannellum.css`;
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = `${PANNELLUM}/pannellum.js`;
    js.onload = () => resolve(w.pannellum);
    js.onerror = reject;
    document.body.appendChild(js);
  });
}

export function PanoramaButton({ urls }: { urls: string[] }) {
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let viewer: any;
    const t = setTimeout(() => {
      loadPannellum()
        .then((p) => {
          if (box.current) viewer = p.viewer(box.current, { type: 'equirectangular', panorama: urls[idx], autoLoad: true, showZoomCtrl: true, compass: false });
        })
        .catch(() => toast.error('360° viewer load नहीं हुआ'));
    }, 50);
    return () => {
      clearTimeout(t);
      viewer?.destroy?.();
    };
  }, [open, idx, urls]);
  if (!urls.length) return null;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Orbit className="size-4" /> 360° view{urls.length > 1 ? ` (${urls.length})` : ''}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} size="xl" title="360° view" description="घुमाकर देखें — drag करें या phone घुमाएँ">
        <div ref={box} className="aspect-video w-full overflow-hidden rounded-xl bg-slate-900" />
        {urls.length > 1 && (
          <div className="mt-3 flex gap-2">
            {urls.map((_, i) => (
              <button
                key={i}
                onClick={() => setIdx(i)}
                className={cn('rounded-lg border px-3 py-1 text-sm', i === idx ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-line')}
              >
                {i + 1}
              </button>
            ))}
          </div>
        )}
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ first-month cost
export function MoveInCard({ l }: { l: any }) {
  if (l.purpose !== 'RENT') return null;
  const depositMonths = l.securityDeposit && l.price ? l.securityDeposit / l.price : 0;
  const c = moveInCost({
    rent: l.price,
    depositMonths,
    brokerage: (l.brokerageType ?? 'NONE') as any,
    brokerageFixed: l.brokerageAmount ?? 0,
    maintenance: l.maintenance ?? 0,
  });
  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">पहले महीने का कुल खर्च</h2>
        <p className="font-display text-2xl font-semibold">{formatINR(c.total)}</p>
      </div>
      <dl className="mt-3 space-y-1.5 text-sm">
        {c.lines.map((x) => (
          <div key={x.label} className="flex justify-between gap-3">
            <dt className="text-muted">{x.label}</dt>
            <dd className="font-medium">{formatINR(x.amount)}</dd>
          </div>
        ))}
      </dl>
      {c.refundable > 0 && <p className="mt-2 text-xs text-emerald-600">इसमें {formatINR(c.refundable)} deposit है जो घर छोड़ने पर वापस मिलता है।</p>}
    </section>
  );
}

/** Hidden while Super Admin has "commute" switched off. */
export function CommuteCard(props: { l: any }) {
  return useFlag('commute') ? <CommuteCardInner {...props} /> : null;
}

// ------------------------------------------------------------------ commute to an office hub
function CommuteCardInner({ l }: { l: any }) {
  const [hub, setHub] = useState(() => (typeof window !== 'undefined' && localStorage.getItem('biq.officeHub')) || 'cyber-city');
  const from = commuteOrigin(l);
  if (!from)
    return (
      <section className="card p-5">
        <h2 className="font-display text-lg font-semibold">Office commute</h2>
        <p className="mt-2 text-sm text-muted">Commute estimate needs a property pin or locality location.</p>
      </section>
    );
  const h = OFFICE_HUBS.find((x) => x.key === hub) ?? OFFICE_HUBS[0];
  const e = estimateCommute(from.point, h);
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Office से दूरी</h2>
        <Select className="h-9 w-48" value={hub} onChange={(ev) => (setHub(ev.target.value), localStorage.setItem('biq.officeHub', ev.target.value))}>
          {OFFICE_HUBS.map((x) => (
            <option key={x.key} value={x.key}>
              {x.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div className={cn('rounded-xl border p-3', e.mode === 'car' ? 'border-brand-500' : 'border-line')}>
          <p className="flex items-center gap-1.5 text-muted">
            <Car className="size-4" /> Car / cab
          </p>
          <p className="mt-1 font-display text-xl font-semibold">~{e.carMin} मिनट</p>
        </div>
        <div className={cn('rounded-xl border p-3', e.mode === 'metro' ? 'border-brand-500' : 'border-line')}>
          <p className="flex items-center gap-1.5 text-muted">
            <TrainFront className="size-4" /> Metro
          </p>
          <p className="mt-1 font-display text-xl font-semibold">{e.metroMin != null ? `~${e.metroMin} मिनट` : '—'}</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-subtle">
        {from.basis === 'property' ? 'From the property pin' : 'From the locality centre'} · {e.km} km straight-line distance. Peak-hour travel estimates.
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ resident reviews (locality / society)
function Stars({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={!onChange}
          onClick={() => onChange?.(n)}
          aria-label={`Rate ${n} out of 5`}
          aria-pressed={n === value}
          className="inline-flex min-h-10 min-w-8 items-center justify-center"
        >
          <Star className={cn('size-4', n <= value ? 'fill-amber-400 text-amber-400' : 'text-subtle')} />
        </button>
      ))}
    </span>
  );
}

/** Hidden while Super Admin has "locality_reviews" switched off. */
export function ResidentReviews(props: { localitySlug: string; society?: string | null; title?: string }) {
  return useFlag('locality_reviews') ? <ResidentReviewsInner {...props} /> : null;
}

function ResidentReviewsInner({ localitySlug, society, title }: { localitySlug: string; society?: string | null; title?: string }) {
  const q = useQuery({
    queryKey: ['loc-reviews', localitySlug, society ?? ''],
    queryFn: () =>
      api<PublicLocalityReviews>(`/public/localities/${localitySlug}/reviews${society ? `?society=${encodeURIComponent(society)}` : ''}`, { auth: false }),
  });
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const own = useQuery({
    queryKey: ['own-loc-review', user?.id, localitySlug, society],
    queryFn: () => api<LocalityReviewRecord | null>(`/localities/${localitySlug}/reviews/mine${society ? `?society=${encodeURIComponent(society)}` : ''}`),
    enabled: !!user,
  });
  const d = q.data;
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">{title ?? (society ? `${society} — रहने वालों की राय` : 'रहने वालों की राय')}</h2>
        {user && (
          <Button size="sm" variant="secondary" disabled={own.isLoading} onClick={() => setOpen(true)}>
            {own.data ? 'Edit my review' : 'Write a review'}
          </Button>
        )}
      </div>
      {own.data?.status === 'PENDING' && <p className="mt-2 text-sm text-muted">Your review is awaiting moderation.</p>}
      {own.data?.status === 'REJECTED' && <p className="mt-2 text-sm text-muted">Edit your review to submit it again.</p>}
      {q.isError ? (
        <button type="button" className="mt-3 font-semibold text-brand-600" onClick={() => void q.refetch()}>
          Retry loading reviews
        </button>
      ) : !d?.count ? (
        <p className="mt-3 text-sm text-muted">अभी कोई review नहीं। यहाँ रहते हैं? पानी, power backup, सुरक्षा के बारे में बताइए।</p>
      ) : (
        <>
          <div className="card mt-4 grid gap-3 p-4 sm:grid-cols-3">
            {DIMS.map(([k, label]) => (
              <div key={k} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-muted">{label}</span>
                <span className="flex items-center gap-1 font-semibold">
                  <Star className="size-3.5 fill-amber-400 text-amber-400" /> {d.avg[k] ?? '—'}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-3">
            {d.items.slice(0, 6).map((r) => (
              <div key={r.id} className="card p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold">
                  <Building2 className="size-4 text-muted" /> <span data-no-i18n>{r.societyName || 'Locality'}</span> · <span data-no-i18n>{r.author}</span>
                  {r.isResident ? ' · Resident' : ''}
                </p>
                {r.pros && (
                  <p className="mt-1.5">
                    <span className="font-semibold text-emerald-600">👍 </span>
                    <span data-no-i18n>{r.pros}</span>
                  </p>
                )}
                {r.cons && (
                  <p className="mt-1">
                    <span className="font-semibold text-rose-600">👎 </span>
                    <span data-no-i18n>{r.cons}</span>
                  </p>
                )}
                {user && own.data?.id !== r.id && (
                  <Button size="sm" variant="ghost" onClick={() => setReport(r.id)}>
                    <Flag className="size-4" /> Report review
                  </Button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {open && user && (
        <ReviewDialog
          key={user.id}
          onClose={() => setOpen(false)}
          onSaved={() => {
            void own.refetch();
            void q.refetch();
          }}
          localitySlug={localitySlug}
          society={society}
          review={own.data}
        />
      )}
      {report && user && <ReviewReportDialog key={`${user.id}:${report}`} localitySlug={localitySlug} reviewId={report} close={() => setReport(null)} />}
    </section>
  );
}

function ReviewDialog({
  onClose,
  onSaved,
  localitySlug,
  society,
  review,
}: {
  onClose: () => void;
  onSaved: () => void;
  localitySlug: string;
  society?: string | null;
  review?: LocalityReviewRecord | null;
}) {
  const [f, setF] = useState(() => localityReviewForm(society, review));
  const [busy, setBusy] = useState(false);
  const ready = DIMS.every(([k]) => f[k] > 0);
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const owner = captureAccountContext();
    try {
      await api(`/localities/${localitySlug}/reviews`, { method: 'POST', body: f, ownerContext: owner });
      assertAccountContext(owner);
      toast.success('Review submitted for moderation.');
      onSaved();
      onClose();
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && !busy && onClose()}
      title={review ? 'Edit review' : 'Write a review'}
      description="सच्ची राय दूसरे tenants की मदद करती है"
      footer={
        <Button onClick={save} loading={busy} disabled={!ready}>
          भेजें
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="Society / building (optional)">
          <Input value={f.societyName} disabled={!!review} maxLength={80} onChange={(e) => setF({ ...f, societyName: e.target.value })} />
        </Field>
        {DIMS.map(([k, label]) => (
          <div key={k} className="flex items-center justify-between gap-3 text-sm">
            <span>{label}</span>
            <Stars value={f[k]} onChange={(v) => setF({ ...f, [k]: v })} />
          </div>
        ))}
        <Field label="अच्छी बातें">
          <Textarea rows={2} maxLength={800} value={f.pros} onChange={(e) => setF({ ...f, pros: e.target.value })} />
        </Field>
        <Field label="कमियाँ">
          <Textarea rows={2} maxLength={800} value={f.cons} onChange={(e) => setF({ ...f, cons: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-brand-600" checked={f.isResident} onChange={(e) => setF({ ...f, isResident: e.target.checked })} /> मैं यहाँ
          रहता / रहती हूँ या रह चुका / चुकी हूँ
        </label>
      </div>
    </Dialog>
  );
}

function ReviewReportDialog({ localitySlug, reviewId, close }: { localitySlug: string; reviewId: string; close: () => void }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!reason || busy) return;
    setBusy(true);
    const owner = captureAccountContext();
    try {
      await api(`/localities/${localitySlug}/reviews/${reviewId}/report`, {
        method: 'POST',
        body: { reason, details: details.trim() || undefined },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      toast.success('Review reported to moderation.');
      close();
    } catch (error) {
      if (!(error instanceof AccountScopeChangedError)) toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title="Report review"
      onOpenChange={(open) => !open && !busy && close()}
      footer={
        <Button loading={busy} disabled={!reason} onClick={() => void submit()}>
          Send report
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="Reason">
          <Select value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="">Select a reason</option>
            {LOCALITY_REVIEW_REPORT_REASONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Details (optional)">
          <Textarea rows={3} value={details} maxLength={500} onChange={(event) => setDetails(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
