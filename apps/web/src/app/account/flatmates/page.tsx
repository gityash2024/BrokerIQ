'use client';
import { useRouteState } from '@/lib/navigation';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, Flag, MessageCircle, Phone, ShieldOff, Users } from 'lucide-react';
import {
  FLATMATE_MATCH_REASON_LABELS,
  OFFICE_HUBS,
  formatINR,
  whatsappLink,
  type FlatmateBlockedPerson,
  type FlatmateConnection,
  type FlatmateMatch,
  type FlatmateReportInput,
  type LocalityListItem,
} from '@brokeriq/shared';
import { api, errorMessage } from '@/lib/api';
import { del, patch, post, useApiMutation } from '@/lib/hooks';
import { PageHeader } from '@/components/panel/shell';
import { Segmented } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { ApiErrorState } from '@/components/ui/api-error';
import { Dialog } from '@/components/ui/dialog';
import { Chip, Field, Input, Select, Textarea } from '@/components/ui/field';
import { Avatar, Badge, Empty, Switch } from '@/components/ui/misc';

const FOOD: Record<string, string> = { VEG: 'Veg', NONVEG: 'Non-veg', ANY: 'कोई भी' };

export default function FlatmatesPage() {
  const profile = useQuery({ queryKey: ['flatmate-me'], queryFn: () => api<any>('/flatmates/me') });
  const [tab, setTab] = useRouteState<'matches' | 'connections' | 'profile' | 'blocked'>('flatmates.tab', 'matches');
  useEffect(() => {
    if (profile.isSuccess && !profile.data) setTab('profile');
  }, [profile.isSuccess, profile.data]);
  return (
    <>
      <PageHeader title="Flatmates" subtitle="Gurgaon में साथ रहने के लिए flatmate या room खोजें — number दोनों की सहमति के बाद ही दिखता है" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'matches', label: 'Matches' },
          { value: 'connections', label: 'Requests' },
          { value: 'profile', label: 'मेरी profile' },
          { value: 'blocked', label: 'Blocked' },
        ]}
      />
      <div className="mt-5">
        {profile.isError ? (
          <ApiErrorState error={profile.error} onRetry={() => profile.refetch()} />
        ) : profile.isPending ? (
          <LoadingArtwork className="h-32" />
        ) : tab === 'profile' ? (
          <ProfileForm initial={profile.data} onSaved={() => (profile.refetch(), setTab('matches'))} />
        ) : tab === 'matches' ? (
          <Matches hasProfile={!!profile.data} paused={!!profile.data && (!profile.data.isActive || !!profile.data.moderatedAt)} />
        ) : tab === 'connections' ? (
          <Connections />
        ) : (
          <Blocked />
        )}
      </div>
    </>
  );
}

function ProfileForm({ initial, onSaved }: { initial: any; onSaved: () => void }) {
  const locs = useQuery({ queryKey: ['localities-all'], queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }), staleTime: 600_000 });
  const [f, setF] = useState<any>({
    lookingFor: 'FLATMATE',
    gender: 'MALE',
    prefGender: 'ANY',
    budgetMin: '',
    budgetMax: '',
    moveInBy: '',
    localityIds: [],
    officeHub: '',
    food: 'ANY',
    smoking: false,
    drinking: false,
    pets: false,
    occupation: '',
    about: '',
    isActive: true,
  });
  const [locQ, setLocQ] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (initial)
      setF({
        ...initial,
        budgetMin: initial.budgetMin ?? '',
        budgetMax: initial.budgetMax ?? '',
        moveInBy: initial.moveInBy?.slice(0, 10) ?? '',
        officeHub: initial.officeHub ?? '',
        occupation: initial.occupation ?? '',
        about: initial.about ?? '',
      });
  }, [initial]);
  const save = async () => {
    setBusy(true);
    try {
      await api('/flatmates/me', {
        method: 'POST',
        body: {
          lookingFor: f.lookingFor,
          gender: f.gender,
          prefGender: f.prefGender,
          budgetMin: f.budgetMin === '' ? null : Number(f.budgetMin),
          budgetMax: f.budgetMax === '' ? null : Number(f.budgetMax),
          moveInBy: f.moveInBy || null,
          age: initial?.age ?? null,
          localityIds: f.localityIds,
          officeHub: f.officeHub || null,
          food: f.food,
          smoking: f.smoking,
          drinking: f.drinking,
          pets: f.pets,
          occupation: f.occupation || null,
          about: f.about || null,
          isActive: f.isActive,
        },
      });
      toast.success('Profile saved');
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: string) =>
    setF({ ...f, localityIds: f.localityIds.includes(id) ? f.localityIds.filter((x: string) => x !== id) : [...f.localityIds, id].slice(0, 10) });
  return (
    <div className="card max-w-3xl space-y-4 p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="मैं ढूँढ रहा/रही हूँ">
          <Select value={f.lookingFor} onChange={(e) => setF({ ...f, lookingFor: e.target.value })}>
            <option value="FLATMATE">Flatmate (मेरे पास flat है)</option>
            <option value="ROOM">Room / साथ में flat</option>
          </Select>
        </Field>
        <Field label="मैं">
          <Select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </Select>
        </Field>
        <Field label="Flatmate चाहिए">
          <Select value={f.prefGender} onChange={(e) => setF({ ...f, prefGender: e.target.value })}>
            <option value="ANY">कोई भी</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
          </Select>
        </Field>
        <Field label="Minimum budget (₹/month)">
          <Input budget inputMode="numeric" value={f.budgetMin} onChange={(e) => setF({ ...f, budgetMin: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="Maximum budget (₹/month)">
          <Input budget inputMode="numeric" value={f.budgetMax} onChange={(e) => setF({ ...f, budgetMax: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="Move-in date">
          <Input type="date" value={f.moveInBy} onChange={(e) => setF({ ...f, moveInBy: e.target.value })} />
        </Field>
        <Field label="Office">
          <Select value={f.officeHub} onChange={(e) => setF({ ...f, officeHub: e.target.value })}>
            <option value="">—</option>
            {OFFICE_HUBS.map((h) => (
              <option key={h.key} value={h.key}>
                {h.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Food">
          <Select value={f.food} onChange={(e) => setF({ ...f, food: e.target.value })}>
            <option value="ANY">कोई भी</option>
            <option value="VEG">Veg</option>
            <option value="NONVEG">Non-veg</option>
          </Select>
        </Field>
      </div>
      <Field label="इलाके" hint={f.localityIds.length ? `${f.localityIds.length} चुने` : 'खाली = पूरा Gurgaon'}>
        <Input className="mb-2" placeholder="Sector खोजें…" value={locQ} onChange={(e) => setLocQ(e.target.value)} />
        <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
          {(locs.data ?? [])
            .filter((l) => !locQ || l.name.toLowerCase().includes(locQ.toLowerCase()))
            .slice(0, 40)
            .map((l) => (
              <Chip key={l.id} active={f.localityIds.includes(l.id)} onClick={() => toggle(l.id)}>
                <span data-no-i18n>{l.name}</span>
              </Chip>
            ))}
        </div>
      </Field>
      <div className="flex flex-wrap gap-4 text-sm">
        {(['smoking', 'drinking', 'pets'] as const).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <Switch checked={f[k]} onCheckedChange={(x) => setF({ ...f, [k]: x })} /> {k === 'smoking' ? 'Smoking' : k === 'drinking' ? 'Drinking' : 'Pets'}
          </label>
        ))}
        <label className="flex items-center gap-2">
          <Switch checked={f.isActive} onCheckedChange={(x) => setF({ ...f, isActive: x })} /> Profile दिखाएँ
        </label>
      </div>
      {initial?.moderatedAt && (
        <p role="status" className="text-sm text-muted">
          Your profile is hidden by moderation.
        </p>
      )}
      <Field label="Occupation">
        <Input value={f.occupation} onChange={(e) => setF({ ...f, occupation: e.target.value })} />
      </Field>
      <Field label="अपने बारे में">
        <Textarea
          rows={3}
          value={f.about}
          onChange={(e) => setF({ ...f, about: e.target.value })}
          placeholder="जैसे: early riser, work from office, cooking पसंद है"
        />
      </Field>
      <Button onClick={save} loading={busy}>
        Save
      </Button>
    </div>
  );
}

function Matches({ hasProfile, paused }: { hasProfile: boolean; paused: boolean }) {
  const cache = useQueryClient();
  const q = useQuery({ queryKey: ['flatmate-matches'], queryFn: () => api<FlatmateMatch[]>('/flatmates/matches'), enabled: hasProfile && !paused });
  const connect = async (userId: string) => {
    try {
      await api(`/flatmates/connect/${userId}`, { method: 'POST', body: {} });
      toast.success('Request भेजी — accept होने पर number दिखेगा');
      await invalidateFlatmates(cache);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  if (!hasProfile) return <Empty icon={<Users className="size-6" />} title="पहले अपनी profile बनाएँ" />;
  if (paused) return <Empty icon={<Users className="size-6" />} title="Profile hidden" text="Check your profile visibility to resume finding matches." />;
  if (q.isLoading) return <LoadingArtwork className="h-48" />;
  if (q.isError) return <ApiErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <Empty icon={<Users className="size-6" />} title="अभी कोई match नहीं" text="इलाके या budget थोड़ा बढ़ाकर देखें।" />;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {q.data.map((m) => (
        <div key={m.id} className="card space-y-2 p-4 text-sm">
          <div className="flex items-center gap-3">
            <Avatar name={m.name} src={m.avatarUrl} size={44} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 font-semibold" data-no-i18n>
                {m.name}
                {m.verified && <BadgeCheck className="size-4 text-emerald-500" />}
              </p>
              <p className="text-xs text-muted">
                {m.lookingFor === 'ROOM' ? 'Room ढूँढ रहे' : 'Flatmate ढूँढ रहे'}
                {m.occupation ? ` · ${m.occupation}` : ''}
              </p>
            </div>
            <Badge tone="success">{m.score}%</Badge>
          </div>
          <p className="text-muted">
            {m.budgetMax ? `${formatINR(m.budgetMax)} तक · ` : ''}Food: {FOOD[m.food]}
            {m.officeHub ? ` · ${OFFICE_HUBS.find((h) => h.key === m.officeHub)?.name ?? ''}` : ''}
          </p>
          {!!m.reasons.length && (
            <div className="flex flex-wrap gap-1.5">
              {m.reasons.map((reason) => (
                <Badge key={reason}>{FLATMATE_MATCH_REASON_LABELS[reason]}</Badge>
              ))}
            </div>
          )}
          {m.moveInBy && <p className="text-xs text-muted">Move in by {m.moveInBy.slice(0, 10)}</p>}
          {m.about && (
            <p className="line-clamp-3" data-no-i18n>
              {m.about}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {m.connection ? (
              <Badge>{connectionLabel(m.connection.status, !m.connection.mine)}</Badge>
            ) : (
              <Button size="sm" onClick={() => connect(m.userId)}>
                Connect
              </Button>
            )}
            <SafetyActions memberId={m.userId} name={m.name} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Connections() {
  const q = useQuery({ queryKey: ['flatmate-connections'], queryFn: () => api<FlatmateConnection[]>('/flatmates/connections') });
  const respond = useApiMutation((b: { id: string; status: string }) => patch(`/flatmates/connections/${b.id}`, { status: b.status }), {
    success: 'Updated',
    invalidate: [['flatmate-connections'], ['flatmate-matches']],
  });
  if (q.isLoading) return <LoadingArtwork className="h-32" />;
  if (q.isError) return <ApiErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <Empty icon={<Users className="size-6" />} title="कोई request नहीं" />;
  return (
    <div className="space-y-3">
      {q.data.map((c) => (
        <div key={c.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <Avatar name={c.other.name} src={c.other.avatarUrl} size={40} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold" data-no-i18n>
              {c.other.name}
            </p>
            <p className="text-xs text-muted">
              {connectionLabel(c.status, c.incoming)}
              {c.message ? ` · “${c.message}”` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.other.phone && (
              <>
                <Button size="sm" variant="secondary" href={`tel:${c.other.phone}`}>
                  <Phone className="size-4" /> Call
                </Button>
                <Button size="sm" variant="whatsapp" href={whatsappLink(c.other.phone, 'नमस्ते, BrokerIQ flatmates से')} external>
                  <MessageCircle className="size-4" /> WhatsApp
                </Button>
              </>
            )}
            {c.incoming && c.status === 'PENDING' && (
              <>
                <Button size="sm" disabled={respond.isPending} onClick={() => respond.mutate({ id: c.id, status: 'ACCEPTED' })}>
                  Accept
                </Button>
                <Button size="sm" variant="ghost" disabled={respond.isPending} onClick={() => respond.mutate({ id: c.id, status: 'DECLINED' })}>
                  Decline
                </Button>
              </>
            )}
            <SafetyActions memberId={c.other.id} name={c.other.name} />
          </div>
        </div>
      ))}
    </div>
  );
}

const connectionLabel = (status: string, incoming: boolean) =>
  status === 'ACCEPTED' ? 'Connected' : status === 'DECLINED' ? 'Declined' : incoming ? 'Incoming request' : 'Request sent';

const invalidateFlatmates = (cache: ReturnType<typeof useQueryClient>) =>
  Promise.all(['flatmate-matches', 'flatmate-connections', 'flatmate-blocked'].map((key) => cache.invalidateQueries({ queryKey: [key] })));

function Blocked() {
  const cache = useQueryClient();
  const blocked = useQuery({ queryKey: ['flatmate-blocked'], queryFn: () => api<FlatmateBlockedPerson[]>('/flatmates/blocked') });
  const unblock = useApiMutation((id: string) => del('/flatmates/blocked/' + id), {
    success: 'Member unblocked',
    onSuccess: () => void invalidateFlatmates(cache),
  });
  if (blocked.isError) return <ApiErrorState error={blocked.error} onRetry={() => blocked.refetch()} />;
  if (blocked.isPending) return <LoadingArtwork className="h-32" />;
  if (!blocked.data.length) return <Empty title="No blocked members" />;
  return (
    <div className="space-y-3">
      {blocked.data.map((member) => (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4" key={member.id}>
          <span className="break-all" data-no-i18n>
            {member.name}
          </span>
          <Button variant="secondary" size="sm" disabled={unblock.isPending} onClick={() => unblock.mutate(member.id)}>
            Unblock
          </Button>
        </div>
      ))}
    </div>
  );
}

function SafetyActions({ memberId, name }: { memberId: string; name: string }) {
  const [dialog, setDialog] = useState<'block' | 'report' | null>(null);
  const [reason, setReason] = useState<FlatmateReportInput['reason']>('SPAM');
  const [details, setDetails] = useState('');
  const cache = useQueryClient();
  const action = useApiMutation(
    (kind: 'block' | 'report') =>
      kind === 'block' ? post('/flatmates/blocked/' + memberId, {}) : post('/flatmates/profiles/' + memberId + '/report', { reason, details }),
    {
      onSuccess: (_, kind) => {
        toast.success(kind === 'block' ? 'Member blocked' : 'Report sent');
        setDialog(null);
        setDetails('');
        void invalidateFlatmates(cache);
      },
    },
  );
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setDialog('report')}>
        <Flag className="size-4" /> Report
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setDialog('block')}>
        <ShieldOff className="size-4" /> Block
      </Button>
      <Dialog
        open={!!dialog}
        onOpenChange={(open) => !open && setDialog(null)}
        title={dialog === 'block' ? 'Block member' : 'Report profile'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button loading={action.isPending} onClick={() => dialog && action.mutate(dialog)}>
              {dialog === 'block' ? 'Block' : 'Send report'}
            </Button>
          </>
        }
      >
        {dialog === 'block' ? (
          <p className="text-sm">Blocking {name} hides the profile from your matches and removes contact access on both sides.</p>
        ) : (
          <div className="space-y-3">
            <Field label="Reason">
              <Select value={reason} onChange={(event) => setReason(event.target.value as FlatmateReportInput['reason'])}>
                <option value="SPAM">Spam</option>
                <option value="ABUSE">Abuse</option>
                <option value="FRAUD">Fraud</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field>
            <Field label="Details (optional)">
              <Textarea maxLength={300} rows={3} value={details} onChange={(event) => setDetails(event.target.value)} />
            </Field>
          </div>
        )}
      </Dialog>
    </>
  );
}
