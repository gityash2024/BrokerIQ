import { useEffect, useRef, useState } from 'react';
import { Alert, View, Switch } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo';
import * as Crypto from 'expo-crypto';
import {
  formatUiDateTime,
  type CoBrokeVisitView,
  type CoBrokeOfferView,
  type CoBrokeAcceptedRequest,
  type CoBrokeEvidence,
  type CoBrokeLedger,
  type CoBrokeDocumentView,
} from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { DateTimeField } from './date-time-field';
import { Badge, Button, Card, Empty, ErrorView, Input, Loader, Row, Segmented, Sheet, Txt } from '@/ui';
const visitTime = (value: string) =>
  formatUiDateTime(new Date(value), { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const money = (p: number) => '₹' + (p / 100).toLocaleString('en-IN');
function Choose({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Txt v="caption" color="muted">
        {label}
      </Txt>
      <Button title={options.find((o) => o.value === value)?.label ?? 'Choose ' + label} variant="secondary" onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {options.map((o) => (
          <Button
            key={o.value}
            title={o.label}
            variant={o.value === value ? 'primary' : 'ghost'}
            onPress={() => {
              onChange(o.value);
              setOpen(false);
            }}
          />
        ))}
      </Sheet>
    </>
  );
}
function LeadChoice({
  value,
  onChange,
}: {
  value: { id: string; name?: string | null; phone: string } | null;
  onChange: (l: { id: string; name?: string | null; phone: string } | null) => void;
}) {
  const owner = useRef(captureAccountContext()).current,
    [q, setQ] = useState(''),
    term = useDebounced(q);
  const leads = useQuery({
    queryKey: ['co-lead-pick', owner.scope, term],
    queryFn: () =>
      api<{ items: { id: string; name: string | null; phone: string }[] }>('/leads?q=' + encodeURIComponent(term) + '&pageSize=8', { ownerContext: owner }),
    enabled: !value && term.trim().length > 1,
  });
  return (
    <View style={{ gap: 6 }}>
      <Txt v="caption" color="muted">
        Client lead
      </Txt>
      {value ? (
        <>
          <Txt translate={false}>{value.name || value.phone}</Txt>
          <Button title="Change lead" size="sm" variant="ghost" onPress={() => onChange(null)} />
        </>
      ) : (
        <>
          <Input placeholder="Lead name or phone" accessibilityLabel="Search client lead" value={q} onChangeText={setQ} />
          {leads.isError && <ErrorView error={leads.error} />}
          {leads.data?.items.map((l) => (
            <Button
              key={l.id}
              title={(l.name || 'Lead') + ' · ' + l.phone}
              variant="ghost"
              onPress={() => {
                assertAccountContext(owner);
                onChange(l);
                setQ('');
              }}
            />
          ))}
        </>
      )}
    </View>
  );
}
export function CoBrokeNativeVisits({
  networkId,
  onDetailChange,
  canManageNetwork,
}: {
  networkId: string;
  canManageNetwork: boolean;
  onDetailChange?: (open: boolean) => void;
}) {
  const createKey = useRef(Crypto.randomUUID());
  const owner = useRef(captureAccountContext()).current,
    [selected, setSelected] = useState(''),
    [creating, setCreating] = useState(false),
    [requestId, setRequest] = useState(''),
    [lead, setLead] = useState<{ id: string; name?: string | null; phone: string } | null>(null),
    [when, setWhen] = useState<Date | null>(null),
    [amount, setAmount] = useState(''),
    [payer, setPayer] = useState('REQUESTER'),
    [priority, setPriority] = useState('NORMAL'),
    [mode, setMode] = useState('ASSISTED'),
    [terms, setTerms] = useState(''),
    [consent, setConsent] = useState(false);
  const visits = useQuery({
      queryKey: ['cobroke-visits', owner.scope, networkId],
      queryFn: () => api<CoBrokeVisitView[]>('/cobroking/visits?networkId=' + networkId, { ownerContext: owner }),
      refetchInterval: 15000,
    }),
    offers = useQuery({
      queryKey: ['cobroke-offers', owner.scope, networkId],
      queryFn: () => api<CoBrokeOfferView[]>('/cobroking/dispatch/' + networkId + '/offers', { ownerContext: owner }),
      refetchInterval: 10000,
    }),
    duty = useQuery({
      queryKey: ['cobroke-duty', owner.scope, networkId],
      queryFn: () =>
        api<{ onDuty: boolean; maxActive: number; maxDaily: number } | null>('/cobroking/dispatch/' + networkId + '/duty', { ownerContext: owner }),
    }),
    requests = useQuery({
      queryKey: ['cobroke-requests-create', owner.scope, networkId],
      queryFn: () => api<CoBrokeAcceptedRequest[]>('/cobroking/requests?box=outgoing', { ownerContext: owner }),
      enabled: creating,
    });
  const mutate = useApiMutation(
    async (p: { path: string; body: unknown }) => {
      assertAccountContext(owner);
      return api(p.path, { method: 'POST', body: p.body, ownerContext: owner });
    },
    {
      success: 'Updated',
      invalidate: [['cobroke-visits'], ['cobroke-offers'], ['cobroke-duty']],
      onSuccess: () => {
        assertAccountContext(owner);
        setCreating(false);
        createKey.current = Crypto.randomUUID();
      },
    },
  );
  useEffect(() => {
    onDetailChange?.(!!selected);
    return () => onDetailChange?.(false);
  }, [selected, onDetailChange]);
  if (selected) return <NativeVisitDetail key={selected} id={selected} onBack={() => setSelected('')} />;
  const request = requests.data?.find((x) => x.id === requestId);
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: 14, gap: 10 }}>
        <Row>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt v="bodyStrong">Partner visits</Txt>
            <Txt v="small" color="muted">
              Agreed terms, timed offers and visit proof.
            </Txt>
          </View>
          <Button size="sm" title="Plan visit" onPress={() => setCreating(!creating)} />
        </Row>
        <Row wrap>
          <Badge label={duty.data?.onDuty ? 'On duty' : 'Off duty'} />
          <Button
            size="sm"
            variant="secondary"
            title={duty.data?.onDuty ? 'Go off duty' : 'Opt in & go on duty'}
            loading={mutate.isPending}
            onPress={() =>
              mutate.mutate({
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
          />
        </Row>
        <NativeDuty networkId={networkId} canManage={canManageNetwork} />
      </Card>
      {creating && (
        <Card style={{ padding: 14, gap: 10 }}>
          <Txt v="bodyStrong">Prepare visit terms</Txt>
          <Choose
            label="Accepted property request"
            value={requestId}
            onChange={setRequest}
            options={
              requests.data
                ?.filter((r) => r.networkId === networkId && r.available && r.status === 'ACCEPTED')
                .map((r) => ({ value: r.id, label: r.listing.title })) ?? []
            }
          />
          <LeadChoice value={lead} onChange={setLead} />
          <Txt v="caption" color="muted">
            Visit time
          </Txt>
          <DateTimeField value={when} onChange={setWhen} />
          <Input label="Proposed payout (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <Choose
            label="Paying firm"
            value={payer}
            onChange={setPayer}
            options={[
              { value: 'REQUESTER', label: 'Client firm' },
              { value: 'PROPERTY', label: 'Property firm' },
            ]}
          />
          <Choose
            label="Priority"
            value={priority}
            onChange={setPriority}
            options={[
              { value: 'NORMAL', label: 'Normal · 2 hours before' },
              { value: 'URGENT', label: 'Urgent · 45 minutes before' },
              { value: 'EMERGENCY', label: 'Emergency · immediately' },
            ]}
          />
          <Choose
            label="Dispatch"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'ASSISTED', label: 'Assisted · first valid accept' },
              { value: 'FULL_AUTO', label: 'Full Auto · ranked partners' },
            ]}
          />
          <Input label="Terms" value={terms} onChangeText={setTerms} multiline maxLength={1000} />
          <Row>
            <View style={{ flex: 1 }}>
              <Txt v="small">Allow accepted partner to contact this client for the visit</Txt>
            </View>
            <Switch value={consent} onValueChange={setConsent} />
          </Row>
          <Txt v="caption" color="muted">
            Both firms approve the same amount and terms. BrokerIQ does not transfer money.
          </Txt>
          <Button
            title="Save visit draft"
            loading={mutate.isPending}
            disabled={!request || !lead || !when || amount === ''}
            onPress={() => {
              if (!request || !lead || !when) return;
              mutate.mutate({
                path: '/cobroking/visits',
                body: {
                  clientMutationId: createKey.current,
                  requestId: request.id,
                  leadId: lead.id,
                  scheduledAt: when.toISOString(),
                  durationMinutes: 60,
                  priority,
                  dispatchMode: mode,
                  payoutPaise: Math.round(Number(amount) * 100),
                  payerOrgId: payer === 'REQUESTER' ? request.requesterOrgId : request.ownerOrgId,
                  terms,
                  clientContactApproved: consent,
                },
              });
            }}
          />
        </Card>
      )}
      {!!offers.data?.length && <Txt v="bodyStrong">Your offers</Txt>}
      {offers.data?.map((o) => (
        <Card key={o.id} style={{ padding: 14, gap: 8 }}>
          <Row wrap>
            <Badge label={o.state === 'ACCEPTED' ? 'Accepted' : 'Response needed'} />
            <Txt v="caption" color="muted">
              {o.state === 'OFFERED' ? 'Expires ' + visitTime(o.expiresAt) : o.priority}
            </Txt>
          </Row>
          <Txt v="bodyStrong">{visitTime(o.scheduledAt)}</Txt>
          <Txt>
            {money(o.payoutPaise)} agreed payout · {o.commissionSharePct}% share
          </Txt>
          <Txt v="small" color="muted">
            {o.terms}
          </Txt>
          <Row wrap>
            {o.state === 'OFFERED' ? (
              <>
                <Button
                  title="Accept visit"
                  size="sm"
                  loading={mutate.isPending}
                  onPress={() =>
                    Alert.alert('Accept visit', 'Accept these terms and visit time?', [
                      { text: 'Back', style: 'cancel' },
                      { text: 'Accept', onPress: () => mutate.mutate({ path: '/cobroking/dispatch/offers/' + o.id + '/respond', body: { action: 'accept' } }) },
                    ])
                  }
                />
                <Button
                  title="Decline"
                  size="sm"
                  variant="secondary"
                  onPress={() => mutate.mutate({ path: '/cobroking/dispatch/offers/' + o.id + '/respond', body: { action: 'decline' } })}
                />
              </>
            ) : (
              <Button title="Open visit" onPress={() => setSelected(o.visitId)} />
            )}
          </Row>
        </Card>
      ))}
      {visits.isError ? (
        <ErrorView error={visits.error} />
      ) : visits.isLoading ? (
        <Loader />
      ) : !visits.data?.length ? (
        <Empty title="No partner visits yet" text="Choose an accepted property request, then agree terms with both firms." />
      ) : (
        visits.data.map((v) => (
          <Card key={v.id} onPress={() => setSelected(v.id)} style={{ padding: 14, gap: 9 }}>
            <Row wrap>
              <Badge label={v.state.replaceAll('_', ' ')} />
              <Badge label={v.priority} />
            </Row>
            <Txt v="bodyStrong">{visitTime(v.scheduledAt)}</Txt>
            <Row wrap>
              <Txt>{money(v.payoutPaise)}</Txt>
              <Txt v="small" color="muted">
                {v.dispatchMode === 'FULL_AUTO' ? 'Full Auto' : 'Assisted'}
              </Txt>
            </Row>
            <Txt v="caption" color="muted">
              {v.requesterApproved ? '✓' : '○'} Client firm · {v.propertyApproved ? '✓' : '○'} Property firm
            </Txt>
            <Button title="Open visit" size="sm" variant="ghost" onPress={() => setSelected(v.id)} />
          </Card>
        ))
      )}
    </View>
  );
}
function NativeDuty({ networkId, canManage }: { networkId: string; canManage: boolean }) {
  const owner = useRef(captureAccountContext()).current,
    [open, setOpen] = useState(false),
    [active, setActive] = useState('1'),
    [daily, setDaily] = useState('6'),
    [until, setUntil] = useState<Date | null>(null),
    [shareLocation, setShare] = useState(false),
    [rank, setRank] = useState('workload,distance,response'),
    [tieBreak, setTieBreak] = useState('OLDEST_ASSIGNMENT_THEN_ID'),
    [priorityOrder, setPriorityOrder] = useState('EMERGENCY,URGENT,NORMAL'),
    [distance, setDistance] = useState(''),
    [networkActive, setNetworkActive] = useState('1'),
    [networkDaily, setNetworkDaily] = useState('6');
  const policy = useQuery({
    queryKey: ['cobroke-policy', owner.scope, networkId],
    queryFn: () =>
      api<{ rankBy: string[]; tieBreak: string; priorityOrder: string[]; maxActive: number; maxDaily: number; maxDistanceKm: number | null }>(
        '/cobroking/dispatch/' + networkId + '/policy',
        { ownerContext: owner },
      ),
  });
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
      setActive(String(duty.data.maxActive));
      setDaily(String(duty.data.maxDaily));
      setUntil(duty.data.breakUntil ? new Date(duty.data.breakUntil) : null);
    }
  }, [policy.data, duty.data]);
  const m = useApiMutation(async (p: { path: string; body: unknown }) => api(p.path, { method: 'POST', body: p.body, ownerContext: owner }), {
    success: 'Settings saved',
    invalidate: [['cobroke-duty'], ['cobroke-policy']],
  });
  return (
    <>
      <Button title="Duty & dispatch settings" variant="ghost" size="sm" onPress={() => setOpen(!open)} />
      {open && (
        <View style={{ gap: 10 }}>
          <Input label="My active visit cap" value={active} onChangeText={setActive} keyboardType="numeric" />
          <Input label="My daily cap" value={daily} onChangeText={setDaily} keyboardType="numeric" />
          <Txt v="caption">Break until (optional)</Txt>
          <DateTimeField value={until} onChange={setUntil} />
          <Row>
            <View style={{ flex: 1 }}>
              <Txt v="small">Share current location for distance ranking (30 minutes)</Txt>
            </View>
            <Switch value={shareLocation} onValueChange={setShare} />
          </Row>
          <Button
            title="Save my duty"
            loading={m.isPending}
            onPress={() =>
              void (async () => {
                try {
                  let p: Location.LocationObject | null = null;
                  if (shareLocation) {
                    if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted') throw Error('Location permission required');
                    p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
                  }
                  assertAccountContext(owner);
                  m.mutate({
                    path: '/cobroking/dispatch/' + networkId + '/duty',
                    body: {
                      optedIn: true,
                      onDuty: true,
                      breakUntil: until?.toISOString() ?? null,
                      maxActive: Number(active),
                      maxDaily: Number(daily),
                      locationConsent: shareLocation,
                      latitude: p?.coords.latitude ?? null,
                      longitude: p?.coords.longitude ?? null,
                    },
                  });
                } catch (e) {
                  Alert.alert('Duty', String((e as Error).message));
                }
              })()
            }
          />
          {canManage && (
            <View style={{ gap: 10 }}>
              <Txt v="small" color="muted">
                Network dispatch policy
              </Txt>
              <Choose
                label="Ranking"
                value={rank}
                onChange={setRank}
                options={[
                  { value: 'workload,distance,response', label: 'Workload → distance → response' },
                  { value: 'distance,workload,response', label: 'Distance → workload → response' },
                  { value: 'response,workload,distance', label: 'Response → workload → distance' },
                ]}
              />
              <Choose
                label="Tie-break"
                value={tieBreak}
                onChange={setTieBreak}
                options={[
                  { value: 'OLDEST_ASSIGNMENT_THEN_ID', label: 'Longest idle, then identity' },
                  { value: 'FEWEST_TODAY_THEN_ID', label: 'Fewest today, then identity' },
                  { value: 'STABLE_ID', label: 'Stable identity' },
                ]}
              />
              <Choose
                label="Priority order"
                value={priorityOrder}
                onChange={setPriorityOrder}
                options={[
                  { value: 'EMERGENCY,URGENT,NORMAL', label: 'Emergency → urgent → normal' },
                  { value: 'URGENT,EMERGENCY,NORMAL', label: 'Urgent → emergency → normal' },
                  { value: 'NORMAL,URGENT,EMERGENCY', label: 'Normal → urgent → emergency' },
                ]}
              />
              <Input label="Network active visit cap" value={networkActive} onChangeText={setNetworkActive} keyboardType="numeric" />
              <Input label="Network daily cap" value={networkDaily} onChangeText={setNetworkDaily} keyboardType="numeric" />
              <Input label="Max distance km (blank = any)" value={distance} onChangeText={setDistance} keyboardType="decimal-pad" />
              <Button
                title="Save network policy"
                variant="secondary"
                onPress={() =>
                  m.mutate({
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
              />
            </View>
          )}
        </View>
      )}
    </>
  );
}
function NativeVisitDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { user } = useAuth(),
    owner = useRef(captureAccountContext()).current,
    [tab, setTab] = useState('terms'),
    [note, setNote] = useState(''),
    [docId, setDoc] = useState(''),
    [kind, setKind] = useState('FOLLOW_UP'),
    [otp, setOtp] = useState(''),
    [ref, setRef] = useState(''),
    [exception, setException] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [newAmount, setAmount] = useState(''),
    [newPayer, setPayer] = useState(''),
    [when, setWhen] = useState<Date | null>(null),
    [contacts, setContacts] = useState(''),
    [capture, setCapture] = useState<{ id: string; nonce: string; poses: string } | null>(null),
    [busy, setBusy] = useState(false);
  const vq = useQuery({
      queryKey: ['cobroke-visit-detail', owner.scope, id],
      queryFn: () => api<CoBrokeVisitView>('/cobroking/visits/' + id, { ownerContext: owner }),
      refetchInterval: 15000,
    }),
    v = vq.data,
    admin = user?.role === 'BROKER_ADMIN';
  const proofs = useQuery({
      queryKey: ['cobroke-proof', owner.scope, id],
      queryFn: () => api<CoBrokeEvidence[]>('/cobroking/visits/' + id + '/proof', { ownerContext: owner }),
      enabled: tab === 'proof',
    }),
    docs = useQuery({
      queryKey: ['cobroke-docs', owner.scope, id],
      queryFn: () => api<CoBrokeDocumentView[]>('/cobroking/visits/' + id + '/documents', { ownerContext: owner }),
      enabled: admin && (tab === 'proof' || tab === 'settlement'),
    }),
    ledger = useQuery({
      queryKey: ['cobroke-ledger', owner.scope, id],
      queryFn: () => api<CoBrokeLedger>('/cobroking/visits/' + id + '/payout', { ownerContext: owner }),
      enabled: admin && tab === 'settlement',
    });
  const m = useApiMutation(
    async (p: { suffix: string; body: unknown }) => {
      assertAccountContext(owner);
      return api('/cobroking/visits/' + id + p.suffix, { method: 'POST', body: p.body, ownerContext: owner });
    },
    { success: 'Visit updated', invalidate: [['cobroke-visit-detail'], ['cobroke-visits'], ['cobroke-proof'], ['cobroke-docs'], ['cobroke-ledger']] },
  );
  const post = (suffix: string, body: unknown) =>
    Alert.alert('Confirm action', 'Record this visit action? Financial and approval history is retained.', [
      { text: 'Back', style: 'cancel' },
      { text: 'Confirm', onPress: () => m.mutate({ suffix, body }) },
    ]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      assertAccountContext(owner);
      await fn();
      assertAccountContext(owner);
    } catch (e) {
      Alert.alert('Visit', String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };
  const download = async (d: string) =>
    run(async () => {
      let f: File | undefined;
      try {
        const bytes = await api<Uint8Array>('/cobroking/visits/' + id + '/documents/' + d, { responseType: 'bytes', ownerContext: owner });
        f = new File(Paths.cache, 'visit-evidence-' + Date.now());
        f.create();
        f.write(bytes);
        await Sharing.shareAsync(f.uri, { dialogTitle: 'Private visit evidence' });
      } finally {
        if (f?.exists) f.delete();
      }
    });
  const upload = () =>
    run(async () => {
      const p = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], copyToCacheDirectory: true });
      if (p.canceled) return;
      const a = p.assets[0],
        b = await new File(a.uri).base64();
      assertAccountContext(owner);
      const r = await api<{ id: string }>('/cobroking/visits/' + id + '/documents', {
        method: 'POST',
        ownerContext: owner,
        body: { label: a.name, kind: 'SUPPORTING', dataUrl: 'data:' + (a.mimeType ?? 'application/pdf') + ';base64,' + b },
      });
      setDoc(r.id);
      await docs.refetch();
    });
  const liveCapture = () =>
    run(async () => {
      const bridge = requireOptionalNativeModule<{
        capture(owner: string, labels: Record<string, string>, dark: boolean): Promise<{ owner: string; canceled: boolean; paths: string[]; error?: string }>;
        discard(paths: string[]): Promise<void>;
      }>('BrokerIQFaceCapture');
      if (!bridge) throw Error('Update the Android app for guided live capture. Otherwise request a documented Admin exception.');
      const c = await api<{ id: string; nonce: string; poses: string }>('/cobroking/visits/' + id + '/proof/challenge', {
        method: 'POST',
        ownerContext: owner,
      });
      const captureOwner = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, owner.scope + ':' + c.nonce);
      const labels = {
        title: 'Visit proof · live camera',
        reviewer: 'Complete the blink and turn guidance. Your property firm reviews the evidence.',
        STRAIGHT: 'Look straight',
        LEFT: 'Turn left',
        RIGHT: 'Turn right',
        cancel: 'Cancel',
        review: 'Check the face before accepting',
        retake: 'Retake',
        accept: 'Accept capture',
        finish: 'Use all three captures',
        starting: 'Starting camera…',
        capture: 'Capture',
        oneFace: 'One face only',
        center: 'Center your face',
        blink: 'Look straight and blink once',
        ready: 'Ready — capture now',
        hold: 'Hold still',
        detectionFailed: 'Retry face detection',
        captureFailed: 'Retry capture',
        moved: 'Hold still and retry',
      };
      const r = await bridge.capture(captureOwner, labels, false);
      try {
        assertAccountContext(owner);
        if (r.canceled) return;
        if (r.error || r.owner !== captureOwner || r.paths.length !== 3) throw Error('Fresh capture failed; retry');
        if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted')
          throw Error('GPS permission is required; otherwise request an Admin exception');
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          ids = [];
        for (let i = 0; i < r.paths.length; i++) {
          const base64 = await new File(r.paths[i]).base64();
          const d = await api<{ id: string }>('/cobroking/visits/' + id + '/documents', {
            method: 'POST',
            ownerContext: owner,
            body: { label: 'Live pose ' + (i + 1), kind: 'LIVE_CAPTURE', dataUrl: 'data:image/jpeg;base64,' + base64 },
          });
          ids.push(d.id);
        }
        await api('/cobroking/visits/' + id + '/proof/capture', {
          method: 'POST',
          ownerContext: owner,
          body: {
            proofId: c.id,
            nonce: c.nonce,
            documentIds: ids,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy ?? 9999,
          },
        });
        setCapture(c);
        await proofs.refetch();
      } finally {
        await bridge.discard(r.paths).catch(() => {});
      }
    });
  if (!v) return vq.isError ? <ErrorView error={vq.error} /> : <Loader />;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: 'flex-start' }}>
        <Button title="All visits" variant="ghost" size="sm" onPress={onBack} />
      </View>
      <Card style={{ padding: 14, gap: 12 }}>
        <Row wrap>
          <Badge label={v.state.replaceAll('_', ' ')} />
          <Badge label={v.priority} />
        </Row>
        <Txt v="h3">Partner visit</Txt>
        <Txt v="small" color="muted">
          {visitTime(v.scheduledAt)} · {v.durationMinutes} min
        </Txt>
        <Row wrap>
          <View style={{ flex: 1, minWidth: 110 }}>
            <Txt v="caption" color="muted">
              Agreed payout
            </Txt>
            <Txt v="h3">{money(v.payoutPaise)}</Txt>
          </View>
          <View style={{ flex: 1, minWidth: 110 }}>
            <Txt v="caption" color="muted">
              Firm approval
            </Txt>
            <Txt v="small">
              {v.requesterApproved ? '✓' : '○'} Client · {v.propertyApproved ? '✓' : '○'} Property
            </Txt>
          </View>
        </Row>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'terms', label: 'Terms' },
            { value: 'proof', label: 'Proof' },
            { value: 'settlement', label: 'Payout' },
          ]}
        />
      </Card>
      {tab === 'terms' && (
        <Card style={{ padding: 14, gap: 10 }}>
          <Txt v="bodyStrong">Terms · revision {v.revision}</Txt>
          <Txt>{v.terms || 'No additional terms'}</Txt>
          <Txt v="small" color="muted">
            Paying firm: {v.payerOrgId === v.requesterOrgId ? 'Client firm' : 'Property firm'} · {v.dispatchMode === 'FULL_AUTO' ? 'Full Auto' : 'Assisted'}
          </Txt>
          {admin && ['DRAFT', 'READY'].includes(v.state) && (
            <Button title="Approve my firm’s terms" loading={m.isPending} onPress={() => post('/approve-terms', { expectedRevision: v.revision })} />
          )}
          {v.acceptedUserId === user?.id && (
            <>
              <Button
                title="Open approved visit details"
                variant="secondary"
                onPress={() =>
                  void run(async () => {
                    const data = await api<{ client: { name: string; phone: string } | null; property: { address?: string; locality?: { name: string } } }>(
                      '/cobroking/visits/' + id + '/contacts',
                      { ownerContext: owner },
                    );
                    setContacts(
                      [
                        data.client ? data.client.name + ' · ' + data.client.phone : 'Client contact hidden',
                        data.property.address ?? data.property.locality?.name ?? 'Directions need approval',
                      ].join('\n'),
                    );
                  })
                }
              />
              {!!contacts && <Txt translate={false}>{contacts}</Txt>}
            </>
          )}
          {admin && !['CANCELLED', 'CLEARED', 'PAID', 'DISPUTED'].includes(v.state) && (
            <>
              <Input label="Updated payout (₹)" value={newAmount} onChangeText={setAmount} keyboardType="decimal-pad" />
              <Choose
                label="Paying firm"
                value={newPayer || v.payerOrgId}
                onChange={setPayer}
                options={[
                  { value: v.requesterOrgId, label: 'Client firm' },
                  { value: v.propertyOrgId, label: 'Property firm' },
                ]}
              />
              <Input label="Revised terms / cancellation reason" value={note} onChangeText={setNote} multiline />
              <Button
                title="Propose revised terms"
                size="sm"
                variant="secondary"
                disabled={newAmount === '' || !['DRAFT', 'READY', 'OFFERED', 'ESCALATED'].includes(v.state)}
                onPress={() =>
                  post('/terms', {
                    expectedRevision: v.revision,
                    payoutPaise: Math.round(Number(newAmount) * 100),
                    payerOrgId: newPayer || v.payerOrgId,
                    terms: note,
                    clientContactApproved: v.clientContactApproved,
                  })
                }
              />
              <Txt v="caption">New visit time</Txt>
              <DateTimeField value={when} onChange={setWhen} />
              <Row wrap>
                <Button
                  title="Reschedule"
                  size="sm"
                  disabled={!when || !['DRAFT', 'READY', 'OFFERED', 'ACCEPTED', 'ESCALATED'].includes(v.state)}
                  variant="secondary"
                  onPress={() => post('/reschedule', { expectedRevision: v.revision, scheduledAt: when!.toISOString(), priority: v.priority })}
                />
                <Button title="Cancel visit" size="sm" variant="danger" disabled={note.trim().length < 10} onPress={() => post('/cancel', { reason: note })} />
              </Row>
            </>
          )}
        </Card>
      )}
      {tab === 'proof' && (
        <>
          <Card style={{ padding: 14, gap: 10 }}>
            <Txt v="bodyStrong">Live visit proof</Txt>
            <Txt v="small" color="muted">
              Fresh camera, blink/turn guidance, GPS and client OTP. Property firm Admin reviews the evidence; this is not an automated biometric result.
            </Txt>
            {v.acceptedUserId === user?.id && ['ACCEPTED', 'PROOF_PENDING'].includes(v.state) && (
              <>
                <Button title="Capture live proof & GPS" loading={busy} onPress={() => void liveCapture()} />
                <Button
                  title="Send client OTP"
                  variant="secondary"
                  disabled={!capture && !proofs.data?.[0]?.id}
                  onPress={() => post('/proof/otp', { proofId: capture?.id ?? proofs.data?.[0]?.id })}
                />
                <Input label="Client OTP" keyboardType="number-pad" maxLength={6} value={otp} onChangeText={setOtp} />
                <Button
                  title="Verify client OTP"
                  disabled={otp.length !== 6}
                  onPress={() => post('/proof/verify-otp', { proofId: capture?.id ?? proofs.data?.[0]?.id, otp })}
                />
              </>
            )}
            {proofs.isError && <ErrorView error={proofs.error} />}
            {proofs.data?.map((p) => (
              <View key={p.id} style={{ gap: 7 }}>
                <Row wrap>
                  <Badge label={p.verifiedAt ? 'Verified' : 'Review pending'} />
                  <Badge label={p.otpVerifiedAt ? 'OTP verified' : 'OTP pending'} />
                </Row>
                <Txt v="caption" color="muted">
                  {p.accuracyMeters !== null ? 'GPS accuracy ' + p.accuracyMeters + 'm' : p.exceptionReason || 'Capture pending'}
                </Txt>
                {admin &&
                  p.documentIds.map((d, i) => (
                    <Button key={d} title={'Review capture ' + (i + 1)} size="sm" variant="secondary" onPress={() => void download(d)} />
                  ))}
              </View>
            ))}
          </Card>
          {admin && user?.organization?.id === v.propertyOrgId && (
            <Card style={{ padding: 14, gap: 10 }}>
              <Txt v="bodyStrong">Admin proof review</Txt>
              <Row>
                <View style={{ flex: 1 }}>
                  <Txt v="small">Document failed-check exception</Txt>
                </View>
                <Switch value={exception} onValueChange={setException} />
              </Row>
              {exception ? (
                <>
                  <Input label="Failed checks and exception reason" value={note} onChangeText={setNote} multiline />
                  <Button title="Upload supporting evidence" variant="secondary" loading={busy} onPress={() => void upload()} />
                  <Choose label="Evidence" value={docId} onChange={setDoc} options={docs.data?.map((d) => ({ value: d.id, label: d.label })) ?? []} />
                </>
              ) : (
                <Row>
                  <View style={{ flex: 1 }}>
                    <Txt v="small">I reviewed the camera/liveness poses, GPS and verified client OTP</Txt>
                  </View>
                  <Switch value={reviewed} onValueChange={setReviewed} />
                </Row>
              )}
              <Button
                title="Approve proof"
                loading={m.isPending}
                disabled={exception ? !docId || note.trim().length < 15 : !reviewed || !proofs.data?.[0]?.otpVerifiedAt}
                onPress={() =>
                  post(
                    '/proof/review',
                    exception
                      ? { liveCameraAndLivenessReviewed: false, exceptionReason: note, exceptionDocumentId: docId }
                      : { proofId: proofs.data?.[0]?.id, liveCameraAndLivenessReviewed: reviewed },
                  )
                }
              />
            </Card>
          )}
        </>
      )}
      {tab === 'settlement' && (
        <>
          {v.acceptedUserId === user?.id && (
            <Card style={{ padding: 14, gap: 10 }}>
              <Txt v="bodyStrong">Record outcome</Txt>
              <Choose
                label="Outcome"
                value={kind}
                onChange={setKind}
                options={['FOLLOW_UP', 'INTERESTED', 'NOT_INTERESTED', 'NO_SHOW', 'DEAL_AGREED'].map((value) => ({ value, label: value.replaceAll('_', ' ') }))}
              />
              <Input label="Outcome note and next action" value={note} onChangeText={setNote} multiline />
              <Button title="Save outcome" disabled={v.state !== 'PROVED' || note.trim().length < 10} onPress={() => post('/outcome', { kind, note })} />
            </Card>
          )}
          {admin && (
            <Card style={{ padding: 14, gap: 10 }}>
              <Txt v="bodyStrong">Owner clearance & payout ledger</Txt>
              {ledger.data?.outcome && <Txt v="small">Outcome: {ledger.data.outcome.replaceAll('_', ' ')}</Txt>}
              {ledger.data?.disputeReason && (
                <Txt v="small" color="muted">
                  Issue: {ledger.data.disputeReason}
                </Txt>
              )}
              {ledger.data?.payouts.map((p) => (
                <View key={p.id} style={{ gap: 4 }}>
                  <Badge label={p.state} />
                  <Txt v="h3">{money(p.amountPaise)}</Txt>
                  <Txt v="caption" color="muted">
                    Target {visitTime(p.targetAt)} · Escalation {visitTime(p.overdueAt)}
                  </Txt>
                </View>
              ))}
              <Button title="Upload supporting evidence" variant="secondary" loading={busy} onPress={() => void upload()} />
              <Choose label="Evidence" value={docId} onChange={setDoc} options={docs.data?.map((d) => ({ value: d.id, label: d.label })) ?? []} />
              <Input label="Owner response, issue or resolution" value={note} onChangeText={setNote} multiline />
              {user?.organization?.id === v.propertyOrgId && (
                <Button
                  title="Record owner confirmation"
                  size="sm"
                  disabled={!docId || note.trim().length < 10}
                  onPress={() => post('/owner-confirmation', { documentId: docId, note, confirmed: true })}
                />
              )}
              <Row wrap>
                <Button
                  title="Raise issue / hold"
                  size="sm"
                  variant="secondary"
                  disabled={!docId || note.trim().length < 10}
                  onPress={() => post('/dispute', { reason: note, documentId: docId })}
                />
                <Button
                  title="Confirm resolution"
                  size="sm"
                  variant="secondary"
                  disabled={!docId || note.trim().length < 10}
                  onPress={() => post('/resolve-dispute', { reason: note, documentId: docId })}
                />
              </Row>
              <Input label="Bank/UPI payment reference" value={ref} onChangeText={setRef} />
              <Button
                title="Record manual payout"
                loading={m.isPending}
                disabled={v.state !== 'CLEARED' || !docId || ref.trim().length < 4 || user?.organization?.id !== v.payerOrgId}
                onPress={() => post('/payout', { documentId: docId, reference: ref, amountPaise: v.payoutPaise })}
              />
              <Txt v="caption" color="muted">
                Only the agreed paying firm records an already completed payment. Owner clearance and resolved disputes are required. BrokerIQ does not transfer
                money.
              </Txt>
              {docs.data?.map((d) => (
                <Button key={d.id} title={'Open ' + d.label} size="sm" variant="ghost" onPress={() => void download(d.id)} />
              ))}
            </Card>
          )}
        </>
      )}
    </View>
  );
}
