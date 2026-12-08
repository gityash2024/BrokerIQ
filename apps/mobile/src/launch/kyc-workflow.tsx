import { CompactActionRail } from '@/components/compact-action-rail';
import { BellRing, Clock3, FileText, History, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  KYC_REMINDER_CHANNELS,
  KYC_CORRECTION_REASONS,
  type KycMemberWorkflowStatus,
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

export function NativeKycWorkflowActions({ members, member }: { members: Member[]; member: Member }) {
  const { user } = useAuth();
  const { c } = useTheme();
  const [panel, setPanel] = useState<string | null>(null);
  const allowed =
    !!user &&
    hasDelegatedAccess(user, 'kyc', 'view', 'approve') &&
    member.id !== user.id &&
    (user.role === 'SUPER_ADMIN' || member.role === 'BROKER_AGENT' || (user.role === 'BROKER_ADMIN' && member.role === 'SUB_BROKER_ADMIN'));
  const status = useQuery({
    queryKey: ['native-kyc-card-status', user?.id, member.id],
    queryFn: () => api<KycMemberWorkflowStatus>(base + '/status/' + member.id),
    enabled: allowed,
    refetchInterval: 15000,
  });
  if (!allowed) return null;
  const last = status.data?.lastReminder,
    schedule = status.data?.schedule;
  const needed = status.data?.reminderNeeded ?? !['PENDING', 'VERIFIED'].includes(member.kycStatus);
  const toggle = (next: string) => setPanel(panel === next ? null : next);
  return (
    <View style={{ gap: 8 }} accessibilityLabel={`KYC actions for ${member.name}`}>
      <Txt v="caption" color="muted">
        {last
          ? `Last reminder: ${formatUiDate(last.createdAt, { hour: '2-digit', minute: '2-digit' })} · ${last.status} · ${last.channels.join(', ')}`
          : status.isPending
            ? 'Loading reminder status…'
            : status.error
              ? 'Reminder status unavailable'
              : 'No reminder sent yet'}
      </Txt>
      {!!last?.message && (
        <Txt v="caption" color="muted">
          {last.message}
        </Txt>
      )}
      {last?.deliveries.map((item) => (
        <Txt key={item.channel} v="caption">
          {item.channel}: {item.status}
        </Txt>
      ))}
      <Txt v="caption" color="muted">
        {schedule
          ? `Automatic reminders: ${schedule.enabled ? KYC_REMINDER_FREQUENCIES.find((option) => option.value === schedule.frequency)?.label : 'Off'} (${schedule.source === 'MEMBER' ? 'this agent' : 'firm default'})`
          : status.error
            ? 'Automatic reminder status unavailable'
            : 'Loading automatic reminder status…'}
      </Txt>
      {!!schedule?.enabled && !!schedule.nextRunAt && (
        <Txt v="caption">
          Next run: {formatUiDate(schedule.nextRunAt, { hour: '2-digit', minute: '2-digit' })}
          {!needed ? ' · skipped while submitted/verified' : ''}
        </Txt>
      )}
      <CompactActionRail
        accessibilityLabel={`KYC actions for ${member.name}`}
        actions={[
          ...(needed
            ? [
                {
                  key: 'manual',
                  label: 'Remind',
                  accessibilityLabel: 'Send reminder',
                  icon: <BellRing size={18} color={c.brand} />,
                  onPress: () => toggle('manual'),
                },
              ]
            : []),
          {
            key: 'automatic',
            label: 'Auto',
            accessibilityLabel: 'Automatic reminder',
            icon: <Clock3 size={18} color={c.brand} />,
            onPress: () => toggle('automatic'),
          },
          {
            key: 'request',
            label: 'Documents',
            accessibilityLabel: 'Request documents',
            icon: <FileText size={18} color={c.brand} />,
            onPress: () => toggle('request'),
          },
          {
            key: 'history',
            label: 'History',
            accessibilityLabel: 'Review & reminder history',
            icon: <History size={18} color={c.brand} />,
            onPress: () => toggle('history'),
          },
          ...(panel
            ? [{ key: 'close', label: 'Close', accessibilityLabel: 'Close actions', icon: <X size={18} color={c.muted} />, onPress: () => setPanel(null) }]
            : []),
        ]}
      />
      {panel && (
        <View style={{ padding: 10, gap: 10, borderWidth: 1, borderRadius: 12, borderColor: '#d4d4dc' }}>
          <Txt v="bodyStrong">
            {member.name} ·{' '}
            {panel === 'request'
              ? 'Request documents'
              : panel === 'automatic'
                ? 'Automatic reminders'
                : panel === 'history'
                  ? 'Review & reminder history'
                  : 'Send reminder'}
          </Txt>
          <Content
            key={member.id + panel}
            members={members.filter(
              (target) =>
                target.id !== user.id &&
                (user.role === 'SUPER_ADMIN' || target.role === 'BROKER_AGENT' || (user.role === 'BROKER_ADMIN' && target.role === 'SUB_BROKER_ADMIN')),
            )}
            memberId={member.id}
            initialTab={panel === 'automatic' || panel === 'history' ? panel : 'manual'}
            initialMode={panel === 'request' ? 'REQUEST_DOCUMENTS' : 'REMIND'}
            onChanged={() => void status.refetch()}
          />
        </View>
      )}
    </View>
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
function Content({
  members,
  memberId,
  initialTab,
  initialMode,
  onChanged,
}: {
  members: Member[];
  memberId: string;
  initialTab: string;
  initialMode: 'REMIND' | 'REQUEST_DOCUMENTS';
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState(initialTab),
    [selected, setSelected] = useState<string[]>([memberId]);
  const [multiple, setMultiple] = useState(false);
  const [channels, setChannels] = useState<KycReminderChannel[]>(['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP']);
  const [mode, setMode] = useState<'REMIND' | 'REQUEST_DOCUMENTS'>(initialMode),
    [reason, setReason] = useState('');
  const [preview, setPreview] = useState<KycReminderPreview | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false);
  const [historyMember] = useState(memberId);
  const [reasonCode, setReasonCode] = useState('');
  const [scheduleScope, setScheduleScope] = useState('member');
  const scheduleEndpoint = base + '/schedule' + (scheduleScope === 'member' ? '/' + memberId : '');
  const schedule = useQuery({
    queryKey: ['native-kyc-workflow-schedule', user?.id, scheduleEndpoint],
    queryFn: () => api<KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean }>(scheduleEndpoint),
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
      setPreview(
        await api<KycReminderPreview>(base + '/preview', {
          method: 'POST',
          body: {
            memberIds: selected,
            channels,
            mode,
            reason: mode === 'REQUEST_DOCUMENTS' ? [reasonCode === 'Other' ? '' : reasonCode, reason].filter(Boolean).join(': ') : '',
          },
        }),
      );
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
      onChanged();
      toast.success(result.message);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      {tab === 'manual' && (
        <>
          <Txt v="caption" color="muted">
            Choose one or several members. Ordinary reminders skip submitted/verified KYC. Request documents if corrections or re-verification are needed.
          </Txt>
          <Button
            size="sm"
            variant="ghost"
            title={multiple ? 'Keep only this agent' : 'Choose more recipients'}
            onPress={() => {
              setMultiple(!multiple);
              setSelected([memberId]);
              reset();
            }}
          />
          {multiple && (
            <View>
              <Row gap={8}>
                <Button
                  size="sm"
                  title="Select all"
                  variant="ghost"
                  onPress={() => {
                    setSelected(members.map((member) => member.id));
                    reset();
                  }}
                />
                <Button
                  size="sm"
                  title="Clear"
                  variant="ghost"
                  onPress={() => {
                    setSelected([]);
                    reset();
                  }}
                />
              </Row>
              {members.map((member) => (
                <Toggle
                  key={member.id}
                  label={member.name}
                  checked={selected.includes(member.id)}
                  onPress={() => {
                    setSelected(selected.includes(member.id) ? selected.filter((id) => id !== member.id) : [...selected, member.id]);
                    reset();
                  }}
                />
              ))}
            </View>
          )}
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
              <ChoiceField
                label="Correction reason"
                value={reasonCode || null}
                choices={[...KYC_CORRECTION_REASONS]}
                emptyLabel="Choose reason"
                onChange={(value) => {
                  setReasonCode(value || '');
                  reset();
                }}
              />
              <Input
                label="Details / comment"
                multiline
                maxLength={430}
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
            disabled={
              busy ||
              !selected.length ||
              selected.length > 100 ||
              (mode === 'REQUEST_DOCUMENTS' && (!reasonCode || (reasonCode === 'Other' && reason.trim().length < 3)))
            }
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
      {tab === 'automatic' && (
        <>
          <ChoiceField
            label="Apply settings to"
            value={scheduleScope}
            choices={['member', 'firm']}
            labels={{ member: 'Only this agent', firm: 'Firm default for other agents' }}
            onChange={(value) => setScheduleScope(value || 'member')}
          />
          {schedule.data ? (
            <ScheduleForm
              key={scheduleEndpoint + JSON.stringify(schedule.data)}
              endpoint={scheduleEndpoint}
              memberOnly={scheduleScope === 'member'}
              value={schedule.data}
              onSaved={() => {
                void schedule.refetch();
                onChanged();
              }}
            />
          ) : (
            <Txt>{schedule.error ? errorMessage(schedule.error) : 'Loading schedule…'}</Txt>
          )}
        </>
      )}
      {tab === 'history' && (
        <>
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
function ScheduleForm({
  value,
  onSaved,
  endpoint,
  memberOnly,
}: {
  endpoint: string;
  memberOnly: boolean;
  value: KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean };
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<KycReminderSchedule>({ enabled: value.enabled, frequency: value.frequency, channels: value.channels }),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (!confirmed) return;
      await api(endpoint, { method: 'POST', body: draft });
      toast.success(
        draft.enabled ? (memberOnly ? 'Automatic reminders enabled for this agent.' : 'Firm default reminders enabled.') : 'Automatic reminders disabled.',
      );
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
      <Toggle
        label={`I confirm this change applies to ${memberOnly ? 'this agent only' : 'the firm default'}.`}
        checked={confirmed}
        onPress={() => setConfirmed(!confirmed)}
      />
      <Button title="Save reminder schedule" loading={busy} disabled={!value.canEdit || busy || !confirmed} onPress={() => void save()} />
      {!value.canEdit && <Txt v="caption">Only the firm Broker Admin can change automatic reminders.</Txt>}
    </View>
  );
}
