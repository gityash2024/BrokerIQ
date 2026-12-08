'use client';
import { InvoiceReminders } from '@/components/broker/invoice-reminders';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Paperclip, Plus, RotateCcw, X } from 'lucide-react';
import { formatINR, formatUiDateTime, type InvoicePaymentRecord as InvoicePayment, type InvoicePaymentSummary as PaymentList } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { post, useApiMutation } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';
import { KycMedia } from '@/components/broker/kyc-media';

type ProofUpload = { proofMediaId: string; uploadUrl: string; headers: Record<string, string>; maxBytes: number };

/** Reports remain pending until an authorized reviewer confirms receipt. No payment gateway is involved. */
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
  const { t, lang } = useI18n();
  const [form, setForm] = useState({ amount: '', mode: 'UPI', reference: '', proofMediaId: '', proofName: '', idempotencyKey: crypto.randomUUID() });
  const [reminderState, setReminderState] = useState({ dirty: false, busy: false });
  const [uploading, setUploading] = useState(false),
    [uploadError, setUploadError] = useState('');
  const [review, setReview] = useState<{ item: InvoicePayment; action: 'verify' | 'reject' | 'void' } | null>(null);
  const [reason, setReason] = useState(''),
    [proof, setProof] = useState<string | null>(null);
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
      onSuccess: () => setForm({ amount: '', mode: 'UPI', reference: '', proofMediaId: '', proofName: '', idempotencyKey: crypto.randomUUID() }),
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
  const busy = report.isPending || resolve.isPending || uploading || reminderState.busy;
  const amount = Number(form.amount);
  const valid = /^\d+(?:\.\d{1,2})?$/.test(form.amount) && Number.isFinite(amount) && amount > 0 && amount <= (query.data?.outstandingAmount ?? 0);
  async function upload(file?: File) {
    if (!file || busy || restricted) return;
    setUploading(true);
    setUploadError('');
    const owner = captureAccountContext();
    try {
      if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) throw new Error('Choose a JPG, PNG, WebP or PDF.');
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a nonempty file up to 10 MB.');
      const signed = await post<ProofUpload>(`/broker/invoices/${invoice.id}/payment-proof-upload`, { contentType: file.type });
      assertAccountContext(owner);
      if (file.size > signed.maxBytes) throw new Error('The proof exceeds the upload limit.');
      const response = await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: file });
      if (!response.ok) throw new Error('Proof upload failed. Try again.');
      assertAccountContext(owner);
      setForm((current) => ({ ...current, proofMediaId: signed.proofMediaId, proofName: file.name, idempotencyKey: crypto.randomUUID() }));
    } catch (error) {
      setUploadError(errorMessage(error));
    } finally {
      setUploading(false);
    }
  }
  const requestClose = () => {
    if (
      !busy &&
      (!(form.amount || form.reference || form.proofMediaId || reason || reminderState.dirty) || window.confirm(t('Discard unsaved payment details?')))
    )
      close();
  };
  return (
    <Dialog
      open
      title={`${invoice.number} · Payments`}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="space-y-4">
        {query.isError ? (
          <ApiErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : !query.data ? (
          <p role="status">Loading payments…</p>
        ) : (
          <>
            {restricted && <p className="text-sm text-muted">Property details are restricted by the current access grant.</p>}
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-surface-2 p-3 text-sm">
              <div>
                <dt className="text-muted">Verified received</dt>
                <dd className="font-semibold">{formatINR(query.data.paidAmount)}</dd>
              </div>
              <div>
                <dt className="text-muted">Outstanding</dt>
                <dd className="font-semibold">{formatINR(query.data.outstandingAmount)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted">
              Reported payments stay pending. Confirm receipt in the firm’s account before verification. Corrections retain their history.
            </p>
            <div className="divide-y divide-line">
              {!query.data.items.length && (
                <p className="py-3 text-sm text-muted">
                  {query.data.paidAmount > 0 ? 'Existing confirmed balance; itemized history predates this ledger.' : 'No payment entries yet.'}
                </p>
              )}
              {query.data.items.map((item) => (
                <article key={item.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b>{formatINR(item.amount)}</b>
                    <span className="rounded-lg bg-surface-2 px-2 py-1 text-xs">{item.status}</span>
                  </div>
                  <p className="break-words text-xs text-muted" data-no-i18n>
                    {item.mode}
                    {item.reference ? ` · ${item.reference}` : ''} · {formatUiDateTime(item.createdAt)}
                  </p>
                  {item.reviewReason && (
                    <p className="break-words text-sm" data-no-i18n>
                      {item.reviewReason}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {!restricted && item.proofUrl && (
                      <Button size="sm" variant="ghost" onClick={() => setProof(item.proofUrl!)}>
                        <FileText className="size-4" /> Proof
                      </Button>
                    )}
                    {canReview && item.status === 'PENDING' && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setReview({ item, action: 'verify' });
                            setReason('');
                          }}
                        >
                          <Check className="size-4" /> Verify
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            setReview({ item, action: 'reject' });
                            setReason('');
                          }}
                        >
                          <X className="size-4" /> Reject
                        </Button>
                      </>
                    )}
                    {canReview && item.status === 'VERIFIED' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setReview({ item, action: 'void' });
                          setReason('');
                        }}
                      >
                        <RotateCcw className="size-4" /> Correct
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {review ? (
              <section className="space-y-3 rounded-xl border border-line p-3">
                <p className="text-sm font-semibold">
                  {review.action === 'verify'
                    ? 'Confirm received payment'
                    : review.action === 'void'
                      ? 'Reverse this verified entry'
                      : 'Reject this reported payment'}{' '}
                  · {formatINR(review.item.amount)}
                </p>
                <Field label={review.action === 'verify' ? 'Review note (optional)' : 'Reason'}>
                  <Textarea disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
                </Field>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setReview(null)}>
                    Back
                  </Button>
                  <Button
                    size="sm"
                    loading={resolve.isPending}
                    disabled={busy || (review.action !== 'verify' && reason.trim().length < 3)}
                    onClick={() => resolve.mutate(undefined)}
                  >
                    Confirm
                  </Button>
                </div>
              </section>
            ) : (
              canReport &&
              invoice.status !== 'CANCELLED' &&
              query.data.outstandingAmount > 0 && (
                <section className="space-y-3 border-t border-line pt-4">
                  <h3 className="font-semibold">Report a payment</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Amount (₹)" hint={form.amount && !valid ? 'Enter an amount within the outstanding balance, up to 2 decimals.' : undefined}>
                      <Input
                        disabled={busy}
                        inputMode="decimal"
                        value={form.amount}
                        onChange={(e) => setForm({ ...form, amount: e.target.value, idempotencyKey: crypto.randomUUID() })}
                      />
                    </Field>
                    <Field label="Payment mode">
                      <Select
                        disabled={busy}
                        value={form.mode}
                        onChange={(e) => setForm({ ...form, mode: e.target.value, idempotencyKey: crypto.randomUUID() })}
                      >
                        {['UPI', 'Cash', 'Bank transfer', 'Cheque'].map((mode) => (
                          <option key={mode}>{mode}</option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <Field label="Reference">
                    <Input
                      disabled={busy}
                      value={form.reference}
                      maxLength={80}
                      onChange={(e) => setForm({ ...form, reference: e.target.value, idempotencyKey: crypto.randomUUID() })}
                    />
                  </Field>
                  <label
                    aria-disabled={restricted || busy}
                    className={`inline-flex min-h-11 items-center gap-2 text-sm font-semibold ${restricted ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                  >
                    <Paperclip className="size-4" />
                    {uploading ? 'Uploading proof…' : form.proofName || 'Attach proof'}
                    <input
                      className="sr-only"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={busy || restricted}
                      onChange={(e) => {
                        void upload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {uploadError && (
                    <p role="alert" className="text-sm text-red-600">
                      {uploadError}
                    </p>
                  )}
                  <div>
                    <Button size="sm" disabled={!valid || busy} loading={report.isPending} onClick={() => report.mutate(undefined)}>
                      <Plus className="size-4" /> Report payment
                    </Button>
                  </div>
                </section>
              )
            )}
            <InvoiceReminders invoiceId={invoice.id} canReview={canReview} onState={setReminderState} />
          </>
        )}
      </div>
      <Dialog
        open={!!proof && !restricted}
        onOpenChange={(open) => {
          if (!open) setProof(null);
        }}
        title="Payment proof"
      >
        {proof && !restricted && <KycMedia src={proof} alt="Payment proof" />}
      </Dialog>
    </Dialog>
  );
}
