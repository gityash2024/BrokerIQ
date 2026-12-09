'use client';

import { useRef, useState } from 'react';
import type { BillingCredit, BillingCreditReviewInput } from '@brokeriq/shared';
import { AccountScopeChangedError, api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge } from '@/components/ui/misc';

export type HeldCredit = { id: string; invoiceNumber: string | null; currency: string; provider: string; planName: string; credit: BillingCredit };
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 2 }).format(amount / 100);

export function CreditReview({ orgId, rows, onRefresh }: { orgId: string; rows: HeldCredit[]; onRefresh: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<string | null>(null);
  const [action, setAction] = useState<'KEEP' | 'ADJUSTMENT'>('KEEP');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const intent = useRef({ signature: '', key: '' });
  const row = rows.find((r) => r.id === selected);
  const validate = () => {
    const paise = Math.round(Number(amount) * 100);
    if (
      !row ||
      reason.trim().length < 3 ||
      (action === 'ADJUSTMENT' && (!/^\d+(\.\d{1,2})?$/.test(amount) || paise <= 0 || paise > row.credit.remaining || reference.trim().length < 3))
    ) {
      setError(t('Enter a reason, valid amount and completed-action reference.'));
      return null;
    }
    return {
      action,
      amount: action === 'KEEP' ? 0 : paise,
      reference: action === 'KEEP' ? '' : reference.trim(),
      reason: reason.trim(),
      revision: row.credit.revision,
    };
  };
  const submit = async () => {
    if (submitting.current) return;
    const body = validate();
    if (!body || !row) return;
    const owner = captureAccountContext();
    submitting.current = true;
    setBusy(true);
    setError('');
    const signature = JSON.stringify(body);
    if (intent.current.signature !== signature) intent.current = { signature, key: crypto.randomUUID() };
    try {
      await api(`/admin/billing/organizations/${orgId}/credits/${row.id}/review`, {
        method: 'POST',
        body: { ...body, idempotencyKey: intent.current.key } satisfies BillingCreditReviewInput,
        ownerContext: owner,
      });
      assertAccountContext(owner);
      await onRefresh();
      setSelected(null);
      setReview(false);
      intent.current = { signature: '', key: '' };
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) setError(errorMessage(e));
    } finally {
      try {
        assertAccountContext(owner);
        submitting.current = false;
        setBusy(false);
      } catch {
        /* Account changed. */
      }
    }
  };
  if (!rows.length) return null;
  return (
    <section className="rounded-xl border border-line p-3">
      <h2 className="text-sm font-semibold">{t('Held payment credits')}</h2>
      <p className="mt-1 text-xs text-muted">{t('Late payments remain separate from the current plan. Review every adjustment before recording it.')}</p>
      <div className="mt-2 divide-y divide-line">
        {rows.map((r) => (
          <div key={r.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold" data-no-i18n>
                  {r.planName} · {money(r.credit.remaining, r.currency)}
                </p>
                <p className="break-words text-xs text-muted" data-no-i18n>
                  {r.invoiceNumber}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {r.provider === 'STRIPE_TEST' && <Badge tone="warning">{t('Stripe test')}</Badge>}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setSelected(r.id);
                    setAction('KEEP');
                    setAmount('');
                    setReference('');
                    setReason('');
                    setReview(false);
                    setError('');
                  }}
                >
                  {t('Review credit')}
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted">
              {t('Original credit')}: {money(r.credit.initial, r.currency)} · {t('Remaining credit')}: {money(r.credit.remaining, r.currency)}
            </p>
            {!!r.credit.entries.length && (
              <details className="text-xs">
                <summary className="cursor-pointer text-brand">{t('Review history')}</summary>
                <div className="mt-2 space-y-2">
                  {r.credit.entries.map((e) => (
                    <div key={e.idempotencyKey} className="break-words rounded-lg bg-surface-2 p-2">
                      <p>
                        {t(e.action === 'KEEP' ? 'Keep credit' : 'Recorded adjustment')} · {money(e.amount, r.currency)}
                      </p>
                      <p data-no-i18n>{e.reason}</p>
                      {e.reference && <p data-no-i18n>{e.reference}</p>}
                      <time dateTime={e.at}>{new Date(e.at).toLocaleString()}</time>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        ))}
      </div>
      {row && (
        <div className="mt-2 space-y-3 border-t border-line pt-3">
          <p className="text-sm font-semibold">
            {t('Review credit')} · <span data-no-i18n>{row.invoiceNumber}</span>
          </p>
          <p className="text-xs text-muted">{t('This records an already completed adjustment. It does not charge, refund or change a plan.')}</p>
          {review ? (
            <div className="space-y-2 rounded-lg bg-surface-2 p-3 text-sm">
              <p>
                {t(action === 'KEEP' ? 'Keep credit' : 'Recorded adjustment')} · {money(action === 'KEEP' ? 0 : Math.round(Number(amount) * 100), row.currency)}
              </p>
              <p data-no-i18n>{reason}</p>
              {action === 'ADJUSTMENT' && (
                <p className="break-words" data-no-i18n>
                  {reference}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setReview(false)}>
                  {t('Back')}
                </Button>
                <Button size="sm" disabled={busy} onClick={submit}>
                  {t('Confirm credit review')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('Action')}>
                  <Select value={action} disabled={busy} onChange={(e) => setAction(e.target.value as typeof action)}>
                    <option value="KEEP">{t('Keep credit')}</option>
                    <option value="ADJUSTMENT">{t('Record adjustment')}</option>
                  </Select>
                </Field>
                {action === 'ADJUSTMENT' && (
                  <Field label={t('Adjustment amount')} required>
                    <Input value={amount} inputMode="decimal" disabled={busy} onChange={(e) => setAmount(e.target.value)} />
                  </Field>
                )}
              </div>
              {action === 'ADJUSTMENT' && (
                <Field label={t('Completed-action reference')} required>
                  <Input value={reference} maxLength={200} disabled={busy} onChange={(e) => setReference(e.target.value)} />
                </Field>
              )}
              <Field label={t('Reason')} required>
                <Textarea value={reason} maxLength={1000} disabled={busy} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
                  {t('Cancel')}
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    if (validate()) setReview(true);
                  }}
                >
                  {t('Review')}
                </Button>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="break-words text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
