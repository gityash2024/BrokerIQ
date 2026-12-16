import { formatUiDate } from '@brokeriq/shared';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { WebView } from 'react-native-webview';
import { useQuery } from '@tanstack/react-query';
import { Car, ShieldAlert, Star, TrainFront } from 'lucide-react-native';
import {
  OFFICE_HUBS,
  estimateCommute,
  commuteOrigin,
  formatINR,
  LOCALITY_REVIEW_DIMENSIONS,
  LOCALITY_REVIEW_REPORT_REASONS,
  localityReviewForm,
  type LocalityReviewRecord,
  type PublicLocalityReviews,
} from '@brokeriq/shared';
import { api, post, captureAccountContext, assertAccountContext, AccountScopeChangedError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { Button, Card, Chip, ErrorView, Input, Loader, Row, SectionTitle, Segmented, Sheet, Txt } from '@/ui';
import { useFlag } from '@/lib/config';

/** Anti-scam reminder next to contact options. */
export function SafetyNote() {
  const { c } = useTheme();
  return (
    <Card style={{ padding: 12, marginTop: 16, borderColor: c.warning, backgroundColor: `${c.warning}14` }}>
      <Row gap={8} style={{ alignItems: 'flex-start' }}>
        <ShieldAlert size={18} color={c.warning} />
        <Txt v="small" style={{ flex: 1 }}>
          Property देखे बिना token / advance न दें। Payment हमेशा visit और agreement के बाद करें — शक हो तो listing report करें।
        </Txt>
      </Row>
    </Card>
  );
}

const dayLabel = (d: string) => formatUiDate(new Date(`${d}T00:00:00+05:30`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const timeLabel = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Pick one of the broker's free visit slots and book it. */
export function SlotSheet({ listingId, open, onClose }: { listingId: string; open: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['slots', listingId], queryFn: () => api<any>(`/listings/${listingId}/slots?days=7`, { auth: false }), enabled: open });
  const [day, setDay] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [mode, setMode] = useState<'IN_PERSON' | 'VIDEO'>('IN_PERSON');
  const videoOn = useFlag('video_visits');
  const [busy, setBusy] = useState(false);
  const days: { date: string; slots: { at: string; available: number }[] }[] = q.data?.days ?? [];
  const active = day ?? days.find((d) => d.slots.some((s) => s.available > 0))?.date ?? null;
  const selectedSlot = days.flatMap((d) => d.slots).find((slot) => slot.at === at && slot.available > 0);
  const book = async () => {
    if (!selectedSlot || busy) return;
    setBusy(true);
    try {
      const r = await post<any>(`/listings/${listingId}/book-visit`, { at: selectedSlot.at, mode });
      toast.success(mode === 'VIDEO' ? `Video visit book हो गई: ${r.when} — link "Visits" में` : `Visit book हो गई: ${r.when}`);
      setAt(null);
      void q.refetch();
      onClose();
    } catch (e) {
      showError(e);
      const fresh = await q.refetch();
      if (fresh.data && !fresh.data.days.some((d: (typeof days)[number]) => d.slots.some((s) => s.at === selectedSlot.at && s.available > 0))) {
        setAt(null);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Site visit book करें">
      {q.isLoading ? (
        <Loader />
      ) : q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : !days.length ? (
        <Txt v="small" color="muted">
          अगले 7 दिन में कोई slot खाली नहीं — enquiry भेजें।
        </Txt>
      ) : (
        <View style={{ gap: 12 }}>
          {videoOn && (
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'IN_PERSON', label: 'Property पर' },
                { value: 'VIDEO', label: '🎥 Video call' },
              ]}
            />
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {days.map((d) => (
              <Chip key={d.date} label={dayLabel(d.date)} active={active === d.date} onPress={() => (setDay(d.date), setAt(null))} />
            ))}
          </ScrollView>
          <Row wrap>
            {days
              .find((d) => d.date === active)
              ?.slots.map((s) => (
                <Chip
                  key={s.at}
                  label={s.available > 0 ? timeLabel(s.at) : `${timeLabel(s.at)} ✕`}
                  active={at === s.at}
                  onPress={s.available > 0 ? () => setAt(s.at) : undefined}
                />
              ))}
          </Row>
          <Button title="Visit book करें" size="lg" loading={busy} disabled={!selectedSlot || q.isFetching} onPress={book} />
        </View>
      )}
    </Sheet>
  );
}

/** Record a token paid to the broker outside BrokerIQ; the broker confirms it. */
export function TokenSheet({ listingId, open, onClose }: { listingId: string; open: boolean; onClose: () => void }) {
  const info = useQuery({ queryKey: ['token-info', listingId], queryFn: () => api<any>(`/listings/${listingId}/token-info`), enabled: open });
  const [f, setF] = useState({ amount: '', mode: 'UPI', ref: '' });
  const [busy, setBusy] = useState(false);
  const d = info.data;
  const save = async () => {
    setBusy(true);
    try {
      await post(`/listings/${listingId}/token`, { amount: Number(f.amount), mode: f.mode, ref: f.ref || undefined });
      toast.success('Record हो गया — broker confirm करेंगे');
      onClose();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  const upi =
    d?.org?.upiId && Number(f.amount) > 0
      ? `upi://pay?pa=${encodeURIComponent(d.org.upiId)}&pn=${encodeURIComponent(d.org.upiName || d.org.name)}&am=${Number(f.amount)}&cu=INR&tn=Token`
      : null;
  return (
    <Sheet open={open} onClose={onClose} title="Token / advance का record">
      <View style={{ gap: 10 }}>
        <Txt v="small" color="muted">
          Payment सीधे broker को होता है। यहाँ सिर्फ़ record रखें ताकि broker confirm करे।
        </Txt>
        {!!d?.org?.upiId && <Txt v="small">{`Broker का UPI: ${d.org.upiId}`}</Txt>}
        <Input label="Amount (₹)" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v.replace(/\D/g, '') })} keyboardType="number-pad" />
        <Row wrap>
          {['UPI', 'CASH', 'BANK'].map((m) => (
            <Chip key={m} label={m} active={f.mode === m} onPress={() => setF({ ...f, mode: m })} />
          ))}
        </Row>
        <Input label="Reference (UTR)" value={f.ref} onChangeText={(v) => setF({ ...f, ref: v })} />
        {upi && <Button title={`UPI app से ${formatINR(Number(f.amount))} भेजें`} variant="secondary" onPress={() => Linking.openURL(upi)} />}
        <Button title="Record करें" loading={busy} disabled={!Number(f.amount)} onPress={save} />
      </View>
    </Sheet>
  );
}

/** Hidden while Super Admin has "commute" switched off. */
export function CommuteCard(props: { l: any }) {
  return useFlag('commute') ? <CommuteCardInner {...props} /> : null;
}

/** Estimated commute to a chosen office hub (car / metro). */
function CommuteCardInner({ l }: { l: any }) {
  const { c } = useTheme();
  const [hub, setHub] = useState('cyber-city');
  const from = commuteOrigin(l);
  if (!from)
    return (
      <Card style={{ padding: 12 }}>
        <Txt color="muted">Commute estimate needs a property pin or locality location.</Txt>
      </Card>
    );
  const h = OFFICE_HUBS.find((x) => x.key === hub) ?? OFFICE_HUBS[0];
  const e = estimateCommute(from.point, h);
  return (
    <>
      <SectionTitle title="Office से दूरी" subtitle="अनुमानित, peak hours" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {OFFICE_HUBS.map((x) => (
          <Chip key={x.key} label={x.name} active={hub === x.key} onPress={() => setHub(x.key)} />
        ))}
      </ScrollView>
      <Row gap={10} style={{ marginTop: 10 }}>
        <Card style={{ flex: 1, padding: 12, borderColor: e.mode === 'car' ? c.brand : c.line }}>
          <Row gap={6}>
            <Car size={16} color={c.muted} />
            <Txt v="caption" color="muted">
              Car / cab
            </Txt>
          </Row>
          <Txt v="h3">{`~${e.carMin} मिनट`}</Txt>
        </Card>
        <Card style={{ flex: 1, padding: 12, borderColor: e.mode === 'metro' ? c.brand : c.line }}>
          <Row gap={6}>
            <TrainFront size={16} color={c.muted} />
            <Txt v="caption" color="muted">
              Metro
            </Txt>
          </Row>
          <Txt v="h3">{e.metroMin != null ? `~${e.metroMin} मिनट` : '—'}</Txt>
        </Card>
      </Row>
      <Txt v="caption" color="muted">
        {from.basis === 'property' ? 'From the property pin.' : 'From the locality centre.'} Peak-hour distance and station-access estimates.
      </Txt>
    </>
  );
}

/** Hidden while Super Admin has "locality_reviews" switched off. */
export function ReviewsSummary(props: { localitySlug: string; society?: string | null }) {
  return useFlag('locality_reviews') ? <ReviewsSummaryInner {...props} /> : null;
}

/** Approved resident ratings for the society (or locality). */
function ReviewsSummaryInner({ localitySlug, society }: { localitySlug: string; society?: string | null }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const querySuffix = society ? `?society=${encodeURIComponent(society)}` : '';
  const reviews = useQuery({
    queryKey: ['loc-reviews', localitySlug, society ?? ''],
    queryFn: () => api<PublicLocalityReviews>(`/public/localities/${localitySlug}/reviews${querySuffix}`, { auth: false }),
  });
  const own = useQuery({
    queryKey: ['own-loc-review', user?.id, localitySlug, society],
    queryFn: () => api<LocalityReviewRecord | null>(`/localities/${localitySlug}/reviews/mine${querySuffix}`),
    enabled: !!user,
  });
  const data = reviews.data;
  if (!user && !data?.count && !reviews.isError) return null;
  return (
    <>
      <SectionTitle title="Resident reviews" subtitle={data?.count ? `${data.count} reviews` : undefined} />
      {user && (
        <Row wrap>
          <Button
            title={own.data ? 'Edit my review' : 'Write a review'}
            variant="secondary"
            size="sm"
            disabled={own.isLoading}
            onPress={() => setEditing(true)}
          />
          {own.data?.status === 'PENDING' && <Txt v="caption">Awaiting moderation</Txt>}
          {own.data?.status === 'REJECTED' && <Txt v="caption">Edit and submit again</Txt>}
        </Row>
      )}
      {reviews.isLoading ? (
        <Loader />
      ) : reviews.isError ? (
        <ErrorView error={reviews.error} onRetry={() => reviews.refetch()} />
      ) : !data?.count ? (
        <Txt color="muted">No approved reviews yet.</Txt>
      ) : (
        <>
          <Row wrap>
            {LOCALITY_REVIEW_DIMENSIONS.map(([key, label]) => (
              <Card key={key} style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
                <Row gap={4}>
                  <Txt v="caption" color="muted">
                    {label}
                  </Txt>
                  <Star size={11} color="#F59E0B" fill="#F59E0B" />
                  <Txt v="caption">{String(data.avg[key] ?? '—')}</Txt>
                </Row>
              </Card>
            ))}
          </Row>
          {data.items.slice(0, 2).map((r) => (
            <Card key={r.id} style={{ padding: 12, marginTop: 8, gap: 3 }}>
              <Txt v="bodyStrong">{r.author}</Txt>
              {!!r.pros && <Txt v="small">{`👍 ${r.pros}`}</Txt>}
              {!!r.cons && <Txt v="small">{`👎 ${r.cons}`}</Txt>}
              {user && r.id !== own.data?.id && (
                <Button title="Report review" variant="ghost" size="sm" style={{ alignSelf: 'flex-start' }} onPress={() => setReport(r.id)} />
              )}
            </Card>
          ))}
        </>
      )}
      {editing && user && (
        <LocalityReviewSheet
          key={user.id}
          localitySlug={localitySlug}
          society={society}
          review={own.data}
          close={() => setEditing(false)}
          saved={() => {
            void own.refetch();
            void reviews.refetch();
          }}
        />
      )}
      {report && user && <LocalityReportSheet key={`${user.id}:${report}`} localitySlug={localitySlug} reviewId={report} close={() => setReport(null)} />}
    </>
  );
}

function LocalityReviewSheet({
  localitySlug,
  society,
  review,
  close,
  saved,
}: {
  localitySlug: string;
  society?: string | null;
  review?: LocalityReviewRecord | null;
  close: () => void;
  saved: () => void;
}) {
  const [form, setForm] = useState(() => localityReviewForm(society, review));
  const [busy, setBusy] = useState(false);
  const ready = LOCALITY_REVIEW_DIMENSIONS.every(([key]) => form[key] > 0);
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    const owner = captureAccountContext();
    try {
      await api(`/localities/${localitySlug}/reviews`, { method: 'POST', body: form, ownerContext: owner });
      assertAccountContext(owner);
      toast.success('Review submitted for moderation.');
      saved();
      close();
    } catch (error) {
      if (!(error instanceof AccountScopeChangedError)) showError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open title={review ? 'Edit review' : 'Write a review'} onClose={() => !busy && close()}>
      <View style={{ gap: 12 }}>
        {review ? (
          <Txt>{form.societyName || 'Locality'}</Txt>
        ) : (
          <Input
            label="Society or building (optional)"
            maxLength={80}
            value={form.societyName}
            onChangeText={(societyName) => setForm((current) => ({ ...current, societyName }))}
          />
        )}
        {LOCALITY_REVIEW_DIMENSIONS.map(([key, label]) => (
          <View key={key} style={{ gap: 6 }}>
            <Txt v="bodyStrong">{label}</Txt>
            <Row wrap gap={6}>
              {[1, 2, 3, 4, 5].map((score) => (
                <Chip key={score} label={String(score)} active={form[key] === score} onPress={() => setForm((current) => ({ ...current, [key]: score }))} />
              ))}
            </Row>
          </View>
        ))}
        <Input label="What works well" multiline maxLength={800} value={form.pros} onChangeText={(pros) => setForm((current) => ({ ...current, pros }))} />
        <Input label="What could improve" multiline maxLength={800} value={form.cons} onChangeText={(cons) => setForm((current) => ({ ...current, cons }))} />
        <Chip
          label="I live or have lived here"
          active={form.isResident}
          onPress={() => setForm((current) => ({ ...current, isResident: !current.isResident }))}
        />
        <Button title="Submit for moderation" disabled={!ready} loading={busy} onPress={() => void save()} />
      </View>
    </Sheet>
  );
}

function LocalityReportSheet({ localitySlug, reviewId, close }: { localitySlug: string; reviewId: string; close: () => void }) {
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
      if (!(error instanceof AccountScopeChangedError)) showError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open title="Report review" onClose={() => !busy && close()}>
      <View style={{ gap: 12 }}>
        <Row wrap gap={8}>
          {LOCALITY_REVIEW_REPORT_REASONS.map((option) => (
            <Chip key={option.value} label={option.label} active={reason === option.value} onPress={() => setReason(option.value)} />
          ))}
        </Row>
        <Input label="Details (optional)" value={details} onChangeText={setDetails} maxLength={500} multiline />
        <Button title="Send report" onPress={() => void submit()} loading={busy} disabled={!reason} />
      </View>
    </Sheet>
  );
}

/** 360° photo viewer (Pannellum inside a WebView). */
export function PanoramaSheet({ url, open, onClose }: { url: string | null; open: boolean; onClose: () => void }) {
  if (!url) return null;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pannellum@2.5.6/build/pannellum.css"><script src="https://cdn.jsdelivr.net/npm/pannellum@2.5.6/build/pannellum.js"></script><style>html,body,#p{margin:0;height:100%;background:#0f172a}</style></head><body><div id="p"></div><script>pannellum.viewer('p',{type:'equirectangular',panorama:${JSON.stringify(url)},autoLoad:true,orientationOnByDefault:true});</script></body></html>`;
  return (
    <Sheet open={open} onClose={onClose} title="360° view" full>
      <View style={{ height: 420, borderRadius: 16, overflow: 'hidden' }}>
        <WebView source={{ html }} originWhitelist={['*']} javaScriptEnabled />
      </View>
    </Sheet>
  );
}
