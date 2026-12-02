'use client';
import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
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
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from 'sonner';
type Member = { id: string; name: string; role: string; kycStatus: string };
const base = '/broker/team/agent-kyc/workflow';

export function KycWorkflowActions({ members, selectedIds = [] }: { members: Member[]; selectedIds?: string[] }) {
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
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Reminders & document requests
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="KYC actions" size="lg">
        {open && <KycWorkflowContent key={user.id} members={eligible} selectedIds={selectedIds} />}
      </Dialog>
    </>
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
function KycWorkflowContent({ members, selectedIds }: { members: Member[]; selectedIds: string[] }) {
  const { user } = useAuth();
  const [tab, setTab] = useState('manual');
  const [selected, setSelected] = useState(selectedIds.filter((id) => members.some((member) => member.id === id)));
  const [channels, setChannels] = useState<KycReminderChannel[]>(['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP']);
  const [mode, setMode] = useState<'REMIND' | 'REQUEST_DOCUMENTS'>('REMIND');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<KycReminderPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false);
  const [historyMember, setHistoryMember] = useState(selected[0] || members[0]?.id || '');
  const schedule = useQuery({
    queryKey: ['kyc-workflow-schedule', user?.id],
    queryFn: () => api<KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean }>(base + '/schedule'),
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
    <div className="space-y-4">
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
      {tab === 'manual' && (
        <>
          <p className="text-xs text-muted">
            Choose one or several team members. Already submitted/verified KYC is skipped for ordinary reminders. Request documents when corrections or
            re-verification are needed.
          </p>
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
              Documents/corrections needed
              <textarea
                value={reason}
                maxLength={500}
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
            disabled={busy || !selected.length || selected.length > 100 || (mode === 'REQUEST_DOCUMENTS' && reason.trim().length < 3)}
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
      {tab === 'automatic' &&
        (schedule.data ? (
          <ScheduleForm key={JSON.stringify(schedule.data)} value={schedule.data} onSaved={() => void schedule.refetch()} />
        ) : (
          <p className="text-sm">{schedule.error ? errorMessage(schedule.error) : 'Loading schedule…'}</p>
        ))}
      {tab === 'history' && (
        <>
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
function ScheduleForm({ value, onSaved }: { value: KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean }; onSaved: () => void }) {
  const [draft, setDraft] = useState<KycReminderSchedule>({ enabled: value.enabled, frequency: value.frequency, channels: value.channels });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(base + '/schedule', { method: 'POST', body: draft });
      toast.success(draft.enabled ? 'Automatic KYC reminders enabled for this firm.' : 'Automatic KYC reminders disabled.');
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
      <Button type="button" loading={busy} disabled={!value.canEdit || busy} onClick={() => void save()}>
        Save reminder schedule
      </Button>
      {!value.canEdit && <p className="text-xs">Only the firm Broker Admin can change automatic reminders.</p>}
    </div>
  );
}
