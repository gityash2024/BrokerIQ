'use client';
import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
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
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from 'sonner';
type Member = { id: string; name: string; role: string; kycStatus: string };
const base = '/broker/team/agent-kyc/workflow';

export function KycWorkflowActions({ members, selectedIds = [], member }: { members: Member[]; selectedIds?: string[]; member?: Member }) {
  const { user } = useAuth();
  const [panel, setPanel] = useState<string | null>(null);
  const permitted = !!user && hasDelegatedAccess(user, 'kyc', 'view', 'approve');
  const eligible = members.filter(
    (target) =>
      target.id !== user?.id &&
      (user?.role === 'SUPER_ADMIN' || target.role === 'BROKER_AGENT' || (user?.role === 'BROKER_ADMIN' && target.role === 'SUB_BROKER_ADMIN')),
  );
  const allowed = permitted && (!member || eligible.some((target) => target.id === member.id));
  const status = useQuery({
    queryKey: ['kyc-card-status', user?.id, member?.id],
    queryFn: () => api<KycMemberWorkflowStatus>(base + '/status/' + member!.id),
    enabled: allowed && !!member,
    refetchInterval: 15000,
  });
  if (!allowed || (!member && !selectedIds.length)) return null;
  const last = status.data?.lastReminder;
  const delivery = last?.deliveries ?? [];
  const schedule = status.data?.schedule;
  const needsReminder = status.data?.reminderNeeded ?? !['VERIFIED', 'PENDING'].includes(member?.kycStatus || '');
  const toggle = (next: string) => setPanel(panel === next ? null : next);
  return (
    <section className="space-y-3" aria-label={member ? `KYC actions for ${member.name}` : 'Selected member KYC actions'}>
      {member && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-live="polite">
          <span>
            {last
              ? `Last reminder: ${formatUiDate(last.createdAt, { hour: '2-digit', minute: '2-digit' })} · ${last.status || 'Saved'} · ${last.channels.join(', ') || ''}`
              : status.isPending
                ? 'Loading reminder status…'
                : status.error
                  ? 'Reminder status unavailable'
                  : 'No reminder sent yet'}
          </span>
          {last?.message && <span>{last.message}</span>}
          {delivery.map((item) => (
            <span key={item.channel}>
              {item.channel}: {item.status}
            </span>
          ))}
          <span>
            {schedule
              ? `Automatic reminders: ${schedule.enabled ? KYC_REMINDER_FREQUENCIES.find((option) => option.value === schedule.frequency)?.label : 'Off'} (${schedule.source === 'MEMBER' ? 'this agent' : 'firm default'})`
              : status.error
                ? 'Automatic reminder status unavailable'
                : 'Loading automatic reminder status…'}
          </span>
          {schedule?.enabled && schedule.nextRunAt && (
            <span>
              Next run: {formatUiDate(schedule.nextRunAt, { hour: '2-digit', minute: '2-digit' })}
              {!needsReminder ? ' · skipped while KYC is submitted/verified' : ''}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(!member || needsReminder) && (
          <Button type="button" size="sm" variant="secondary" onClick={() => toggle('manual')}>
            {member ? 'Send reminder' : `Remind selected (${selectedIds.length})`}
          </Button>
        )}
        {member && (
          <>
            <Button type="button" size="sm" variant="secondary" onClick={() => toggle('automatic')}>
              Automatic reminder
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => toggle('request')}>
              Request documents
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => toggle('history')}>
              Review & reminder history
            </Button>
          </>
        )}
        {panel && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setPanel(null)}>
            Close actions
          </Button>
        )}
      </div>
      {panel && (
        <div className="rounded-xl border border-line bg-surface-2/30 p-3">
          <p className="mb-3 text-sm font-semibold">
            {member?.name || 'Selected members'} ·{' '}
            {panel === 'request'
              ? 'Request documents'
              : panel === 'automatic'
                ? 'Automatic reminders'
                : panel === 'history'
                  ? 'Review & reminder history'
                  : 'Send reminder'}
          </p>
          <KycWorkflowContent
            key={(member?.id || 'bulk') + panel}
            members={member ? [member] : eligible}
            selectedIds={member ? [member.id] : selectedIds}
            initialTab={panel === 'automatic' || panel === 'history' ? panel : 'manual'}
            initialMode={panel === 'request' ? 'REQUEST_DOCUMENTS' : 'REMIND'}
            focused={!!member}
            memberId={member?.id}
            onChanged={() => {
              void status.refetch();
            }}
          />
        </div>
      )}
    </section>
  );
}

function Channels({ value, onChange }: { value: KycReminderChannel[]; onChange: (next: KycReminderChannel[]) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-3">
      <legend className="mb-2 text-sm font-semibold">Notification channels</legend>
      {KYC_REMINDER_CHANNELS.map((channel) => (
        <label key={channel.value} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={value.includes(channel.value)}
            disabled={channel.value === 'IN_APP'}
            onChange={() => onChange(value.includes(channel.value) ? value.filter((item) => item !== channel.value) : [...value, channel.value])}
          />
          {channel.label}
        </label>
      ))}
    </fieldset>
  );
}
function KycWorkflowContent({
  members,
  selectedIds,
  initialTab = 'manual',
  initialMode = 'REMIND',
  focused = false,
  onChanged,
  memberId,
}: {
  members: Member[];
  selectedIds: string[];
  initialTab?: string;
  initialMode?: 'REMIND' | 'REQUEST_DOCUMENTS';
  focused?: boolean;
  onChanged?: () => void;
  memberId?: string;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState(initialTab);
  const [selected, setSelected] = useState(selectedIds.filter((id) => members.some((member) => member.id === id)));
  const [channels, setChannels] = useState<KycReminderChannel[]>(['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP']);
  const [mode, setMode] = useState<'REMIND' | 'REQUEST_DOCUMENTS'>(initialMode);
  const [reason, setReason] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [scheduleScope, setScheduleScope] = useState(memberId ? 'member' : 'firm');
  const scheduleEndpoint = base + '/schedule' + (scheduleScope === 'member' && memberId ? '/' + memberId : '');
  const [preview, setPreview] = useState<KycReminderPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false);
  const [historyMember, setHistoryMember] = useState(selected[0] || members[0]?.id || '');
  const schedule = useQuery({
    queryKey: ['kyc-workflow-schedule', user?.id, scheduleEndpoint],
    queryFn: () => api<KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean }>(scheduleEndpoint),
    enabled: tab === 'automatic',
  });
  const history = useInfiniteQuery({
    queryKey: ['kyc-workflow-history', user?.id, historyMember],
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
      onChanged?.();
      toast.success(result.message);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      {!focused && (
        <div className="flex flex-wrap gap-2">
          {[
            ['manual', 'Manual'],
            ['automatic', 'Automatic'],
            ['history', 'History'],
          ].map(([key, label]) => (
            <Button key={key} type="button" size="sm" variant={tab === key ? 'primary' : 'secondary'} onClick={() => setTab(key)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      {tab === 'manual' && (
        <>
          <p className="text-xs text-muted">
            Choose one or several team members. Already submitted/verified KYC is skipped for ordinary reminders. Request documents when corrections or
            re-verification are needed.
          </p>
          {!focused && (
            <>
              <div className="flex gap-3 text-sm">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelected(members.map((member) => member.id));
                    reset();
                  }}
                >
                  Select all
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelected([]);
                    reset();
                  }}
                >
                  Clear
                </button>
                <span>{selected.length} selected</span>
              </div>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-line p-3">
                {members.map((member) => (
                  <label key={member.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={selected.includes(member.id)}
                      onChange={() => {
                        setSelected(selected.includes(member.id) ? selected.filter((id) => id !== member.id) : [...selected, member.id]);
                        reset();
                      }}
                    />
                    <span>
                      {member.name} · {member.kycStatus}
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
          <label className="block text-sm">
            Action
            <select
              className="mt-1 w-full rounded-xl border border-line bg-surface p-3"
              value={mode}
              disabled={busy}
              onChange={(event) => {
                setMode(event.target.value as typeof mode);
                reset();
              }}
            >
              <option value="REMIND">Remind to complete KYC</option>
              <option value="REQUEST_DOCUMENTS">Request documents again / corrections</option>
            </select>
          </label>
          {mode === 'REQUEST_DOCUMENTS' && (
            <label className="block text-sm">
              Correction reason
              <select
                aria-label="Correction reason"
                value={reasonCode}
                disabled={busy}
                onChange={(event) => {
                  setReasonCode(event.target.value);
                  reset();
                }}
                className="my-2 w-full rounded-xl border border-line bg-surface p-3"
              >
                <option value="">Choose reason</option>
                {KYC_CORRECTION_REASONS.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
              Details / comment
              <textarea
                value={reason}
                maxLength={430}
                disabled={busy}
                onChange={(event) => {
                  setReason(event.target.value);
                  reset();
                }}
                className="mt-1 min-h-24 w-full rounded-xl border border-line bg-surface p-3"
              />
              <span className="text-xs text-muted">
                The reason appears inside BrokerIQ. External messages contain a private sign-in link, without document numbers or files. Existing status remains
                until a new submission.
              </span>
            </label>
          )}
          <Channels
            value={channels}
            onChange={(value) => {
              if (!busy) {
                setChannels(value);
                reset();
              }
            }}
          />
          {selected.length > 100 && (
            <p role="alert" className="text-sm">
              Choose up to 100 members per preview.
            </p>
          )}
          <Button
            type="button"
            disabled={
              busy ||
              !selected.length ||
              selected.length > 100 ||
              (mode === 'REQUEST_DOCUMENTS' && (!reasonCode || (reasonCode === 'Other' && reason.trim().length < 3)))
            }
            loading={busy}
            onClick={() => void prepare()}
          >
            Preview reminders
          </Button>
          {preview && (
            <div className="space-y-3 rounded-xl border border-line p-3">
              <p className="whitespace-pre-line text-sm">{preview.message}</p>
              {preview.recipients.map((member) => (
                <div key={member.id} className="space-y-1 border-t border-line pt-2 text-xs">
                  <p className="font-semibold">
                    {member.name} · {member.status}
                  </p>
                  {member.explanation && <p>{member.explanation}</p>}
                  {member.channels.map((channel) => (
                    <p key={channel.channel}>
                      {channel.channel}: {channel.ready ? 'Ready' : channel.reason || 'Skipped'}{' '}
                      {channel.settingsPath && (
                        <a href={channel.settingsPath} className="underline">
                          Settings
                        </a>
                      )}
                    </p>
                  ))}
                </div>
              ))}
              <p className="text-xs text-muted">Only ready channels will be queued. Failed or uncertain external deliveries are not replayed automatically.</p>
              <Button
                type="button"
                loading={busy}
                disabled={busy || confirmed || !preview.recipients.some((member) => member.channels.some((channel) => channel.ready))}
                onClick={() => void send()}
              >
                {confirmed ? 'Confirmed — check history' : 'Confirm & send ready channels'}
              </Button>
            </div>
          )}
        </>
      )}
      {tab === 'automatic' && (
        <>
          {memberId && (
            <label className="block text-sm">
              Apply settings to
              <select
                aria-label="Apply reminder settings to"
                value={scheduleScope}
                onChange={(event) => setScheduleScope(event.target.value)}
                className="my-2 w-full rounded-xl border border-line bg-surface p-3"
              >
                <option value="member">Only this agent</option>
                <option value="firm">Firm default for other agents</option>
              </select>
            </label>
          )}
          {schedule.data ? (
            <ScheduleForm
              key={scheduleEndpoint + JSON.stringify(schedule.data)}
              endpoint={scheduleEndpoint}
              memberOnly={scheduleScope === 'member'}
              value={schedule.data}
              onSaved={() => {
                void schedule.refetch();
                onChanged?.();
              }}
            />
          ) : (
            <p className="text-sm">{schedule.error ? errorMessage(schedule.error) : 'Loading schedule…'}</p>
          )}
        </>
      )}
      {tab === 'history' && (
        <>
          {!focused && (
            <label className="block text-sm">
              Team member
              <select
                value={historyMember}
                onChange={(event) => setHistoryMember(event.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-surface p-3"
              >
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {history.error ? (
            <p role="alert">{errorMessage(history.error)}</p>
          ) : historyItems.length ? (
            historyItems.map((item) => (
              <div key={item.id} className="space-y-1 rounded-xl border border-line p-3 text-xs">
                <p className="font-semibold">
                  {item.action.replace(/^kyc\./, '').replaceAll('.', ' ')} · {item.status || ''} {item.channel || ''}
                </p>
                <p>
                  {formatUiDate(item.createdAt, { hour: '2-digit', minute: '2-digit' })} · {item.actorName}
                </p>
                {item.reason && <p>{item.reason}</p>}
                {item.message && <p>{item.message}</p>}
              </div>
            ))
          ) : (
            <p className="text-sm">{history.isPending ? 'Loading history…' : 'No review or reminder history yet.'}</p>
          )}
          {history.hasNextPage && (
            <Button type="button" variant="secondary" size="sm" loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
              Load older history
            </Button>
          )}
        </>
      )}
    </div>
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
  const [draft, setDraft] = useState<KycReminderSchedule>({ enabled: value.enabled, frequency: value.frequency, channels: value.channels });
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (!confirmed) return;
      await api(endpoint, { method: 'POST', body: draft });
      toast.success(
        draft.enabled
          ? memberOnly
            ? 'Automatic KYC reminders enabled for this agent.'
            : 'Firm default reminders enabled.'
          : 'Automatic KYC reminders disabled.',
      );
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">
        Automatic reminders target active team members with incomplete/rejected KYC or an outstanding document request. Submitted KYC awaiting review and
        completed KYC are skipped. No document files or numbers are sent. External channels use existing integrations and the WhatsApp reply window.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          disabled={!value.canEdit || busy}
          onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
        />
        Enable automatic reminders
      </label>
      <label className="block text-sm">
        Frequency
        <select
          value={draft.frequency}
          disabled={!value.canEdit || busy}
          onChange={(event) => setDraft({ ...draft, frequency: event.target.value as KycReminderSchedule['frequency'] })}
          className="mt-1 w-full rounded-xl border border-line bg-surface p-3"
        >
          {KYC_REMINDER_FREQUENCIES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <Channels
        value={draft.channels}
        onChange={(channels) => {
          if (value.canEdit && !busy) setDraft({ ...draft, channels });
        }}
      />
      <p className="text-xs text-muted">
        {value.nextRunAt ? `Next run: ${formatUiDate(value.nextRunAt, { hour: '2-digit', minute: '2-digit' })}` : 'Automatic reminders are currently off.'}{' '}
        Saving an enabled schedule starts its first run after the chosen interval.
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I confirm this change applies to{' '}
        {memberOnly ? 'this agent only' : 'the firm default'}.
      </label>
      <Button type="button" loading={busy} disabled={!value.canEdit || busy || !confirmed} onClick={() => void save()}>
        Save reminder schedule
      </Button>
      {!value.canEdit && <p className="text-xs">Only the firm Broker Admin can change automatic reminders.</p>}
    </div>
  );
}
