import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, MessageCircle, Phone, ShieldOff, Users } from 'lucide-react-native';
import {
  FLATMATE_MATCH_REASON_LABELS,
  OFFICE_HUBS,
  formatINR,
  whatsappLink,
  type FlatmateBlockedPerson,
  type FlatmateConnection,
  type FlatmateMatch,
  type FlatmateProfileDetails,
  type FlatmateReportInput,
  type FlatmateResponse,
  type LocalityListItem,
} from '@brokeriq/shared';
import { api, del, img, patch, post } from '@/lib/api';
import { useFlag } from '@/lib/config';
import { showError, useDebounced } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { Avatar, Badge, Button, Card, Chip, Empty, ErrorView, Header, Input, Loader, Row, Screen, SectionTitle, Segmented, Sheet, Txt } from '@/ui';

type Tab = 'matches' | 'requests' | 'profile' | 'blocked';
type Profile = FlatmateProfileDetails & { moderatedAt?: string | null };
const TABS: { value: Tab; label: string }[] = [
  { value: 'matches', label: 'Matches' },
  { value: 'requests', label: 'Requests' },
  { value: 'profile', label: 'My profile' },
  { value: 'blocked', label: 'Blocked' },
];
const REASONS: { value: FlatmateReportInput['reason']; label: string }[] = [
  { value: 'SPAM', label: 'Spam' },
  { value: 'ABUSE', label: 'Abuse' },
  { value: 'FRAUD', label: 'Fraud' },
  { value: 'OTHER', label: 'Other' },
];

export default function Flatmates() {
  const enabled = useFlag('flatmates');
  return enabled ? (
    <FlatmatesWorkspace />
  ) : (
    <Screen edges={['top', 'bottom']}>
      <Header title="Flatmates" />
      <Empty title="Flatmates is currently unavailable" />
    </Screen>
  );
}

function FlatmatesWorkspace() {
  const { c } = useTheme();
  const cache = useQueryClient();
  const [requestedTab, setTab] = useState<Tab | null>(null);
  const [safety, setSafety] = useState<{ id: string; name: string; kind: 'block' | 'report' } | null>(null);
  const profile = useQuery({ queryKey: ['flatmate-me'], queryFn: () => api<Profile | null>('/flatmates/me') });
  const tab = requestedTab ?? (profile.isSuccess && !profile.data ? 'profile' : 'matches');
  const visible = !!profile.data?.isActive && !profile.data.moderatedAt;
  const matches = useQuery({
    queryKey: ['flatmate-matches'],
    queryFn: () => api<FlatmateMatch[]>('/flatmates/matches'),
    enabled: visible && tab === 'matches',
  });
  const requests = useQuery({
    queryKey: ['flatmate-connections'],
    queryFn: () => api<FlatmateConnection[]>('/flatmates/connections'),
    enabled: tab === 'requests',
  });
  const blocked = useQuery({ queryKey: ['flatmate-blocked'], queryFn: () => api<FlatmateBlockedPerson[]>('/flatmates/blocked'), enabled: tab === 'blocked' });
  const refresh = () =>
    Promise.all(['flatmate-me', 'flatmate-matches', 'flatmate-connections', 'flatmate-blocked'].map((key) => cache.invalidateQueries({ queryKey: [key] })));
  const act = useMutation({
    mutationFn: (
      action:
        | { type: 'connect' | 'unblock' | 'block'; id: string }
        | { type: 'respond'; id: string; status: FlatmateResponse }
        | { type: 'report'; id: string; input: FlatmateReportInput },
    ) => {
      switch (action.type) {
        case 'connect':
          return post('/flatmates/connect/' + action.id);
        case 'respond':
          return patch('/flatmates/connections/' + action.id, { status: action.status });
        case 'block':
          return post('/flatmates/blocked/' + action.id);
        case 'unblock':
          return del('/flatmates/blocked/' + action.id);
        case 'report':
          return post('/flatmates/profiles/' + action.id + '/report', action.input);
      }
    },
    onSuccess: async (_, action) => {
      if (action.type === 'block' || action.type === 'report') setSafety(null);
      toast.success(
        { connect: 'Request sent', respond: 'Request updated', block: 'Member blocked', unblock: 'Member unblocked', report: 'Report sent' }[action.type],
      );
      await refresh();
    },
    onError: showError,
  });
  const safetyButtons = (id: string, name: string) => (
    <>
      <Button title="Report" size="sm" variant="ghost" icon={<Flag color={c.muted} size={15} />} onPress={() => setSafety({ id, name, kind: 'report' })} />
      <Button title="Block" size="sm" variant="ghost" icon={<ShieldOff color={c.muted} size={15} />} onPress={() => setSafety({ id, name, kind: 'block' })} />
    </>
  );

  return (
    <Screen
      edges={['top', 'bottom']}
      keyboard
      contentStyle={{ gap: 12 }}
      refreshing={profile.isRefetching || matches.isRefetching || requests.isRefetching || blocked.isRefetching}
      onRefresh={() => void refresh()}
    >
      <Header title="Flatmates" />
      <Segmented value={tab} onChange={setTab} options={TABS} />
      {profile.isError ? (
        <ErrorView error={profile.error} onRetry={() => profile.refetch()} />
      ) : profile.isPending ? (
        <Loader />
      ) : tab === 'profile' ? (
        <ProfileForm
          profile={profile.data}
          onSaved={(next) => {
            cache.setQueryData(['flatmate-me'], next);
            void refresh();
            setTab('matches');
          }}
        />
      ) : tab === 'matches' ? (
        !visible ? (
          <Empty
            title={profile.data ? 'Profile hidden' : 'Create a profile to find matches'}
            icon={<Users size={26} color={c.brand} />}
            action={<Button title="My profile" onPress={() => setTab('profile')} />}
          />
        ) : matches.isError ? (
          <ErrorView error={matches.error} onRetry={() => matches.refetch()} />
        ) : matches.isPending ? (
          <Loader />
        ) : !matches.data.length ? (
          <Empty title="No matches yet" text="Try adjusting your preferred areas or budget." icon={<Users size={26} color={c.brand} />} />
        ) : (
          matches.data.map((match) => (
            <Card key={match.id} style={{ padding: 14, gap: 10 }}>
              <Row gap={10}>
                <Avatar name={match.name} uri={img(match.avatarUrl)} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt v="title" translate={false}>
                    {match.name}
                  </Txt>
                  <Txt v="caption" color="muted">
                    {match.lookingFor === 'ROOM' ? 'Looking for a room' : 'Has a room'}
                    {match.verified ? ' · Verified' : ''}
                  </Txt>
                </View>
                <Badge label={match.score + '%'} color={c.success} />
              </Row>
              {(match.budgetMax != null || match.officeHub) && (
                <Txt v="caption" color="muted">
                  {[
                    match.budgetMax != null ? 'Up to ' + formatINR(match.budgetMax) + '/month' : '',
                    OFFICE_HUBS.find((hub) => hub.key === match.officeHub)?.name,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Txt>
              )}
              {match.moveInBy && (
                <Txt v="caption" color="muted">
                  Move in by {match.moveInBy.slice(0, 10)}
                </Txt>
              )}
              {!!match.reasons.length && (
                <Row wrap gap={5}>
                  {match.reasons.map((reason) => (
                    <Badge key={reason} label={FLATMATE_MATCH_REASON_LABELS[reason]} color={c.brand} />
                  ))}
                </Row>
              )}
              {match.about && (
                <Txt numberOfLines={3} translate={false}>
                  {match.about}
                </Txt>
              )}
              <Row wrap gap={6}>
                {match.connection ? (
                  <Badge label={connectionLabel(match.connection.status, !match.connection.mine)} color={c.brand} />
                ) : (
                  <Button title="Connect" size="sm" disabled={act.isPending} onPress={() => act.mutate({ type: 'connect', id: match.userId })} />
                )}
                {safetyButtons(match.userId, match.name)}
              </Row>
            </Card>
          ))
        )
      ) : tab === 'requests' ? (
        requests.isError ? (
          <ErrorView error={requests.error} onRetry={() => requests.refetch()} />
        ) : requests.isPending ? (
          <Loader />
        ) : !requests.data.length ? (
          <Empty title="No requests yet" text="Contact details become available once both people agree." />
        ) : (
          requests.data.map((request) => {
            const phone = request.other.phone;
            return (
              <Card key={request.id} style={{ padding: 14, gap: 8 }}>
                <Row gap={10}>
                  <Avatar name={request.other.name} uri={img(request.other.avatarUrl)} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt v="bodyStrong" translate={false}>
                      {request.other.name}
                    </Txt>
                    <Txt v="caption" color="muted">
                      {connectionLabel(request.status, request.incoming)}
                    </Txt>
                  </View>
                </Row>
                {request.message && (
                  <Txt v="small" translate={false}>
                    {request.message}
                  </Txt>
                )}
                <Row wrap gap={6}>
                  {request.incoming && request.status === 'PENDING' && (
                    <>
                      <Button
                        title="Accept"
                        size="sm"
                        disabled={act.isPending}
                        onPress={() => act.mutate({ type: 'respond', id: request.id, status: 'ACCEPTED' })}
                      />
                      <Button
                        title="Decline"
                        size="sm"
                        variant="secondary"
                        disabled={act.isPending}
                        onPress={() => act.mutate({ type: 'respond', id: request.id, status: 'DECLINED' })}
                      />
                    </>
                  )}
                  {phone && (
                    <>
                      <Button
                        title="Call"
                        size="sm"
                        variant="secondary"
                        icon={<Phone color={c.brand} size={15} />}
                        onPress={() => void Linking.openURL('tel:' + phone).catch(showError)}
                      />
                      <Button
                        title="WhatsApp"
                        size="sm"
                        variant="whatsapp"
                        icon={<MessageCircle color="#fff" size={15} />}
                        onPress={() => void Linking.openURL(whatsappLink(phone, 'Hello, we connected through BrokerIQ Flatmates.')).catch(showError)}
                      />
                    </>
                  )}
                  {safetyButtons(request.other.id, request.other.name)}
                </Row>
              </Card>
            );
          })
        )
      ) : blocked.isError ? (
        <ErrorView error={blocked.error} onRetry={() => blocked.refetch()} />
      ) : blocked.isPending ? (
        <Loader />
      ) : !blocked.data.length ? (
        <Empty title="No blocked members" />
      ) : (
        blocked.data.map((member) => (
          <Card key={member.id} style={{ padding: 12 }}>
            <Row gap={10} wrap>
              <Txt v="bodyStrong" style={{ flex: 1 }} translate={false}>
                {member.name}
              </Txt>
              <Button title="Unblock" size="sm" variant="secondary" disabled={act.isPending} onPress={() => act.mutate({ type: 'unblock', id: member.id })} />
            </Row>
          </Card>
        ))
      )}
      {safety && (
        <SafetySheet
          key={safety.kind + safety.id}
          target={safety}
          pending={act.isPending}
          onClose={() => setSafety(null)}
          onBlock={() => act.mutate({ type: 'block', id: safety.id })}
          onReport={(input) => act.mutate({ type: 'report', id: safety.id, input })}
        />
      )}
    </Screen>
  );
}

function connectionLabel(status: FlatmateConnection['status'], incoming: boolean) {
  if (status === 'ACCEPTED') return 'Connected';
  if (status === 'DECLINED') return 'Declined';
  return incoming ? 'Incoming request' : 'Request sent';
}

function SafetySheet({
  target,
  pending,
  onClose,
  onBlock,
  onReport,
}: {
  target: { name: string; kind: 'block' | 'report' };
  pending: boolean;
  onClose: () => void;
  onBlock: () => void;
  onReport: (input: FlatmateReportInput) => void;
}) {
  const [reason, setReason] = useState<FlatmateReportInput['reason']>('SPAM');
  const [details, setDetails] = useState('');
  const block = target.kind === 'block';
  return (
    <Sheet
      open
      onClose={onClose}
      title={block ? 'Block member' : 'Report profile'}
      footer={<Button title={block ? 'Block' : 'Send report'} loading={pending} onPress={block ? onBlock : () => onReport({ reason, details })} />}
    >
      {block ? (
        <Txt>Blocking {target.name} hides the profile from matches and removes contact access on both sides.</Txt>
      ) : (
        <View style={{ gap: 10 }}>
          <Row wrap>
            {REASONS.map((item) => (
              <Chip key={item.value} label={item.label} active={reason === item.value} onPress={() => setReason(item.value)} />
            ))}
          </Row>
          <Input label="Details (optional)" value={details} onChangeText={setDetails} maxLength={300} multiline />
        </View>
      )}
    </Sheet>
  );
}

const budgetInput = (value?: number | null) => (value != null ? String(value) : '');

function ProfileForm({ profile, onSaved }: { profile: Profile | null; onSaved: (next: Profile) => void }) {
  const [form, setForm] = useState({
    lookingFor: profile?.lookingFor ?? 'FLATMATE',
    gender: profile?.gender ?? 'MALE',
    prefGender: profile?.prefGender ?? 'ANY',
    budgetMin: budgetInput(profile?.budgetMin),
    budgetMax: budgetInput(profile?.budgetMax),
    localityIds: profile?.localityIds ?? [],
    officeHub: profile?.officeHub ?? '',
    food: profile?.food ?? 'ANY',
    smoking: profile?.smoking ?? false,
    drinking: profile?.drinking ?? false,
    pets: profile?.pets ?? false,
    moveInBy: profile?.moveInBy?.slice(0, 10) ?? '',
    occupation: profile?.occupation ?? '',
    about: profile?.about ?? '',
    isActive: profile?.isActive ?? true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const [locality, setLocality] = useState('');
  const search = useDebounced(locality.trim().toLowerCase());
  const localities = useQuery({
    queryKey: ['flatmate-localities'],
    queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }),
    staleTime: 600_000,
  });
  const save = useMutation({
    mutationFn: () =>
      post<Profile>('/flatmates/me', {
        ...form,
        age: profile?.age ?? null,
        budgetMin: form.budgetMin ? Number(form.budgetMin) : null,
        budgetMax: form.budgetMax ? Number(form.budgetMax) : null,
        officeHub: form.officeHub || null,
        moveInBy: form.moveInBy || null,
      }),
    onSuccess: (next) => {
      toast.success('Profile saved');
      onSaved(next);
    },
    onError: showError,
  });
  const choices = <K extends 'lookingFor' | 'gender' | 'prefGender' | 'food'>(
    title: string,
    field: K,
    options: { value: (typeof form)[K]; label: string }[],
  ) => (
    <View style={{ gap: 6 }}>
      <Txt v="bodyStrong">{title}</Txt>
      <Row wrap>
        {options.map((item) => (
          <Chip key={item.value} label={item.label} active={form[field] === item.value} onPress={() => set(field, item.value)} />
        ))}
      </Row>
    </View>
  );
  const preferredLocalities = (localities.data ?? [])
    .filter((item) => form.localityIds.includes(item.id) || item.name.toLowerCase().includes(search))
    .sort((a, b) => Number(form.localityIds.includes(b.id)) - Number(form.localityIds.includes(a.id)))
    .slice(0, 16);
  return (
    <>
      <Card style={{ padding: 14, gap: 12 }}>
        <SectionTitle title="Room and budget" />
        {choices('Looking for', 'lookingFor', [
          { value: 'FLATMATE', label: 'Flatmate' },
          { value: 'ROOM', label: 'Room' },
        ])}
        {choices('Your gender', 'gender', [
          { value: 'MALE', label: 'Male' },
          { value: 'FEMALE', label: 'Female' },
          { value: 'OTHER', label: 'Other' },
        ])}
        {choices('Preferred flatmate', 'prefGender', [
          { value: 'ANY', label: 'Any' },
          { value: 'MALE', label: 'Male' },
          { value: 'FEMALE', label: 'Female' },
        ])}
        <Input label="Minimum budget (₹/month)" budget value={form.budgetMin} onChangeText={(value) => set('budgetMin', value.replace(/\D/g, ''))} />
        <Input label="Maximum budget (₹/month)" budget value={form.budgetMax} onChangeText={(value) => set('budgetMax', value.replace(/\D/g, ''))} />
        <Input label="Move-in date" dateMode="date" value={form.moveInBy} onChangeText={(value) => set('moveInBy', value)} />
        <Input label="Preferred areas" placeholder="Search areas" value={locality} onChangeText={setLocality} />
        {localities.isError ? (
          <ErrorView error={localities.error} onRetry={() => localities.refetch()} />
        ) : (
          <Row wrap>
            {preferredLocalities.map((item) => (
              <Chip
                key={item.id}
                label={item.name}
                active={form.localityIds.includes(item.id)}
                onPress={() =>
                  set(
                    'localityIds',
                    form.localityIds.includes(item.id) ? form.localityIds.filter((id) => id !== item.id) : [...form.localityIds, item.id].slice(0, 10),
                  )
                }
              />
            ))}
          </Row>
        )}
        <Txt v="caption" color="muted">
          {form.localityIds.length}/10 areas selected
        </Txt>
        <Txt v="bodyStrong">Office hub</Txt>
        <Row wrap>
          {OFFICE_HUBS.map((hub) => (
            <Chip
              key={hub.key}
              label={hub.name}
              active={form.officeHub === hub.key}
              onPress={() => set('officeHub', form.officeHub === hub.key ? '' : hub.key)}
            />
          ))}
        </Row>
      </Card>
      <Card style={{ padding: 14, gap: 12 }}>
        <SectionTitle title="Household preferences" />
        {choices('Food', 'food', [
          { value: 'ANY', label: 'Any' },
          { value: 'VEG', label: 'Veg' },
          { value: 'NONVEG', label: 'Non-veg' },
        ])}
        <Row wrap>
          <Chip label="Smoking" active={form.smoking} onPress={() => set('smoking', !form.smoking)} />
          <Chip label="Drinking" active={form.drinking} onPress={() => set('drinking', !form.drinking)} />
          <Chip label="Pets" active={form.pets} onPress={() => set('pets', !form.pets)} />
        </Row>
        <Input label="Occupation" maxLength={60} value={form.occupation} onChangeText={(value) => set('occupation', value)} />
        <Input label="About you" maxLength={600} value={form.about} onChangeText={(value) => set('about', value)} multiline />
        <Segmented
          value={form.isActive ? 'visible' : 'paused'}
          onChange={(value) => set('isActive', value === 'visible')}
          options={[
            { value: 'visible', label: 'Visible' },
            { value: 'paused', label: 'Paused' },
          ]}
        />
        {profile?.moderatedAt && (
          <Txt v="caption" color="muted">
            Your profile is hidden by moderation.
          </Txt>
        )}
      </Card>
      <Button title="Save profile" loading={save.isPending} onPress={() => save.mutate()} />
    </>
  );
}
