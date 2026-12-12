'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, Plus, Receipt, Wrench } from 'lucide-react';
import {
  formatINR,
  formatUiDate,
  hasDelegatedAccess,
  leaseOperationInputSchema,
  type LeaseOperation,
  type LeaseOperationsView,
  type LeaseRecord,
} from '@brokeriq/shared';
import { api, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { ApiErrorState } from '@/components/ui/api-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';

type LeaseIdentity = Pick<LeaseRecord, 'id' | 'status'>;
export function LeaseOperationsPanel({ lease, workspace = 'broker' }: { lease: LeaseIdentity; workspace?: 'broker' | 'owner' }) {
  const context = useRef(captureAccountContext()).current;
  const { user } = useAuth();
  const path = workspace === 'owner' ? `/owner/leases/${lease.id}/operations` : `/broker/tenancies/${lease.id}/operations`;
  const key = ['lease-operations', context.scope, lease.id];
  const read = useQuery({ queryKey: key, queryFn: () => api<LeaseOperationsView>(path, { ownerContext: context }), refetchInterval: 15000 });
  const [create, setCreate] = useState(false),
    [review, setReview] = useState<LeaseOperation | null>(null);
  const [status, setStatus] = useState(''),
    [reason, setReason] = useState('');
  const permitted = workspace === 'owner' || hasDelegatedAccess(user, 'owners', 'view', 'edit');
  const update = useApiMutation(
    () =>
      api(path + '/' + review!.id, {
        method: 'PATCH',
        ownerContext: context,
        body: { expectedVersion: review!.version, status, note: reason.trim() || undefined },
      }),
    {
      success: 'Request updated; history retained',
      invalidate: [key, ['tenancy']],
      onSuccess: () => setReview(null),
    },
  );
  const records = read.isError ? undefined : read.data;
  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ClipboardCheck className="size-4 text-brand-600" /> Lease activity
        </h3>
        {records?.canCreate && permitted && (
          <Button size="sm" variant="secondary" onClick={() => setCreate(true)}>
            <Plus className="size-4" /> Request / bill
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">Record actual bills, maintenance or notice. Review does not mark rent paid, end a lease or transfer money.</p>
      {read.isError && <ApiErrorState compact error={read.error} onRetry={() => void read.refetch()} />}
      {read.isPending && (
        <p role="status" className="text-sm text-muted">
          Loading lease activity…
        </p>
      )}
      {records && !records.items.length && <p className="text-sm text-muted">No bills or requests recorded.</p>}
      {records?.items.map((row) => (
        <article key={row.id} className="min-w-0 rounded-lg bg-surface-2 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              {row.details.type === 'UTILITY' ? <Receipt className="mt-0.5 size-4 shrink-0" /> : <Wrench className="mt-0.5 size-4 shrink-0" />}
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold" data-no-i18n>
                  {row.details.title}
                </p>
                <p className="text-xs text-muted">
                  {row.details.type.replaceAll('_', ' ')} · {formatUiDate(row.createdAt)}
                </p>
              </div>
            </div>
            <span className="max-w-full rounded-full border border-line px-2 py-0.5 text-xs">{row.status.replaceAll('_', ' ')}</span>
          </div>
          {row.details.type === 'UTILITY' && (
            <p className="mt-1 text-sm">
              {formatINR(row.details.amount)} · {row.details.period}
            </p>
          )}
          {row.details.type === 'MOVE_OUT' && (
            <p className="mt-1 text-sm">
              Notice {formatUiDate(row.details.noticeDate)} · Requested end {formatUiDate(row.details.requestedEndDate)}
            </p>
          )}
          {row.details.note && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted" data-no-i18n>
              {row.details.note}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <details className="min-w-0 flex-1 text-xs text-muted">
              <summary className="cursor-pointer py-2">History · {row.history.length}</summary>
              {row.history.map((h, i) => (
                <p key={i} className="break-words py-1">
                  {h.status.replaceAll('_', ' ')} · {formatUiDate(h.at)}
                  {h.note ? ' · ' + h.note : ''}
                </p>
              ))}
            </details>
            {permitted &&
              records.canManage &&
              !['REJECTED', 'RESOLVED', 'CANCELLED'].includes(row.status) &&
              (row.details.type !== 'UTILITY' || records.canApproveBills) && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setReview(row);
                    setStatus(row.status === 'APPROVED' ? 'CANCELLED' : row.details.type === 'MAINTENANCE' ? 'IN_PROGRESS' : 'APPROVED');
                    setReason('');
                  }}
                >
                  Review
                </Button>
              )}
          </div>
        </article>
      ))}
      {records?.settlement && (
        <div className="rounded-lg border border-line p-3 text-sm">
          <h4 className="font-semibold">Move-out settlement evidence</h4>
          <p>
            Deposit {records.settlement.depositAmount == null ? 'Not recorded' : formatINR(records.settlement.depositAmount)} · Proposed refund{' '}
            {records.settlement.refundAmount == null ? 'Not recorded' : formatINR(records.settlement.refundAmount)}
          </p>
          <p className="text-xs text-muted">
            Owner: {records.settlement.landlordConfirmedAt ? 'Confirmed' : 'Awaiting confirmation'} · Tenant:{' '}
            {records.settlement.tenantConfirmedAt ? 'Confirmed' : 'Awaiting confirmation'}
          </p>
          <p className="mt-1 text-xs text-muted">Existing checklist holds deductions and confirmation history. No transfer is inferred.</p>
        </div>
      )}
      {create && <CreateOperation path={path} queryKey={key} onClose={() => setCreate(false)} />}
      <Dialog open={!!review} onOpenChange={(open) => !open && !update.isPending && setReview(null)} title="Review lease request" size="sm">
        <div className="space-y-3">
          <p className="break-words font-semibold" data-no-i18n>
            {review?.details.title}
          </p>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              {(review?.status === 'APPROVED'
                ? ['CANCELLED']
                : review?.details.type === 'MAINTENANCE'
                  ? ['IN_PROGRESS', 'RESOLVED', 'CANCELLED']
                  : ['APPROVED', 'REJECTED', 'CANCELLED']
              ).map((s) => (
                <option key={s} value={s}>
                  {s.replaceAll('_', ' ')}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Review note / reason">
            <Textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {update.error && <ApiErrorState compact error={update.error} />}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => setReview(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={update.isPending}
              disabled={['REJECTED', 'CANCELLED'].includes(status) && !reason.trim()}
              onClick={() => update.mutate()}
            >
              Save review
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
function CreateOperation({ path, queryKey, onClose }: { path: string; queryKey: string[]; onClose: () => void }) {
  const context = useRef(captureAccountContext()).current,
    key = useRef(crypto.randomUUID());
  const [type, setType] = useState<'UTILITY' | 'MAINTENANCE' | 'MOVE_OUT'>('MAINTENANCE');
  const [title, setTitle] = useState(''),
    [note, setNote] = useState(''),
    [amount, setAmount] = useState(''),
    [period, setPeriod] = useState(''),
    [reference, setReference] = useState(''),
    [notice, setNotice] = useState(''),
    [end, setEnd] = useState(''),
    [error, setError] = useState('');
  const mutation = useApiMutation((body: unknown) => api(path, { method: 'POST', body, ownerContext: context }), {
    success: 'Recorded for review',
    invalidate: [queryKey, ['tenancy']],
    onSuccess: onClose,
  });
  const close = () => {
    if (!mutation.isPending && (!(title || note || amount || period || reference || notice || end) || window.confirm('Discard this unsaved request?')))
      onClose();
  };
  function save() {
    try {
      const details =
        type === 'UTILITY'
          ? { type, title, note, category: 'OTHER', period, amount: amount.trim() ? Number(amount) : NaN, billReference: reference }
          : type === 'MOVE_OUT'
            ? {
                type,
                title,
                note,
                noticeDate: notice ? new Date(notice + 'T00:00:00+05:30').toISOString() : '',
                requestedEndDate: end ? new Date(end + 'T00:00:00+05:30').toISOString() : '',
              }
            : { type, title, note };
      const body = leaseOperationInputSchema.parse({ clientMutationId: key.current, details });
      setError('');
      mutation.mutate(body);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()} title="Record lease activity" size="sm">
      <div className="space-y-3">
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="MAINTENANCE">Maintenance request</option>
            <option value="UTILITY">Actual utility bill</option>
            <option value="MOVE_OUT">Move-out notice</option>
          </Select>
        </Field>
        <Field label="Title">
          <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {type === 'UTILITY' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Bill amount">
                <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Bill month">
                <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
              </Field>
            </div>
            <Field label="Actual bill reference">
              <Input value={reference} maxLength={200} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </>
        )}
        {type === 'MOVE_OUT' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Notice date">
              <Input type="date" value={notice} onChange={(e) => setNotice(e.target.value)} />
            </Field>
            <Field label="Requested end date">
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
        )}
        <Field label="Notes">
          <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-muted">Save preserves this request for review. Lease status and payment records stay separate.</p>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {mutation.error && <ApiErrorState compact error={mutation.error} />}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" disabled={mutation.isPending} onClick={close}>
            Cancel
          </Button>
          <Button size="sm" loading={mutation.isPending} onClick={save}>
            Save request
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
