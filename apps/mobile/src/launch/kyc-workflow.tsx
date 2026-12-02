import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  KYC_REMINDER_CHANNELS,
  KYC_REMINDER_FREQUENCIES,
  formatUiDate,
  hasDelegatedAccess,
  type KycReminderChannel,
  type KycReminderPreview,
  type KycReminderSchedule,
  type KycWorkflowHistory,
} from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { api, errorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button, Input, Row, Sheet, Txt } from '@/ui';
import { ChoiceField } from './form';
type Member = { id: string; name: string; role: string; kycStatus: string };
const base = '/broker/team/agent-kyc/workflow';

export function NativeKycWorkflowActions({ members }: { members: Member[] }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || !hasDelegatedAccess(user, 'kyc', 'view', 'approve')) return null;
  const eligible = members.filter(
    (member) =>
      member.id !== user.id &&
      (user.role === 'SUPER_ADMIN' || member.role === 'BROKER_AGENT' || (user.role === 'BROKER_ADMIN' && member.role === 'SUB_BROKER_ADMIN')),
  );
  return (
    <>
      <Button size="sm" variant="secondary" title="Reminders & document requests" onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="KYC actions" full>
        {open && <Content key={user.id} members={eligible} />}
      </Sheet>
    </>
  );
}
function Toggle({ label, checked, disabled = false, onPress }: { label: string; checked: boolean; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ flexDirection: 'row', gap: 9, alignItems: 'center', minHeight: 42 }}
    >
      <Txt style={{ color: checked ? c.brand : c.muted }}>{checked ? '☑' : '☐'}</Txt>
      <Txt v="small" style={{ flexShrink: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}
function Channels({ value, onChange, disabled = false }: { value: KycReminderChannel[]; onChange: (next: KycReminderChannel[]) => void; disabled?: boolean }) {
  return (
    <View>
      <Txt v="bodyStrong">Notification channels</Txt>
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        {KYC_REMINDER_CHANNELS.map((channel) => (
          <Toggle
            key={channel.value}
            label={channel.label}
            checked={value.includes(channel.value)}
            disabled={disabled || channel.value === 'IN_APP'}
            onPress={() => onChange(value.includes(channel.value) ? value.filter((item) => item !== channel.value) : [...value, channel.value])}
          />
        ))}
      </View>
    </View>
  );
}
function Content({ members }: { members: Member[] }) {
  const { user } = useAuth();
  const [tab, setTab] = useState('manual'),
    [selected, setSelected] = useState<string[]>([]);
  const [channels, setChannels] = useState<KycReminderChannel[]>(['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP']);
  const [mode, setMode] = useState<'REMIND' | 'REQUEST_DOCUMENTS'>('REMIND'),
    [reason, setReason] = useState('');
  const [preview, setPreview] = useState<KycReminderPreview | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false);
  const [historyMember, setHistoryMember] = useState(members[0]?.id || '');
  const schedule = useQuery({
    queryKey: ['native-kyc-workflow-schedule', user?.id],
    queryFn: () => api<KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean }>(base + '/schedule'),
    enabled: tab === 'automatic',
  });
  const history = useInfiniteQuery({
    queryKey: ['native-kyc-workflow-history', user?.id, historyMember],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api<KycWorkflowHistory>(base + '/history/' + historyMember + (pageParam ? '?cursor=' + encodeURIComponent(pageParam) : '')),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: tab === 'history' && !!historyMember,
    refetchInterval: tab === 'history' ? 5000 : false,
  });
  const historyItems = history.data?.pages.flatMap((page) => page.items) ?? [];
  const reset = () => {
    setPreview(null);
    setConfirmed(false);
  };
  async function prepare() {
    setBusy(true);
    try {
      setPreview(await api<KycReminderPreview>(base + '/preview', { method: 'POST', body: { memberIds: selected, channels, mode, reason } }));
      setConfirmed(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (!preview || busy || confirmed) return;
    setBusy(true);
    try {
      const result = await api<{ message: string }>(base + '/confirm', { method: 'POST', body: { previewId: preview.id } });
      setConfirmed(true);
      toast.success(result.message);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <Row gap={6} style={{ flexWrap: 'wrap' }}>
        {[
          ['manual', 'Manual'],
          ['automatic', 'Automatic'],
          ['history', 'History'],
        ].map(([key, label]) => (
          <Button key={key} size="sm" variant={tab === key ? 'primary' : 'secondary'} title={label} onPress={() => setTab(key)} />
        ))}
      </Row>
      {tab === 'manual' && (
        <>
          <Txt v="caption" color="muted">
            Choose one or several members. Ordinary reminders skip submitted/verified KYC. Request documents if corrections or re-verification are needed.
          </Txt>
          <Row gap={8}>
            <Button
              size="sm"
              variant="ghost"
              title="Select all"
              disabled={busy}
              onPress={() => {
                setSelected(members.map((member) => member.id));
                reset();
              }}
            />
            <Button
              size="sm"
              variant="ghost"
              title="Clear"
              disabled={busy}
              onPress={() => {
                setSelected([]);
                reset();
              }}
            />
            <Txt v="caption">{selected.length} selected</Txt>
          </Row>
          <View>
            {members.map((member) => (
              <Toggle
                key={member.id}
                label={`${member.name} · ${member.kycStatus}`}
                checked={selected.includes(member.id)}
                disabled={busy}
                onPress={() => {
                  setSelected(selected.includes(member.id) ? selected.filter((id) => id !== member.id) : [...selected, member.id]);
                  reset();
                }}
              />
            ))}
          </View>
          <ChoiceField
            label="Action"
            value={mode}
            choices={['REMIND', 'REQUEST_DOCUMENTS']}
            labels={{ REMIND: 'Remind to complete KYC', REQUEST_DOCUMENTS: 'Request documents again / corrections' }}
            onChange={(value) => {
              if (!busy) {
                setMode(value === 'REQUEST_DOCUMENTS' ? value : 'REMIND');
                reset();
              }
            }}
          />
          {mode === 'REQUEST_DOCUMENTS' && (
            <>
              <Input
                label="Documents/corrections needed"
                multiline
                maxLength={500}
                editable={!busy}
                value={reason}
                onChangeText={(value) => {
                  setReason(value);
                  reset();
                }}
              />
              <Txt v="caption" color="muted">
                The reason appears inside BrokerIQ. External reminders contain no document numbers or files. Existing status stays until a new submission.
              </Txt>
            </>
          )}
          <Channels
            value={channels}
            disabled={busy}
            onChange={(value) => {
              setChannels(value);
              reset();
            }}
          />
          {selected.length > 100 && <Txt color="danger">Choose up to 100 members per preview.</Txt>}
          <Button
            title="Preview reminders"
            loading={busy}
            disabled={busy || !selected.length || selected.length > 100 || (mode === 'REQUEST_DOCUMENTS' && reason.trim().length < 3)}
            onPress={() => void prepare()}
          />
          {preview && (
            <View style={{ gap: 12 }}>
              <Txt v="small">{preview.message}</Txt>
              {preview.recipients.map((member) => (
                <View key={member.id} style={{ gap: 4 }}>
                  <Txt v="bodyStrong">
                    {member.name} · {member.status}
                  </Txt>
                  {!!member.explanation && <Txt v="caption">{member.explanation}</Txt>}
                  {member.channels.map((channel) => (
                    <View key={channel.channel}>
                      <Txt v="caption">
                        {channel.channel}: {channel.ready ? 'Ready' : channel.reason || 'Skipped'}
                      </Txt>
                      {channel.settingsPath?.startsWith('/broker') && (
                        <Button size="sm" variant="ghost" title="Open connectors" onPress={() => router.push('/connectors')} />
                      )}
                      {channel.settingsPath?.startsWith('/admin') && (
                        <Txt v="caption" color="muted">
                          Super Admin → Settings → Email integration
                        </Txt>
                      )}
                    </View>
                  ))}
                </View>
              ))}
              <Txt v="caption" color="muted">
                Only ready channels are queued. Failed/uncertain external sends are not replayed automatically.
              </Txt>
              <Button
                loading={busy}
                disabled={busy || confirmed || !preview.recipients.some((member) => member.channels.some((channel) => channel.ready))}
                title={confirmed ? 'Confirmed — check history' : 'Confirm & send ready channels'}
                onPress={() => void send()}
              />
            </View>
          )}
        </>
      )}
      {tab === 'automatic' &&
        (schedule.data ? (
          <ScheduleForm key={JSON.stringify(schedule.data)} value={schedule.data} onSaved={() => void schedule.refetch()} />
        ) : (
          <Txt>{schedule.error ? errorMessage(schedule.error) : 'Loading schedule…'}</Txt>
        ))}
      {tab === 'history' && (
        <>
          <ChoiceField
            label="Team member"
            value={historyMember}
            choices={members.map((member) => member.id)}
            labels={Object.fromEntries(members.map((member) => [member.id, member.name]))}
            onChange={(id) => setHistoryMember(id || members[0]?.id || '')}
          />
          {history.error ? (
            <Txt color="danger">{errorMessage(history.error)}</Txt>
          ) : historyItems.length ? (
            historyItems.map((item) => (
              <View key={item.id} style={{ gap: 5, paddingVertical: 9 }}>
                <Txt v="bodyStrong">
                  {item.action.replace(/^kyc\./, '').replaceAll('.', ' ')} · {item.status || ''} {item.channel || ''}
                </Txt>
                <Txt v="caption" color="muted">
                  {formatUiDate(item.createdAt, { hour: '2-digit', minute: '2-digit' })} · {item.actorName}
                </Txt>
                {!!item.reason && <Txt v="small">{item.reason}</Txt>}
                {!!item.message && <Txt v="caption">{item.message}</Txt>}
              </View>
            ))
          ) : (
            <Txt v="caption">{history.isPending ? 'Loading history…' : 'No review or reminder history yet.'}</Txt>
          )}
          {history.hasNextPage && (
            <Button
              size="sm"
              variant="secondary"
              loading={history.isFetchingNextPage}
              title="Load older history"
              onPress={() => void history.fetchNextPage()}
            />
          )}
        </>
      )}
    </View>
  );
}
function ScheduleForm({ value, onSaved }: { value: KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean }; onSaved: () => void }) {
  const [draft, setDraft] = useState<KycReminderSchedule>({ enabled: value.enabled, frequency: value.frequency, channels: value.channels }),
    [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(base + '/schedule', { method: 'POST', body: draft });
      toast.success(draft.enabled ? 'Automatic KYC reminders enabled for this firm.' : 'Automatic reminders disabled.');
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <Txt v="caption" color="muted">
        Targets active team members with incomplete/rejected KYC or an outstanding document request. Submitted KYC awaiting review and verified KYC are skipped.
        Messages contain no document numbers or files. Existing provider restrictions remain.
      </Txt>
      <Toggle
        label="Enable automatic reminders"
        checked={draft.enabled}
        disabled={!value.canEdit || busy}
        onPress={() => setDraft({ ...draft, enabled: !draft.enabled })}
      />
      <ChoiceField
        access={value.canEdit && !busy}
        label="Frequency"
        value={draft.frequency}
        choices={KYC_REMINDER_FREQUENCIES.map((option) => option.value)}
        labels={Object.fromEntries(KYC_REMINDER_FREQUENCIES.map((option) => [option.value, option.label]))}
        onChange={(value) => setDraft({ ...draft, frequency: (value || 'WEEKLY') as KycReminderSchedule['frequency'] })}
      />
      <Channels value={draft.channels} disabled={!value.canEdit || busy} onChange={(channels) => setDraft({ ...draft, channels })} />
      <Txt v="caption" color="muted">
        {value.nextRunAt ? `Next run: ${formatUiDate(value.nextRunAt, { hour: '2-digit', minute: '2-digit' })}` : 'Automatic reminders are currently off.'}{' '}
        Saving an enabled schedule starts the first run after the selected interval.
      </Txt>
      <Button title="Save reminder schedule" loading={busy} disabled={!value.canEdit || busy} onPress={() => void save()} />
      {!value.canEdit && <Txt v="caption">Only the firm Broker Admin can change automatic reminders.</Txt>}
    </View>
  );
}
