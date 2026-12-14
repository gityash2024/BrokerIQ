'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Clock3, ShieldCheck, Wallet, Camera, AlertTriangle } from 'lucide-react';
import {
  formatUiDateTime,
  type CoBrokeVisitView,
  type CoBrokeOfferView,
  type CoBrokeLedger,
  type CoBrokeEvidence,
  type CoBrokeDocumentView,
  type CoBrokeAcceptedRequest,
} from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext, errorMessage, apiBlob } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { LeadPicker } from './lead-picker';
async function downloadPrivate(path: string, name: string) {
  const blob = await apiBlob(path),
    url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
const visitTime = (value: string) =>
  formatUiDateTime(new Date(value), { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const money = (p: number) => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export function CoBrokeVisits({ networkId, canManageNetwork }: { networkId: string; canManageNetwork: boolean }) {
  const createKey = useRef(crypto.randomUUID());
  const owner = useRef(captureAccountContext()).current;
  const [selected, setSelected] = useState(''),
    [create, setCreate] = useState(false),
    [requestId, setRequestId] = useState(''),
    [lead, setLead] = useState<{ id: string; name?: string | null; phone: string } | null>(null),
    [scheduled, setScheduled] = useState(''),
    [amount, setAmount] = useState(''),
    [payer, setPayer] = useState('REQUESTER'),
    [terms, setTerms] = useState(''),
    [priority, setPriority] = useState('NORMAL'),
    [mode, setMode] = useState('ASSISTED'),
    [consent, setConsent] = useState(false);
  const visits = useQuery({
    queryKey: ['cobroke-visits', owner.scope, owner.revision, networkId],
    queryFn: () => api<CoBrokeVisitView[]>('/cobroking/visits?networkId=' + networkId, { ownerContext: owner }),
    refetchInterval: 15000,
  });
  const offers = useQuery({
    queryKey: ['cobroke-offers', owner.scope, networkId],
    queryFn: () => api<CoBrokeOfferView[]>('/cobroking/dispatch/' + networkId + '/offers', { ownerContext: owner }),
    refetchInterval: 10000,
  });
  const duty = useQuery({
    queryKey: ['cobroke-duty', owner.scope, networkId],
    queryFn: () =>
      api<{ optedIn: boolean; onDuty: boolean; maxActive: number; maxDaily: number; breakUntil: string | null } | null>(
        '/cobroking/dispatch/' + networkId + '/duty',
        { ownerContext: owner },
      ),
  });
  const requests = useQuery({
    queryKey: ['cobroke-visit-requests', owner.scope, networkId],
    queryFn: () => api<CoBrokeAcceptedRequest[]>('/cobroking/requests?box=outgoing', { ownerContext: owner }),
    enabled: create,
  });
  const mutation = useApiMutation(
    async (p: { path: string; body: unknown }) => {
      assertAccountContext(owner);
      return api(p.path, { method: 'POST', body: p.body, ownerContext: owner });
    },
    {
      success: 'Updated',
      invalidate: [['cobroke-visits'], ['cobroke-offers'], ['cobroke-duty']],
      onSuccess: () => {
        assertAccountContext(owner);
        setCreate(false);
        createKey.current = crypto.randomUUID();
      },
    },
  );
  if (selected) return <VisitDetail key={selected} id={selected} onBack={() => setSelected('')} />;
  const req = requests.data?.find((x) => x.id === requestId);
  return (
    <div className="space-y-4">
      <div className="card space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-semibold">
              <CalendarDays className="size-5 text-brand-600" /> Partner visits
            </h3>
            <p className="mt-1 text-sm text-muted">Two firms approve the terms. Eligible partners receive a timed offer.</p>
          </div>
          <Button size="sm" onClick={() => setCreate(!create)}>
            Plan visit
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={duty.data?.onDuty ? 'success' : 'neutral'}>{duty.data?.onDuty ? 'On duty' : 'Off duty'}</Badge>
          <Button
            size="sm"
            variant="secondary"
            loading={mutation.isPending}
            onClick={() =>
              mutation.mutate({
                path: '/cobroking/dispatch/' + networkId + '/duty',
                body: {
                  optedIn: !duty.data?.onDuty,
                  onDuty: !duty.data?.onDuty,
                  breakUntil: null,
                  maxActive: duty.data?.maxActive ?? 1,
                  maxDaily: duty.data?.maxDaily ?? 6,
                  locationConsent: false,
                  latitude: null,
                  longitude: null,
                },
              })
            }
          >
            {duty.data?.onDuty ? 'Go off duty' : 'Opt in & go on duty'}
          </Button>
          <span className="text-xs text-muted">No location shared unless you enable it in duty settings.</span>
        </div>
        <DutyPolicy networkId={networkId} canManage={canManageNetwork} />
      </div>
      {create && (
        <form
          className="card space-y-4 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!req || !lead) return;
            mutation.mutate({
              path: '/cobroking/visits',
              body: {
                clientMutationId: createKey.current,
                requestId: req.id,
                leadId: lead.id,
                scheduledAt: new Date(scheduled).toISOString(),
                durationMinutes: 60,
                priority,
                dispatchMode: mode,
                payoutPaise: Math.round(Number(amount) * 100),
                payerOrgId: payer === 'REQUESTER' ? req.requesterOrgId : req.ownerOrgId,
                terms,
                clientContactApproved: consent,
              },
            });
          }}
        >
          <h3 className="font-semibold">Prepare visit terms</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              Accepted property request
              <Select aria-label="Accepted property request" value={requestId} onChange={(e) => setRequestId(e.target.value)} required>
                <option value="">Choose approved property</option>
                {requests.data
                  ?.filter((r) => r.networkId === networkId && r.status === 'ACCEPTED' && r.available)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.listing.title}
                    </option>
                  ))}
              </Select>
            </label>
            <div className="space-y-1 text-sm">
              Client lead
              <LeadPicker value={lead} onChange={setLead} />
            </div>
            <label className="space-y-1 text-sm">
              Visit time
              <Input type="datetime-local" value={scheduled} onChange={(e) => setScheduled(e.target.value)} required />
            </label>
            <label className="space-y-1 text-sm">
              Proposed payout (₹)
              <Input type="number" min="0" max="20000000" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </label>
            <label className="space-y-1 text-sm">
              Paying firm
              <Select value={payer} onChange={(e) => setPayer(e.target.value)}>
                <option value="REQUESTER">Client firm</option>
                <option value="PROPERTY">Property firm</option>
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              Priority
              <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="NORMAL">Normal · 2 hours before</option>
                <option value="URGENT">Urgent · 45 minutes before</option>
                <option value="EMERGENCY">Emergency · immediately</option>
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              Dispatch mode
              <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="ASSISTED">Assisted · first valid accept</option>
                <option value="FULL_AUTO">Full Auto · ranked partners</option>
              </Select>
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            Terms
            <Textarea value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={1000} />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
            Allow the accepted partner to contact this client for the visit.
          </label>
          <p className="text-xs text-muted">
            Both firms must approve the same amount, paying firm and terms before dispatch. No money is transferred by BrokerIQ.
          </p>
          <Button type="submit" disabled={!req || !lead || !scheduled || amount === ''} loading={mutation.isPending}>
            Save visit draft
          </Button>
        </form>
      )}
      {!!offers.data?.length && (
        <section className="space-y-3">
          <h3 className="font-semibold">Your offers</h3>
          {offers.data.map((o) => (
            <article className="card space-y-3 p-4" key={o.id}>
              <div className="flex flex-wrap justify-between gap-2">
                <Badge tone={o.state === 'ACCEPTED' ? 'success' : 'brand'}>{o.state === 'ACCEPTED' ? 'Accepted' : 'Response needed'}</Badge>
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Clock3 className="size-4" />
                  {o.state === 'OFFERED' ? 'Expires ' + visitTime(o.expiresAt) : visitTime(o.scheduledAt)}
                </span>
              </div>
              <p className="font-semibold">
                {visitTime(o.scheduledAt)} · {o.durationMinutes} min
              </p>
              <p className="text-sm">
                {money(o.payoutPaise)} agreed payout · {o.commissionSharePct}% commission share
              </p>
              <p className="text-sm text-muted whitespace-pre-wrap break-words">{o.terms}</p>
              <div className="flex flex-wrap gap-2">
                {o.state === 'OFFERED' ? (
                  <>
                    <Button
                      size="sm"
                      loading={mutation.isPending}
                      onClick={() => {
                        if (confirm('Accept these visit terms and time?'))
                          mutation.mutate({ path: '/cobroking/dispatch/offers/' + o.id + '/respond', body: { action: 'accept' } });
                      }}
                    >
                      Accept visit
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => mutation.mutate({ path: '/cobroking/dispatch/offers/' + o.id + '/respond', body: { action: 'decline' } })}
                    >
                      Decline
                    </Button>
                  </>
                ) : (
                  <Button size="sm" onClick={() => setSelected(o.visitId)}>
                    Open visit
                  </Button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
      {visits.isError ? (
        <p role="alert">{errorMessage(visits.error)}</p>
      ) : !visits.data?.length ? (
        <Empty title="No partner visits yet" text="Start with an accepted property request, then review the terms with both firms." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {visits.data.map((v) => (
            <button type="button" key={v.id} onClick={() => setSelected(v.id)} className="card space-y-3 p-4 text-left hover:border-brand-300">
              <div className="flex flex-wrap justify-between gap-2">
                <Badge tone={v.state === 'PAID' ? 'success' : v.state === 'DISPUTED' ? 'danger' : 'neutral'}>{v.state.replaceAll('_', ' ')}</Badge>
                <span className="text-xs text-muted">{v.priority}</span>
              </div>
              <p className="font-semibold">{visitTime(v.scheduledAt)}</p>
              <div className="flex flex-wrap gap-3 text-sm">
                <span>{money(v.payoutPaise)}</span>
                <span className="text-muted">{v.dispatchMode === 'FULL_AUTO' ? 'Full Auto' : 'Assisted'}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span>{v.requesterApproved ? '✓' : '○'} Client firm</span>
                <span>{v.propertyApproved ? '✓' : '○'} Property firm</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function DutyPolicy({ networkId, canManage }: { networkId: string; canManage: boolean }) {
  const owner = useRef(captureAccountContext()).current,
    [maxActive, setMaxActive] = useState('1'),
    [maxDaily, setMaxDaily] = useState('6'),
    [breakUntil, setBreak] = useState(''),
    [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null),
    [message, setMessage] = useState('');
  const policy = useQuery({
      queryKey: ['cobroke-policy', owner.scope, networkId],
      queryFn: () =>
        api<{ rankBy: string[]; maxActive: number; maxDaily: number; maxDistanceKm: number | null; tieBreak: string; priorityOrder: string[] }>(
          '/cobroking/dispatch/' + networkId + '/policy',
          { ownerContext: owner },
        ),
    }),
    [rank, setRank] = useState('workload,distance,response'),
    [tieBreak, setTieBreak] = useState('OLDEST_ASSIGNMENT_THEN_ID'),
    [priorityOrder, setPriorityOrder] = useState('EMERGENCY,URGENT,NORMAL'),
    [distance, setDistance] = useState(''),
    [networkActive, setNetworkActive] = useState('1'),
    [networkDaily, setNetworkDaily] = useState('6');
  const duty = useQuery({
    queryKey: ['cobroke-duty', owner.scope, networkId],
    queryFn: () =>
      api<{ maxActive: number; maxDaily: number; breakUntil: string | null } | null>('/cobroking/dispatch/' + networkId + '/duty', { ownerContext: owner }),
  });
  const initialized = useRef({ policy: false, duty: false });
  useEffect(() => {
    if (policy.data && !initialized.current.policy) {
      initialized.current.policy = true;
      setRank(policy.data.rankBy.join(','));
      setTieBreak(policy.data.tieBreak);
      setPriorityOrder(policy.data.priorityOrder.join(','));
      setNetworkActive(String(policy.data.maxActive));
      setNetworkDaily(String(policy.data.maxDaily));
      setDistance(policy.data.maxDistanceKm === null ? '' : String(policy.data.maxDistanceKm));
    }
    if (duty.data && !initialized.current.duty) {
      initialized.current.duty = true;
      setMaxActive(String(duty.data.maxActive));
      setMaxDaily(String(duty.data.maxDaily));
      if (duty.data.breakUntil) {
        const d = new Date(duty.data.breakUntil);
        setBreak(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
      }
    }
  }, [policy.data, duty.data]);
  const mutate = useApiMutation(async (p: { path: string; body: unknown }) => api(p.path, { method: 'POST', body: p.body, ownerContext: owner }), {
    success: 'Settings saved',
    invalidate: [['cobroke-duty'], ['cobroke-policy']],
  });
  return (
    <details className="border-t border-line pt-3">
      <summary className="cursor-pointer text-sm font-semibold">Duty, capacity & dispatch settings</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          My active visit cap
          <Input type="number" min={1} max={20} value={maxActive} onChange={(e) => setMaxActive(e.target.value)} />
        </label>
        <label className="text-sm">
          My daily cap
          <Input type="number" min={1} max={100} value={maxDaily} onChange={(e) => setMaxDaily(e.target.value)} />
        </label>
        <label className="text-sm">
          Break until
          <Input type="datetime-local" value={breakUntil} onChange={(e) => setBreak(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              navigator.geolocation.getCurrentPosition(
                (p) => {
                  assertAccountContext(owner);
                  setLocation({ latitude: p.coords.latitude, longitude: p.coords.longitude });
                  setMessage('Location ready; save to share for 30 minutes.');
                },
                () => setMessage('Location unavailable. Continue without location.'),
              )
            }
          >
            Use my location
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setLocation(null)}>
            Remove location
          </Button>
        </div>
        <Button
          size="sm"
          loading={mutate.isPending}
          onClick={() =>
            mutate.mutate({
              path: '/cobroking/dispatch/' + networkId + '/duty',
              body: {
                optedIn: true,
                onDuty: true,
                breakUntil: breakUntil ? new Date(breakUntil).toISOString() : null,
                maxActive: Number(maxActive),
                maxDaily: Number(maxDaily),
                locationConsent: !!location,
                latitude: location?.latitude ?? null,
                longitude: location?.longitude ?? null,
              },
            })
          }
        >
          Save my duty
        </Button>
      </div>
      {message && <p className="mt-2 text-xs text-muted">{message}</p>}
      {canManage && (
        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <p className="text-xs text-muted">Only the network owner Admin can change the ranking policy. Current order: {policy.data?.rankBy.join(' → ')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              Ranking order
              <Select value={rank} onChange={(e) => setRank(e.target.value)}>
                <option value="workload,distance,response">Workload → distance → response</option>
                <option value="distance,workload,response">Distance → workload → response</option>
                <option value="response,workload,distance">Response → workload → distance</option>
              </Select>
            </label>
            <label className="text-sm">
              Network active visit cap
              <Input type="number" min={1} max={20} value={networkActive} onChange={(e) => setNetworkActive(e.target.value)} />
            </label>
            <label className="text-sm">
              Network daily cap
              <Input type="number" min={1} max={100} value={networkDaily} onChange={(e) => setNetworkDaily(e.target.value)} />
            </label>
            <label className="text-sm">
              Tie-break
              <Select value={tieBreak} onChange={(e) => setTieBreak(e.target.value)}>
                <option value="OLDEST_ASSIGNMENT_THEN_ID">Longest idle, then identity</option>
                <option value="FEWEST_TODAY_THEN_ID">Fewest today, then identity</option>
                <option value="STABLE_ID">Stable identity</option>
              </Select>
            </label>
            <label className="text-sm">
              Priority order
              <Select value={priorityOrder} onChange={(e) => setPriorityOrder(e.target.value)}>
                <option value="EMERGENCY,URGENT,NORMAL">Emergency → urgent → normal</option>
                <option value="URGENT,EMERGENCY,NORMAL">Urgent → emergency → normal</option>
                <option value="NORMAL,URGENT,EMERGENCY">Normal → urgent → emergency</option>
              </Select>
            </label>
            <label className="text-sm">
              Network max distance (km, blank = any)
              <Input value={distance} onChange={(e) => setDistance(e.target.value)} type="number" min={0} max={500} />
            </label>
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={mutate.isPending}
            onClick={() =>
              mutate.mutate({
                path: '/cobroking/dispatch/' + networkId + '/policy',
                body: {
                  rankBy: rank.split(','),
                  maxActive: Number(networkActive),
                  maxDaily: Number(networkDaily),
                  maxDistanceKm: distance === '' ? null : Number(distance),
                  tieBreak,
                  priorityOrder: priorityOrder.split(','),
                },
              })
            }
          >
            Save network policy
          </Button>
        </div>
      )}
    </details>
  );
}
function VisitDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { user } = useAuth(),
    owner = useRef(captureAccountContext()).current,
    [section, setSection] = useState('overview'),
    [note, setNote] = useState(''),
    [documentId, setDocumentId] = useState(''),
    [outcome, setOutcome] = useState('FOLLOW_UP'),
    [reference, setReference] = useState(''),
    [exception, setException] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [time, setTime] = useState(''),
    [amount, setAmount] = useState(''),
    [payer, setPayer] = useState(''),
    [newTerms, setTerms] = useState('');
  const detail = useQuery({
      queryKey: ['cobroke-visit-detail', owner.scope, id],
      queryFn: () => api<CoBrokeVisitView>('/cobroking/visits/' + id, { ownerContext: owner }),
      refetchInterval: 15000,
    }),
    v = detail.data,
    admin = user?.role === 'BROKER_ADMIN';
  const proofs = useQuery({
      queryKey: ['cobroke-proof', owner.scope, id],
      queryFn: () => api<CoBrokeEvidence[]>('/cobroking/visits/' + id + '/proof', { ownerContext: owner }),
      enabled: section === 'proof',
    }),
    docs = useQuery({
      queryKey: ['cobroke-docs', owner.scope, id],
      queryFn: () => api<CoBrokeDocumentView[]>('/cobroking/visits/' + id + '/documents', { ownerContext: owner }),
      enabled: admin && ['proof', 'settlement'].includes(section),
    }),
    ledger = useQuery({
      queryKey: ['cobroke-ledger', owner.scope, id],
      queryFn: () => api<CoBrokeLedger>('/cobroking/visits/' + id + '/payout', { ownerContext: owner }),
      enabled: admin && section === 'settlement',
    });
  const mutation = useApiMutation(
    async (p: { suffix: string; body: unknown }) => {
      assertAccountContext(owner);
      return api('/cobroking/visits/' + id + p.suffix, { method: 'POST', body: p.body, ownerContext: owner });
    },
    { success: 'Visit updated', invalidate: [['cobroke-visit-detail'], ['cobroke-visits'], ['cobroke-proof'], ['cobroke-docs'], ['cobroke-ledger']] },
  );
  const post = (suffix: string, body: unknown, question?: string) => {
    if (!question || confirm(question)) mutation.mutate({ suffix, body });
  };
  const upload = async (file: File) => {
    assertAccountContext(owner);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    assertAccountContext(owner);
    mutation.mutate({ suffix: '/documents', body: { label: file.name, kind: 'SUPPORTING', dataUrl } });
  };
  if (!v) return <p role={detail.isError ? 'alert' : 'status'}>{detail.isError ? errorMessage(detail.error) : 'Loading visit…'}</p>;
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={onBack}>
        <ArrowLeft className="size-4" />
        All visits
      </Button>
      <header className="card space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Partner visit</h2>
            <p className="mt-1 text-sm text-muted">
              {visitTime(v.scheduledAt)} · {v.durationMinutes} min
            </p>
          </div>
          <Badge tone={v.state === 'DISPUTED' ? 'danger' : v.state === 'PAID' ? 'success' : 'brand'}>{v.state.replaceAll('_', ' ')}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            [Wallet, 'Agreed payout', money(v.payoutPaise)],
            [ShieldCheck, 'Client firm', v.requesterApproved ? 'Approved' : 'Pending'],
            [ShieldCheck, 'Property firm', v.propertyApproved ? 'Approved' : 'Pending'],
            [Clock3, 'Mode', v.dispatchMode === 'FULL_AUTO' ? 'Full Auto' : 'Assisted'],
          ].map(([_Icon, label, text]) => (
            <div className="rounded-lg bg-surface-2 p-3" key={String(label)}>
              <p className="text-xs text-muted">{String(label)}</p>
              <p className="mt-1 text-sm font-semibold">{String(text)}</p>
            </div>
          ))}
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {['overview', 'proof', 'settlement'].map((t) => (
            <Button key={t} size="sm" variant={section === t ? 'primary' : 'secondary'} onClick={() => setSection(t)}>
              {t === 'overview' ? 'Terms & schedule' : t === 'proof' ? 'Visit proof' : 'Outcome & payout'}
            </Button>
          ))}
        </div>
      </header>
      {section === 'overview' && (
        <div className="card space-y-4 p-4">
          <h3 className="font-semibold">Agreed terms · revision {v.revision}</h3>
          <p className="text-sm whitespace-pre-wrap break-words">{v.terms || 'No additional terms'}</p>
          <p className="text-xs text-muted">
            Paying firm: {v.payerOrgId === v.requesterOrgId ? 'Client firm' : 'Property firm'} · Client contact:{' '}
            {v.clientContactApproved ? 'Approved for accepted partner' : 'Hidden'}
          </p>
          {admin && ['DRAFT', 'READY'].includes(v.state) && (
            <Button
              onClick={() =>
                post(
                  '/approve-terms',
                  { expectedRevision: v.revision },
                  'Approve this amount, paying firm, terms and visit directions for the accepted partner?',
                )
              }
              loading={mutation.isPending}
            >
              Approve my firm’s terms
            </Button>
          )}
          {v.acceptedUserId === user?.id && <Contacts id={id} />}
          {admin && !['CANCELLED', 'CLEARED', 'PAID', 'DISPUTED'].includes(v.state) && (
            <details className="border-t border-line pt-3">
              <summary className="cursor-pointer text-sm font-semibold">Change terms, reschedule or cancel</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Input
                  aria-label="New payout in rupees"
                  placeholder="New payout (₹)"
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                <Select aria-label="New paying firm" value={payer || v.payerOrgId} onChange={(e) => setPayer(e.target.value)}>
                  <option value={v.requesterOrgId}>Client firm</option>
                  <option value={v.propertyOrgId}>Property firm</option>
                </Select>
                <Textarea aria-label="New terms" placeholder="Updated terms" value={newTerms} onChange={(e) => setTerms(e.target.value)} />
                <Button
                  variant="secondary"
                  disabled={amount === '' || !['DRAFT', 'READY', 'OFFERED', 'ESCALATED'].includes(v.state)}
                  loading={mutation.isPending}
                  onClick={() =>
                    post(
                      '/terms',
                      {
                        expectedRevision: v.revision,
                        payoutPaise: Math.round(Number(amount) * 100),
                        payerOrgId: payer || v.payerOrgId,
                        terms: newTerms,
                        clientContactApproved: v.clientContactApproved,
                      },
                      'Reset both approvals and all old offers?',
                    )
                  }
                >
                  Propose revised terms
                </Button>
                <Input aria-label="New visit time" type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
                <Button
                  variant="secondary"
                  disabled={!time || !['DRAFT', 'READY', 'OFFERED', 'ACCEPTED', 'ESCALATED'].includes(v.state)}
                  onClick={() =>
                    post(
                      '/reschedule',
                      { expectedRevision: v.revision, scheduledAt: new Date(time).toISOString(), priority: v.priority },
                      'Reschedule and invalidate all old offers?',
                    )
                  }
                >
                  Reschedule
                </Button>
                <Textarea aria-label="Cancellation reason" placeholder="Cancellation reason" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button
                  variant="danger"
                  disabled={note.trim().length < 10}
                  onClick={() => post('/cancel', { reason: note }, 'Cancel this visit and its offers?')}
                >
                  Cancel visit
                </Button>
              </div>
            </details>
          )}
        </div>
      )}
      {section === 'proof' && (
        <div className="space-y-4">
          {v.acceptedUserId === user?.id && ['ACCEPTED', 'PROOF_PENDING'].includes(v.state) && <CameraProof id={id} onChanged={() => void proofs.refetch()} />}
          <div className="card space-y-3 p-4">
            <h3 className="font-semibold">Visit evidence</h3>
            {proofs.isError && <p role="alert">{errorMessage(proofs.error)}</p>}
            {proofs.data?.map((p) => (
              <div className="space-y-2 rounded-lg border border-line p-3" key={p.id}>
                <div className="flex flex-wrap gap-2">
                  <Badge tone={p.verifiedAt ? 'success' : 'neutral'}>{p.verifiedAt ? 'Verified' : 'Review pending'}</Badge>
                  <Badge>{p.otpVerifiedAt ? 'Client OTP verified' : 'Client OTP pending'}</Badge>
                </div>
                <p className="text-xs text-muted">
                  {p.accuracyMeters !== null ? 'GPS accuracy ' + p.accuracyMeters + 'm' : 'GPS exception'} · {p.livenessReference || p.exceptionReason}
                </p>
                {admin &&
                  p.documentIds.map((d, i) => (
                    <Button
                      key={d}
                      size="sm"
                      variant="secondary"
                      onClick={() => void downloadPrivate('/cobroking/visits/' + id + '/documents/' + d, 'visit-capture-' + (i + 1))}
                    >
                      Review capture {i + 1}
                    </Button>
                  ))}
              </div>
            ))}
            {!proofs.data?.length && <p className="text-sm text-muted">No visit proof submitted yet.</p>}
          </div>
          {admin && user?.organization?.id === v.propertyOrgId && (
            <div className="card space-y-3 p-4">
              <h3 className="font-semibold">Admin proof review</h3>
              <label className="flex gap-2 text-sm">
                <input type="checkbox" checked={exception} onChange={(e) => setException(e.target.checked)} />
                Document a failed-check exception
              </label>
              {exception ? (
                <>
                  <Textarea placeholder="Failed checks, reason and supporting evidence" value={note} onChange={(e) => setNote(e.target.value)} />
                  <DocumentPicker docs={docs.data ?? []} value={documentId} onChange={setDocumentId} />
                </>
              ) : (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />I reviewed the fresh camera
                  captures, requested blink/turn sequence, GPS and verified client OTP. This is a human review, not an automated biometric result.
                </label>
              )}
              <Button
                loading={mutation.isPending}
                disabled={exception ? note.trim().length < 15 || !documentId : !reviewed || !proofs.data?.[0]?.otpVerifiedAt}
                onClick={() =>
                  post(
                    '/proof/review',
                    exception
                      ? { liveCameraAndLivenessReviewed: false, exceptionReason: note, exceptionDocumentId: documentId }
                      : { proofId: proofs.data?.[0]?.id, liveCameraAndLivenessReviewed: reviewed },
                    'Record the property firm’s proof decision?',
                  )
                }
              >
                Approve proof
              </Button>
            </div>
          )}
        </div>
      )}
      {section === 'settlement' && (
        <div className="space-y-4">
          {v.acceptedUserId === user?.id && (
            <div className="card space-y-3 p-4">
              <h3 className="font-semibold">Record visit outcome</h3>
              <Select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                {['FOLLOW_UP', 'INTERESTED', 'NOT_INTERESTED', 'NO_SHOW', 'DEAL_AGREED'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
              <Textarea aria-label="Outcome note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened and the next action" />
              <Button
                disabled={note.trim().length < 10 || v.state !== 'PROVED'}
                loading={mutation.isPending}
                onClick={() => post('/outcome', { kind: outcome, note })}
              >
                Save outcome
              </Button>
            </div>
          )}
          {admin && (
            <>
              <div className="card space-y-4 p-4">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Wallet className="size-5 text-brand-600" />
                  Owner clearance & payout ledger
                </h3>
                {ledger.data?.outcome && (
                  <p className="text-sm">
                    Outcome: {ledger.data.outcome.replaceAll('_', ' ')} · {ledger.data.outcomeNote}
                  </p>
                )}
                {ledger.data?.disputeReason && (
                  <p className="flex items-start gap-2 text-sm text-danger">
                    <AlertTriangle className="size-4 shrink-0" />
                    {ledger.data.disputeReason}
                  </p>
                )}
                {ledger.data?.payouts.map((p) => (
                  <div key={p.id} className="space-y-2 rounded-lg bg-surface-2 p-3">
                    <Badge tone={p.state === 'PAID' ? 'success' : p.state === 'HELD' ? 'danger' : 'neutral'}>{p.state}</Badge>
                    <p className="text-xl font-semibold">{money(p.amountPaise)}</p>
                    <p className="text-xs text-muted">
                      Target {visitTime(p.targetAt)} · Operations escalation {visitTime(p.overdueAt)}
                    </p>
                    {p.paymentReference && <p className="text-xs">Reference: {p.paymentReference}</p>}
                  </div>
                ))}
                <label className="block text-sm">
                  Supporting document
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="mt-2 block w-full text-sm"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void upload(f);
                    }}
                  />
                </label>
                <DocumentPicker docs={docs.data ?? []} value={documentId} onChange={setDocumentId} />
                <Textarea
                  aria-label="Owner confirmation or issue notes"
                  placeholder="Owner response, issue or resolution notes"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  {user?.organization?.id === v.propertyOrgId && (
                    <Button
                      size="sm"
                      disabled={!documentId || note.length < 10}
                      onClick={() =>
                        post('/owner-confirmation', { documentId, note, confirmed: true }, 'Record the owner confirmation and clear the agreed payout?')
                      }
                    >
                      Record owner confirmation
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!documentId || note.length < 10}
                    onClick={() => post('/dispute', { reason: note, documentId }, 'Hold the payout and open a documented dispute?')}
                  >
                    Raise issue / hold
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!documentId || note.length < 10}
                    onClick={() => post('/resolve-dispute', { reason: note, documentId }, 'Confirm your firm’s dispute resolution? Both firms must confirm.')}
                  >
                    Confirm resolution
                  </Button>
                </div>
                <Input
                  aria-label="Payment reference"
                  placeholder="Bank/UPI payment reference"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
                <Button
                  disabled={!documentId || reference.trim().length < 4 || v.state !== 'CLEARED' || user?.organization?.id !== v.payerOrgId}
                  loading={mutation.isPending}
                  onClick={() =>
                    post(
                      '/payout',
                      { documentId, reference, amountPaise: v.payoutPaise },
                      'Record an already completed manual payment with this proof? BrokerIQ does not transfer funds.',
                    )
                  }
                >
                  Record manual payout
                </Button>
                <p className="text-xs text-muted">
                  Only the agreed paying firm can record payment after owner clearance and dispute resolution. Target: 2 hours; overdue escalation: 24 hours.
                </p>
              </div>
              <div className="card space-y-2 p-4">
                <h3 className="font-semibold">Private documents</h3>
                {docs.data?.map((d) => (
                  <button
                    type="button"
                    key={d.id}
                    className="block text-left text-sm text-brand-600"
                    onClick={() => void downloadPrivate('/cobroking/visits/' + id + '/documents/' + d.id, d.label)}
                  >
                    {d.label} · {visitTime(d.createdAt)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
function DocumentPicker({ docs, value, onChange }: { docs: CoBrokeDocumentView[]; value: string; onChange: (id: string) => void }) {
  return (
    <Select aria-label="Supporting evidence" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose uploaded evidence</option>
      {docs.map((d) => (
        <option key={d.id} value={d.id}>
          {d.label}
        </option>
      ))}
    </Select>
  );
}
function Contacts({ id }: { id: string }) {
  const owner = useRef(captureAccountContext()).current,
    [open, setOpen] = useState(false),
    r = useQuery({
      queryKey: ['cobroke-contacts', owner.scope, id],
      queryFn: () =>
        api<{ client: { name: string; phone: string } | null; property: { address?: string; locality?: { name: string } } }>(
          '/cobroking/visits/' + id + '/contacts',
          { ownerContext: owner },
        ),
      enabled: open,
    });
  return (
    <div className="space-y-2">
      <Button variant="secondary" size="sm" onClick={() => setOpen(!open)}>
        Open approved visit details
      </Button>
      {open &&
        (r.isError ? (
          <p role="alert">{errorMessage(r.error)}</p>
        ) : (
          <div className="text-sm">
            {r.data?.client && (
              <p>
                {r.data.client.name} · {r.data.client.phone}
              </p>
            )}
            <p>{r.data?.property.address ?? r.data?.property.locality?.name ?? 'Directions need property-firm approval'}</p>
          </div>
        ))}
    </div>
  );
}
function CameraProof({ id, onChanged }: { id: string; onChanged: () => void }) {
  const owner = useRef(captureAccountContext()).current,
    video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    [challenge, setChallenge] = useState<{ id: string; nonce: string; poses: string } | null>(null),
    [captures, setCaptures] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [otp, setOtp] = useState(''),
    [submitted, setSubmitted] = useState(false);
  useEffect(
    () => () => {
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      assertAccountContext(owner);
      await fn();
      assertAccountContext(owner);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <Camera className="size-5" />
        Live visit proof
      </h3>
      <p className="text-sm text-muted">
        Capture three live poses with the camera, then verify GPS and the client’s OTP. The property firm reviews the capture/liveness evidence.
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const c = await api<{ id: string; nonce: string; poses: string }>('/cobroking/visits/' + id + '/proof/challenge', {
              method: 'POST',
              ownerContext: owner,
            });
            stream.current?.getTracks().forEach((t) => t.stop());
            stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
            setChallenge(c);
            setCaptures([]);
            setSubmitted(false);
            if (video.current) {
              video.current.srcObject = stream.current;
              await video.current.play();
            }
          })
        }
      >
        Start fresh camera proof
      </Button>
      <video ref={video} autoPlay playsInline muted className={'aspect-video w-full max-w-md rounded-lg bg-black ' + (!challenge ? 'hidden' : '')} />
      {challenge && !submitted && (
        <>
          <p className="text-sm font-semibold">
            {captures.length === 0
              ? 'Look straight and blink once'
              : challenge.poses === 'STRAIGHT_BLINK_LEFT_RIGHT'
                ? captures.length === 1
                  ? 'Turn left'
                  : 'Turn right'
                : captures.length === 1
                  ? 'Turn right'
                  : 'Turn left'}{' '}
            · {captures.length}/3 captured
          </p>
          <Button
            disabled={busy || captures.length >= 3}
            onClick={() => {
              const v = video.current;
              if (!v?.videoWidth) return;
              const canvas = document.createElement('canvas');
              canvas.width = 640;
              canvas.height = Math.round((640 * v.videoHeight) / v.videoWidth);
              canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height);
              setCaptures((prev) => [...prev, canvas.toDataURL('image/jpeg', 0.85)]);
            }}
          >
            Capture pose
          </Button>
          <Button
            disabled={busy || captures.length !== 3}
            loading={busy}
            onClick={() =>
              void run(async () => {
                const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
                  navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }),
                );
                const ids = [];
                for (let i = 0; i < captures.length; i++) {
                  const d = await api<{ id: string }>('/cobroking/visits/' + id + '/documents', {
                    method: 'POST',
                    ownerContext: owner,
                    body: { label: 'Live camera pose ' + (i + 1), kind: 'LIVE_CAPTURE', dataUrl: captures[i] },
                  });
                  ids.push(d.id);
                }
                await api('/cobroking/visits/' + id + '/proof/capture', {
                  method: 'POST',
                  ownerContext: owner,
                  body: {
                    proofId: challenge.id,
                    nonce: challenge.nonce,
                    documentIds: ids,
                    latitude: pos.coords.latitude,
                    longitude: pos.coords.longitude,
                    accuracyMeters: pos.coords.accuracy,
                  },
                });
                stream.current?.getTracks().forEach((t) => t.stop());
                setCaptures([]);
                setSubmitted(true);
                onChanged();
              })
            }
          >
            Submit captures & current GPS
          </Button>
        </>
      )}
      {submitted && challenge && (
        <>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api('/cobroking/visits/' + id + '/proof/otp', { method: 'POST', ownerContext: owner, body: { proofId: challenge.id } });
              })
            }
          >
            Send client OTP
          </Button>
          <Input aria-label="Client OTP" placeholder="6-digit client OTP" value={otp} maxLength={6} onChange={(e) => setOtp(e.target.value)} />
          <Button
            disabled={busy || otp.length !== 6}
            onClick={() =>
              void run(async () => {
                await api('/cobroking/visits/' + id + '/proof/verify-otp', { method: 'POST', ownerContext: owner, body: { proofId: challenge.id, otp } });
                setOtp('');
                onChanged();
              })
            }
          >
            Verify client OTP
          </Button>
        </>
      )}
    </div>
  );
}
