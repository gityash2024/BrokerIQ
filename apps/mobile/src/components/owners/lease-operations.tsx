import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { ClipboardCheck, Plus, Receipt, Wrench } from 'lucide-react-native';
import { formatINR, formatUiDate, leaseOperationInputSchema, type LeaseOperation, type LeaseOperationsView } from '@brokeriq/shared';
import { api, captureAccountContext, errorMessage } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, ErrorView, Input, Loader, Row, Sheet, Txt } from '@/ui';
import { ChoiceField } from '@/launch/form';

export function LeaseOperationsPanel({ leaseId, workspace = 'broker' }: { leaseId: string; workspace?: 'broker' | 'owner' }) {
  const { c } = useTheme(),
    context = useRef(captureAccountContext()).current;
  const path = workspace === 'owner' ? `/owner/leases/${leaseId}/operations` : `/broker/tenancies/${leaseId}/operations`;
  const key = ['lease-operations', context.scope, leaseId];
  const read = useQuery({ queryKey: key, queryFn: () => api<LeaseOperationsView>(path, { ownerContext: context }), refetchInterval: 15000 });
  const [adding, setAdding] = useState(false),
    [review, setReview] = useState<LeaseOperation | null>(null),
    [status, setStatus] = useState(''),
    [reason, setReason] = useState('');
  const update = useApiMutation(
    () =>
      api(path + '/' + review!.id, {
        method: 'PATCH',
        ownerContext: context,
        body: { expectedVersion: review!.version, status, note: reason.trim() || undefined },
      }),
    {
      success: 'Request updated; history retained',
      invalidate: [key, ['tenancies'], ['tenancy']],
      onSuccess: () => setReview(null),
    },
  );
  const records = read.isError ? undefined : read.data;
  return (
    <View style={{ gap: 10 }}>
      <Row wrap justify="space-between">
        <Row gap={7}>
          <ClipboardCheck size={18} color={c.brand} />
          <Txt v="bodyStrong">Lease activity</Txt>
        </Row>
        {records?.canCreate && (
          <Button title="Request / bill" size="sm" variant="secondary" icon={<Plus size={16} color={c.brand} />} onPress={() => setAdding(true)} />
        )}
      </Row>
      <Txt v="caption" color="muted">
        Record actual bills, maintenance or notice. A review does not mark rent paid or transfer money.
      </Txt>
      {read.isError ? (
        <ErrorView error={read.error} onRetry={() => void read.refetch()} />
      ) : read.isPending ? (
        <Loader />
      ) : !records?.items.length ? (
        <Txt v="small" color="muted">
          No bills or requests recorded.
        </Txt>
      ) : null}
      {records?.items.map((row) => (
        <OperationCard
          key={row.id}
          row={row}
          canReview={records.canManage && (row.details.type !== 'UTILITY' || records.canApproveBills)}
          onReview={() => {
            setReview(row);
            setStatus(row.status === 'APPROVED' ? 'CANCELLED' : row.details.type === 'MAINTENANCE' ? 'IN_PROGRESS' : 'APPROVED');
            setReason('');
          }}
        />
      ))}
      {records?.settlement && (
        <Card style={{ padding: 12, gap: 5 }}>
          <Txt v="bodyStrong">Move-out settlement evidence</Txt>
          <Txt v="small">Deposit {records.settlement.depositAmount == null ? 'Not recorded' : formatINR(records.settlement.depositAmount)}</Txt>
          <Txt v="small">Proposed refund {records.settlement.refundAmount == null ? 'Not recorded' : formatINR(records.settlement.refundAmount)}</Txt>
          <Txt v="caption" color="muted">
            Owner: {records.settlement.landlordConfirmedAt ? 'Confirmed' : 'Awaiting confirmation'} · Tenant:{' '}
            {records.settlement.tenantConfirmedAt ? 'Confirmed' : 'Awaiting confirmation'}
          </Txt>
          <Txt v="caption" color="muted">
            Deductions and confirmations stay in the existing checklist. No transfer is inferred.
          </Txt>
        </Card>
      )}
      {adding && <CreateOperation path={path} queryKey={key} onClose={() => setAdding(false)} />}
      <Sheet open={!!review} title="Review lease request" onClose={() => !update.isPending && setReview(null)}>
        <Txt v="bodyStrong" translate={false}>
          {review?.details.title}
        </Txt>
        <ChoiceField
          label="Status"
          value={status}
          onChange={(v) => setStatus(v ?? '')}
          choices={
            review?.status === 'APPROVED'
              ? ['CANCELLED']
              : review?.details.type === 'MAINTENANCE'
                ? ['IN_PROGRESS', 'RESOLVED', 'CANCELLED']
                : ['APPROVED', 'REJECTED', 'CANCELLED']
          }
        />
        <Input label="Review note / reason" value={reason} maxLength={2000} multiline onChangeText={setReason} />
        {update.error && <ErrorView error={update.error} />}
        <Row justify="flex-end">
          <Button title="Cancel" size="sm" variant="secondary" disabled={update.isPending} onPress={() => setReview(null)} />
          <Button
            title="Save review"
            size="sm"
            loading={update.isPending}
            disabled={['REJECTED', 'CANCELLED'].includes(status) && !reason.trim()}
            onPress={() => update.mutate(undefined)}
          />
        </Row>
      </Sheet>
    </View>
  );
}
function OperationCard({ row, canReview, onReview }: { row: LeaseOperation; canReview: boolean; onReview: () => void }) {
  const { c } = useTheme(),
    [history, setHistory] = useState(false);
  return (
    <Card style={{ padding: 12, gap: 6 }}>
      <Row wrap align="flex-start" justify="space-between">
        <Row align="flex-start" style={{ flex: 1, minWidth: 0 }}>
          {row.details.type === 'UTILITY' ? <Receipt size={17} color={c.brand} /> : <Wrench size={17} color={c.brand} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt v="bodyStrong" translate={false}>
              {row.details.title}
            </Txt>
            <Txt v="caption" color="muted">
              {row.details.type.replaceAll('_', ' ')} · {formatUiDate(row.createdAt)}
            </Txt>
          </View>
        </Row>
        <Badge label={row.status.replaceAll('_', ' ')} />
      </Row>
      {row.details.type === 'UTILITY' && (
        <Txt v="small">
          {formatINR(row.details.amount)} · {row.details.period}
        </Txt>
      )}
      {row.details.type === 'MOVE_OUT' && (
        <Txt v="small">
          Notice {formatUiDate(row.details.noticeDate)} · Requested end {formatUiDate(row.details.requestedEndDate)}
        </Txt>
      )}
      {!!row.details.note && (
        <Txt v="small" color="muted" translate={false}>
          {row.details.note}
        </Txt>
      )}
      <Row wrap justify="space-between">
        <Button title={'History · ' + row.history.length} size="sm" variant="ghost" onPress={() => setHistory(!history)} />
        {canReview && !['REJECTED', 'RESOLVED', 'CANCELLED'].includes(row.status) && <Button title="Review" size="sm" variant="secondary" onPress={onReview} />}
      </Row>
      {history &&
        row.history.map((item, i) => (
          <Txt key={i} v="caption" color="muted">
            {item.status.replaceAll('_', ' ')} · {formatUiDate(item.at)}
            {item.note ? ' · ' + item.note : ''}
          </Txt>
        ))}
    </Card>
  );
}
function CreateOperation({ path, queryKey, onClose }: { path: string; queryKey: string[]; onClose: () => void }) {
  const context = useRef(captureAccountContext()).current,
    key = useRef(Crypto.randomUUID());
  const [type, setType] = useState('MAINTENANCE'),
    [title, setTitle] = useState(''),
    [note, setNote] = useState(''),
    [amount, setAmount] = useState(''),
    [period, setPeriod] = useState(''),
    [reference, setReference] = useState(''),
    [notice, setNotice] = useState(''),
    [end, setEnd] = useState(''),
    [error, setError] = useState('');
  const save = useApiMutation((body: unknown) => api(path, { method: 'POST', body, ownerContext: context }), {
    success: 'Recorded for review',
    invalidate: [queryKey, ['tenancies'], ['tenancy']],
    onSuccess: onClose,
  });
  const close = () => {
    if (save.isPending) return;
    if (title || note || amount || period || reference || notice || end)
      Alert.alert('Discard unsaved request?', 'Your request has not been submitted.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onClose },
      ]);
    else onClose();
  };
  function submit() {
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
      save.mutate(body);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <Sheet
      open
      full
      title="Record lease activity"
      onClose={close}
      footer={
        <Row justify="flex-end">
          <Button title="Cancel" size="sm" variant="secondary" disabled={save.isPending} onPress={close} />
          <Button title="Save request" size="sm" loading={save.isPending} onPress={submit} />
        </Row>
      }
    >
      <ChoiceField
        label="Type"
        value={type}
        onChange={(v) => setType(v ?? 'MAINTENANCE')}
        choices={['MAINTENANCE', 'UTILITY', 'MOVE_OUT']}
        labels={{ MAINTENANCE: 'Maintenance', UTILITY: 'Utility bill', MOVE_OUT: 'Move-out notice' }}
      />
      <Input label="Title" value={title} maxLength={120} onChangeText={setTitle} />
      {type === 'UTILITY' && (
        <>
          <Input label="Bill amount (₹)" value={amount} keyboardType="decimal-pad" onChangeText={setAmount} />
          <Input label="Bill month (YYYY-MM)" value={period} onChangeText={setPeriod} />
          <Input label="Actual bill reference" value={reference} maxLength={200} onChangeText={setReference} />
        </>
      )}
      {type === 'MOVE_OUT' && (
        <>
          <Input label="Notice date" dateMode="date" value={notice} onChangeText={setNotice} />
          <Input label="Requested end date" dateMode="date" value={end} onChangeText={setEnd} />
        </>
      )}
      <Input label="Notes" value={note} maxLength={2000} multiline onChangeText={setNote} />
      <Txt v="caption" color="muted">
        Saving keeps the request for review. Lease status and payment records stay separate.
      </Txt>
      {!!error && (
        <Txt color="danger" accessibilityRole="alert">
          {error}
        </Txt>
      )}
      {save.error && <ErrorView error={save.error} />}
    </Sheet>
  );
}
