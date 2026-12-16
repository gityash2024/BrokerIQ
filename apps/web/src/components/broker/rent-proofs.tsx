'use client';

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR, type RentClaimView, type RentProofLedger } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { ApiErrorState } from '@/components/ui/api-error';
import { Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';

type ProofPreview = { data: string; contentType: string; page: number; pages: number };
type Ticket = { uploadUrl: string; headers: Record<string, string>; proofMediaId: string; maxBytes: number };
const amount = (paise: number) => formatINR(paise / 100);
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const statusLabel = { DRAFT: 'Draft', PENDING: 'Awaiting verification', VERIFIED: 'Verified', REJECTED: 'Rejected' } as const;

export function RentProofPanel({ leaseId, workspace }: { leaseId: string; workspace: 'tenant' | 'owner' | 'broker' }) {
  const context = useRef(captureAccountContext()).current;
  const tenant = workspace === 'tenant';
  const base = tenant ? `/me/rent/${leaseId}` : workspace === 'owner' ? `/owner/leases/${leaseId}` : `/broker/tenancies/${leaseId}/rent`;
  const proofs = workspace === 'owner' ? `${base}/rent/proofs` : `${base}/proofs`;
  const key = ['rent-proof-ledger', context.scope, leaseId, workspace];
  const q = useQuery({ queryKey: key, queryFn: () => api<RentProofLedger>(base + '/bills', { ownerContext: context }) });
  const [opening, setOpening] = useState<{ month: string; amount: string } | null>(null);
  const [payment, setPayment] = useState({ month: '', amount: '', paidOn: today(), reference: '', mode: 'UPI' });
  const [proof, setProof] = useState<File | null>(null);
  const fileField = useRef<HTMLInputElement>(null);
  const draft = useRef<{ body: string; key: string } | null>(null);
  const [inspect, setInspect] = useState<RentClaimView | null>(null);
  const [page, setPage] = useState(1);
  const [rejectNote, setRejectNote] = useState('');
  const preview = useQuery({
    queryKey: ['rent-proof-view', context.scope, inspect?.id, page],
    enabled: !!inspect,
    gcTime: 0,
    queryFn: () => api<ProofPreview>(`${proofs}/${inspect!.id}?page=${page}`, { ownerContext: context }),
  });
  const publish = useApiMutation(
    async () => {
      if (!proof || !proof.size || proof.size > 10 * 1024 * 1024) throw new Error('Choose a PDF or photo up to 10 MB.');
      const body = {
        month: payment.month,
        amountPaise: Math.round(Number(payment.amount) * 100),
        paidOn: payment.paidOn,
        reference: payment.reference,
        mode: payment.mode,
      };
      const content = JSON.stringify(body);
      if (draft.current?.body !== content) draft.current = { body: content, key: crypto.randomUUID() };
      const item = await api<RentClaimView>(proofs, { method: 'POST', body: { ...body, clientKey: draft.current.key }, ownerContext: context });
      if (item.status !== 'DRAFT') return;
      const ticket = await api<Ticket>(`${proofs}/${item.id}/upload`, { method: 'POST', body: { contentType: proof.type }, ownerContext: context });
      if (proof.size > ticket.maxBytes) throw new Error('The proof exceeds the upload limit.');
      assertAccountContext(context);
      const response = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: proof });
      if (!response.ok) throw new Error('Could not upload payment proof.');
      await api(`${proofs}/${item.id}`, { method: 'PUT', body: { proofMediaId: ticket.proofMediaId }, ownerContext: context });
    },
    {
      success: 'Payment proof sent for verification',
      invalidate: [key],
      onSuccess: () => {
        setProof(null);
        setPayment((current) => ({ ...current, amount: '', reference: '' }));
        draft.current = null;
        if (fileField.current) fileField.current.value = '';
      },
    },
  );
  const saveOpening = useApiMutation(
    () =>
      api(`${base}/opening`, {
        method: 'PUT',
        ownerContext: context,
        body: { trackingMonth: opening?.month, openingPaise: Math.round(Number(opening?.amount) * 100) },
      }),
    { success: 'Opening balance saved', invalidate: [key], onSuccess: () => setOpening(null) },
  );
  const review = useApiMutation(
    (action: 'verify' | 'reject') =>
      api(`${proofs}/${inspect!.id}/review`, { method: 'POST', ownerContext: context, body: action === 'verify' ? { action } : { action, note: rejectNote } }),
    { success: 'Payment review saved', invalidate: [key, ['tenancy-rent', leaseId], ['my-rent']], onSuccess: () => setInspect(null) },
  );
  if (q.isError) return <ApiErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <p className="text-sm text-muted">Loading rent bills…</p>;
  const { statement, claims, canReview, canSetOpening } = q.data;
  const bill = statement.periods.find((item) => item.month === payment.month);
  const amountValid =
    !!bill && /^\d+(?:\.\d{1,2})?$/.test(payment.amount) && Number(payment.amount) > 0 && Math.round(Number(payment.amount) * 100) <= bill.outstandingPaise;
  return (
    <section className="space-y-3 rounded-2xl border border-line p-4">
      <h3 className="font-semibold">Rent bills & payment proof</h3>
      <p className="text-sm text-muted">
        Outstanding {amount(statement.outstandingPaise)} · Arrears {amount(statement.arrearsPaise)}
      </p>
      {statement.periods.length > 0 && (
        <ul className="max-h-64 divide-y divide-line overflow-auto">
          {statement.periods.map((item) => (
            <li key={item.month} className="space-y-1 py-2 text-sm">
              <p className="font-semibold">
                {item.month} · {amount(item.outstandingPaise)} due{item.dueOn && ` · ${item.dueOn}`}
              </p>
              <p className="text-muted">
                Rent {amount(item.rentPaise)} · Received {amount(item.receivedPaise)}
                {item.openingPaise > 0 && ` · Opening ${amount(item.openingPaise)}`}
              </p>
              {item.utilities.map((utility, index) => (
                <p key={index} className="text-muted">
                  {utility.title} · {amount(utility.amountPaise)}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
      {canSetOpening && (
        <Button size="sm" variant="secondary" onClick={() => setOpening({ month: statement.effectiveMonth, amount: String(statement.openingPaise / 100) })}>
          Set opening balance
        </Button>
      )}
      {opening && (
        <div className="grid gap-2 rounded-xl bg-surface-2 p-3 sm:grid-cols-2">
          <Field label="Start tracking from">
            <Input type="month" value={opening.month} onChange={(e) => setOpening({ ...opening, month: e.target.value })} />
          </Field>
          <Field label="Opening balance (₹)">
            <Input inputMode="decimal" value={opening.amount} onChange={(e) => setOpening({ ...opening, amount: e.target.value })} />
          </Field>
          <Button
            size="sm"
            loading={saveOpening.isPending}
            disabled={!opening.month || !/^\d+(?:\.\d{1,2})?$/.test(opening.amount)}
            onClick={() => saveOpening.mutate(undefined)}
          >
            Save balance
          </Button>
        </div>
      )}
      {tenant && statement.periods.some((item) => item.outstandingPaise > 0) && (
        <div className="space-y-2 rounded-xl bg-surface-2 p-3">
          <p className="font-semibold">Submit payment proof</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Bill month">
              <Select value={payment.month} onChange={(e) => setPayment({ ...payment, month: e.target.value, amount: '' })}>
                <option value="">Choose a bill</option>
                {statement.periods
                  .filter((item) => item.outstandingPaise > 0)
                  .map((item) => (
                    <option key={item.month} value={item.month}>
                      {item.month} · {amount(item.outstandingPaise)}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Amount paid (₹)">
              <Input inputMode="decimal" value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} />
            </Field>
            <Field label="Payment date">
              <Input type="date" max={today()} value={payment.paidOn} onChange={(e) => setPayment({ ...payment, paidOn: e.target.value })} />
            </Field>
            <Field label="Payment method">
              <Select value={payment.mode} onChange={(e) => setPayment({ ...payment, mode: e.target.value })}>
                {['UPI', 'BANK', 'CASH', 'CHEQUE'].map((mode) => (
                  <option key={mode}>{mode}</option>
                ))}
              </Select>
            </Field>
            <Field label="Reference (optional)">
              <Input maxLength={100} value={payment.reference} onChange={(e) => setPayment({ ...payment, reference: e.target.value })} />
            </Field>
            <Field label="Photo or PDF">
              <Input
                ref={fileField}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) => setProof(e.target.files?.[0] ?? null)}
              />
            </Field>
          </div>
          <Button size="sm" loading={publish.isPending} disabled={!payment.paidOn || !amountValid || !proof} onClick={() => publish.mutate(undefined)}>
            Send for verification
          </Button>
        </div>
      )}
      {claims
        .filter((claim) => claim.status !== 'DRAFT')
        .map((claim) => (
          <div key={claim.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 p-2 text-sm">
            <span className="min-w-0 flex-1">
              {claim.month} · {amount(claim.amountPaise)}
              {claim.reviewNote && ` · ${claim.reviewNote}`}
            </span>
            <Badge tone={claim.status === 'VERIFIED' ? 'success' : 'warning'}>{statusLabel[claim.status]}</Badge>
            {canReview && claim.hasProof && (
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setPage(1);
                  setRejectNote('');
                  setInspect(claim);
                }}
              >
                View proof
              </Button>
            )}
            {claim.receiptUrl && (
              <Button size="xs" variant="secondary" href={claim.receiptUrl} external>
                Receipt
              </Button>
            )}
          </div>
        ))}
      <Dialog open={!!inspect} title="Rent payment proof" onOpenChange={(value) => !value && setInspect(null)}>
        {preview.isError ? (
          <ApiErrorState error={preview.error} />
        ) : preview.data ? (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="mx-auto max-h-96 max-w-full object-contain"
              src={`data:${preview.data.contentType};base64,${preview.data.data}`}
              alt="Rent payment proof"
            />
            {preview.data.pages > 1 && (
              <div className="flex justify-between">
                <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <Button size="sm" disabled={page >= preview.data.pages} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            )}
            {inspect?.status === 'PENDING' && (
              <div className="space-y-2">
                <Button size="sm" disabled={review.isPending} onClick={() => review.mutate('verify')}>
                  Verify and issue receipt
                </Button>
                <Field label="Reason for rejection">
                  <Input value={rejectNote} maxLength={500} onChange={(e) => setRejectNote(e.target.value)} />
                </Field>
                <Button size="sm" variant="secondary" disabled={review.isPending || rejectNote.trim().length < 2} onClick={() => review.mutate('reject')}>
                  Reject proof
                </Button>
              </div>
            )}
          </div>
        ) : (
          <p>Loading proof…</p>
        )}
      </Dialog>
    </section>
  );
}
