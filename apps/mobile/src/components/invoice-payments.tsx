import { InvoiceReminders } from '@/components/invoice-reminders';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Paperclip, RotateCcw, X } from 'lucide-react-native';
import { formatINR, formatUiDateTime, type InvoicePaymentRecord as Payment, type InvoicePaymentSummary as PaymentList } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage, post } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { alert } from '@/lib/i18n';
import { Button, Chip, ErrorView, Input, Row, Sheet, Txt } from '@/ui';

type ProofUpload = { proofMediaId: string; uploadUrl: string; headers: Record<string, string>; maxBytes: number };

export function InvoicePayments({
  invoice,
  canReport,
  canReview,
  close,
}: {
  invoice: { id: string; number: string; status: string; privacyRestricted?: boolean };
  canReport: boolean;
  canReview: boolean;
  close: () => void;
}) {
  const { c } = useTheme();
  const [form, setForm] = useState({ amount: '', mode: 'UPI', reference: '', proofMediaId: '', proofName: '', idempotencyKey: randomUUID() });
  const [reminderState, setReminderState] = useState({ dirty: false, busy: false });
  const [uploading, setUploading] = useState(false),
    [uploadError, setUploadError] = useState('');
  const [review, setReview] = useState<{ item: Payment; action: 'verify' | 'reject' | 'void' } | null>(null);
  const [reason, setReason] = useState(''),
    [proof, setProof] = useState<Payment | null>(null);
  const query = useQuery({
    queryKey: ['invoice-payments', invoice.id],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: () => api<PaymentList>(`/broker/invoices/${invoice.id}/payments`),
  });
  const restricted = !!(invoice.privacyRestricted || query.data?.privacyRestricted);
  useEffect(() => {
    if (restricted) setProof(null);
  }, [restricted]);
  const invalidate = [['invoice-payments', invoice.id], ['invoices'], ['deals'], ['broker-dashboard']];
  const report = useApiMutation(
    () =>
      post(`/broker/invoices/${invoice.id}/payments`, {
        amount: Number(form.amount),
        mode: form.mode,
        reference: form.reference || undefined,
        proofMediaId: form.proofMediaId || undefined,
        idempotencyKey: form.idempotencyKey,
      }),
    {
      success: 'Payment reported for verification',
      invalidate,
      onSuccess: () => setForm({ amount: '', mode: 'UPI', reference: '', proofMediaId: '', proofName: '', idempotencyKey: randomUUID() }),
    },
  );
  const resolve = useApiMutation(
    () => post(`/broker/invoices/${invoice.id}/payments/${review!.item.id}/${review!.action}`, { reason: reason.trim() || undefined }),
    {
      success: 'Payment history updated',
      invalidate,
      onSuccess: () => {
        setReview(null);
        setReason('');
      },
    },
  );
  const busy = uploading || report.isPending || resolve.isPending || reminderState.busy;
  const amount = Number(form.amount);
  const valid = /^\d+(?:\.\d{1,2})?$/.test(form.amount) && Number.isFinite(amount) && amount > 0 && amount <= (query.data?.outstandingAmount ?? 0);
  async function upload() {
    if (busy || restricted) return;
    setUploading(true);
    setUploadError('');
    const owner = captureAccountContext();
    try {
      const pick = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], copyToCacheDirectory: true });
      assertAccountContext(owner);
      if (pick.canceled || !pick.assets?.[0]) return;
      const asset = pick.assets[0],
        file = new File(asset.uri);
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a nonempty file up to 10 MB.');
      const contentType = asset.mimeType || 'application/octet-stream';
      const signed = await post<ProofUpload>(`/broker/invoices/${invoice.id}/payment-proof-upload`, { contentType });
      assertAccountContext(owner);
      if (file.size > signed.maxBytes) throw new Error('The proof exceeds the upload limit.');
      const bytes = await file.bytes();
      assertAccountContext(owner);
      const response = await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: bytes as Uint8Array<ArrayBuffer> });
      if (!response.ok) throw new Error('Proof upload failed. Try again.');
      assertAccountContext(owner);
      setForm((current) => ({ ...current, proofMediaId: signed.proofMediaId, proofName: asset.name, idempotencyKey: randomUUID() }));
    } catch (error) {
      setUploadError(errorMessage(error));
    } finally {
      setUploading(false);
    }
  }
  const requestClose = () => {
    if (busy) return;
    if (!(form.amount || form.reference || form.proofMediaId || reason || reminderState.dirty)) return close();
    alert('Discard unsaved payment details?', 'Your changes have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: close },
    ]);
  };
  return (
    <Sheet open title={`${invoice.number} · Payments`} onClose={requestClose}>
      <View style={{ gap: 12 }}>
        {query.isError ? (
          <ErrorView error={query.error} />
        ) : !query.data ? (
          <Txt>Loading payments…</Txt>
        ) : (
          <>
            {restricted && (
              <Txt v="caption" color="muted">
                Property details are restricted by the current access grant.
              </Txt>
            )}
            <Row justify="space-between">
              <View style={{ flex: 1 }}>
                <Txt v="caption" color="muted">
                  Verified received
                </Txt>
                <Txt v="bodyStrong">{formatINR(query.data.paidAmount)}</Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="caption" color="muted">
                  Outstanding
                </Txt>
                <Txt v="bodyStrong">{formatINR(query.data.outstandingAmount)}</Txt>
              </View>
            </Row>
            <Txt v="caption" color="muted">
              Reported payments stay pending. Confirm receipt in the firm’s account before verification. Corrections retain their history.
            </Txt>
            {!query.data.items.length && (
              <Txt v="caption" color="muted">
                {query.data.paidAmount > 0 ? 'Existing confirmed balance; itemized history predates this ledger.' : 'No payment entries yet.'}
              </Txt>
            )}
            {query.data.items.map((item) => (
              <View key={item.id} style={{ gap: 6, borderBottomColor: c.line, borderBottomWidth: 1, paddingVertical: 10 }}>
                <Row justify="space-between" wrap>
                  <Txt v="bodyStrong">{formatINR(item.amount)}</Txt>
                  <Txt v="caption" color={item.status === 'VERIFIED' ? c.success : c.muted}>
                    {item.status}
                  </Txt>
                </Row>
                <Txt v="caption" color="muted" translate={false}>
                  {item.mode}
                  {item.reference ? ` · ${item.reference}` : ''} · {formatUiDateTime(item.createdAt)}
                </Txt>
                {!!item.reviewReason && (
                  <Txt v="caption" translate={false}>
                    {item.reviewReason}
                  </Txt>
                )}
                <Row wrap gap={6}>
                  {!restricted && item.proofUrl && (
                    <Button title="Proof" variant="ghost" size="sm" icon={<FileText size={16} color={c.brand} />} onPress={() => setProof(item)} />
                  )}
                  {canReview && item.status === 'PENDING' && (
                    <>
                      <Button
                        title="Verify"
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        icon={<Check size={16} color={c.success} />}
                        onPress={() => {
                          setReview({ item, action: 'verify' });
                          setReason('');
                        }}
                      />
                      <Button
                        title="Reject"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        icon={<X size={16} color={c.danger} />}
                        onPress={() => {
                          setReview({ item, action: 'reject' });
                          setReason('');
                        }}
                      />
                    </>
                  )}
                  {canReview && item.status === 'VERIFIED' && (
                    <Button
                      title="Correct"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      icon={<RotateCcw size={16} color={c.brand} />}
                      onPress={() => {
                        setReview({ item, action: 'void' });
                        setReason('');
                      }}
                    />
                  )}
                </Row>
              </View>
            ))}
            {review ? (
              <View style={{ gap: 10, paddingVertical: 10 }}>
                <Txt v="bodyStrong">
                  {review.action === 'verify'
                    ? 'Confirm received payment'
                    : review.action === 'void'
                      ? 'Reverse this verified entry'
                      : 'Reject this reported payment'}{' '}
                  · {formatINR(review.item.amount)}
                </Txt>
                <Input
                  editable={!busy}
                  label={review.action === 'verify' ? 'Review note (optional)' : 'Reason'}
                  value={reason}
                  onChangeText={setReason}
                  maxLength={500}
                  multiline
                />
                <Row>
                  <Button title="Back" size="sm" variant="secondary" disabled={busy} onPress={() => setReview(null)} />
                  <Button
                    title="Confirm"
                    size="sm"
                    loading={resolve.isPending}
                    disabled={busy || (review.action !== 'verify' && reason.trim().length < 3)}
                    onPress={() => resolve.mutate(undefined)}
                  />
                </Row>
              </View>
            ) : (
              canReport &&
              invoice.status !== 'CANCELLED' &&
              query.data.outstandingAmount > 0 && (
                <View style={{ gap: 10, paddingTop: 10 }}>
                  <Txt v="title">Report a payment</Txt>
                  <Input
                    editable={!busy}
                    label="Amount (₹)"
                    value={form.amount}
                    onChangeText={(amount) => setForm({ ...form, amount, idempotencyKey: randomUUID() })}
                    keyboardType="decimal-pad"
                    error={form.amount && !valid ? 'Enter an amount within the outstanding balance, up to 2 decimals.' : undefined}
                  />
                  <Row wrap gap={6}>
                    {['UPI', 'Cash', 'Bank transfer', 'Cheque'].map((mode) => (
                      <Chip
                        key={mode}
                        label={mode}
                        disabled={busy}
                        active={form.mode === mode}
                        onPress={() => setForm({ ...form, mode, idempotencyKey: randomUUID() })}
                      />
                    ))}
                  </Row>
                  <Input
                    editable={!busy}
                    label="Reference"
                    value={form.reference}
                    maxLength={80}
                    onChangeText={(reference) => setForm({ ...form, reference, idempotencyKey: randomUUID() })}
                  />
                  <Button
                    title={form.proofName || 'Attach proof'}
                    translate={!form.proofName}
                    variant="ghost"
                    size="sm"
                    icon={<Paperclip size={16} color={c.brand} />}
                    loading={uploading}
                    disabled={busy || restricted}
                    onPress={() => void upload()}
                  />
                  {!!uploadError && (
                    <Txt v="caption" color="danger">
                      {uploadError}
                    </Txt>
                  )}
                  <Button title="Report payment" size="sm" loading={report.isPending} disabled={busy || !valid} onPress={() => report.mutate(undefined)} />
                </View>
              )
            )}
            <InvoiceReminders invoiceId={invoice.id} canReview={canReview} onState={setReminderState} />
          </>
        )}
      </View>
      {proof && !restricted && <PaymentProof invoiceId={invoice.id} paymentId={proof.id} close={() => setProof(null)} />}
    </Sheet>
  );
}

function PaymentProof({ invoiceId, paymentId, close }: { invoiceId: string; paymentId: string; close: () => void }) {
  const [page, setPage] = useState(1);
  const preview = useQuery({
    queryKey: ['invoice-proof', invoiceId, paymentId, page],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: () =>
      api<{ data: string; contentType: string; page: number; pages: number }>(
        `/broker/invoices/${invoiceId}/payments/${paymentId}/proof?render=page&page=${page}`,
      ),
  });
  return (
    <Sheet open title="Payment proof" onClose={close}>
      {preview.isError ? (
        <ErrorView error={preview.error} />
      ) : !preview.data || preview.isFetching ? (
        <Txt>Loading proof…</Txt>
      ) : (
        <View style={{ gap: 10 }}>
          <Image
            accessibilityLabel="Payment proof"
            source={{ uri: `data:${preview.data.contentType};base64,${preview.data.data}` }}
            cachePolicy="none"
            contentFit="contain"
            style={{ height: 380, width: '100%' }}
          />
          {preview.data.pages > 1 && (
            <Row justify="space-between">
              <Button title="Previous" size="sm" disabled={page <= 1} onPress={() => setPage(page - 1)} />
              <Txt>
                {page} / {preview.data.pages}
              </Txt>
              <Button title="Next" size="sm" disabled={page >= preview.data.pages} onPress={() => setPage(page + 1)} />
            </Row>
          )}
        </View>
      )}
    </Sheet>
  );
}
