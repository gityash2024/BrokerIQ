'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock3 } from 'lucide-react';
import { formatUiDateTime } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { post, useApiMutation } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';

type Attempt = { id: string; outcome: string; createdAt: string; reason: string | null; reviewable: boolean };
const labels: Record<string, string> = {
  IN_FLIGHT: 'Delivery in progress',
  UNCERTAIN: 'Delivery pending review',
  ACCEPTED: 'Provider accepted',
  REJECTED: 'Not sent',
  CONFIRMED_SENT: 'Confirmed sent',
  CONFIRMED_NOT_SENT: 'Confirmed not sent',
};
export function InvoiceReminders({
  invoiceId,
  canReview,
  onState,
}: {
  invoiceId: string;
  canReview: boolean;
  onState: (value: { dirty: boolean; busy: boolean }) => void;
}) {
  const [open, setOpen] = useState(false),
    [review, setReview] = useState<{ id: string; outcome: 'CONFIRMED_SENT' | 'CONFIRMED_NOT_SENT' } | null>(null),
    [reason, setReason] = useState('');
  const query = useQuery({
    queryKey: ['invoice-reminders', invoiceId],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: () => api<{ items: Attempt[] }>(`/broker/invoices/${invoiceId}/reminders`),
    enabled: open,
  });
  const save = useApiMutation(() => post(`/broker/invoices/${invoiceId}/reminders/${review!.id}/review`, { outcome: review!.outcome, reason: reason.trim() }), {
    success: 'Delivery review saved',
    invalidate: [['invoice-reminders', invoiceId], ['invoices']],
    onSuccess: () => {
      setReview(null);
      setReason('');
    },
  });
  useEffect(() => {
    onState({ dirty: !!reason, busy: save.isPending });
    return () => onState({ dirty: false, busy: false });
  }, [reason, save.isPending, onState]);
  return (
    <section className="border-t border-line pt-3">
      <Button size="sm" variant="ghost" aria-expanded={open} disabled={save.isPending} onClick={() => setOpen(!open)}>
        <Clock3 className="size-4" />
        Reminder history
      </Button>
      {open && (
        <div className="mt-2 space-y-3">
          {query.isError ? (
            <ApiErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : !query.data ? (
            <p role="status">Loading reminder history…</p>
          ) : (
            <>
              {!query.data.items.length && <p className="text-sm text-muted">No automatic reminder attempts yet.</p>}
              {query.data.items.map((item) => (
                <article key={item.id} className="space-y-2 border-b border-line py-2">
                  <p className="text-sm font-semibold">{labels[item.outcome] || 'Delivery pending review'}</p>
                  <p className="text-xs text-muted" data-no-i18n>
                    {formatUiDateTime(item.createdAt)}
                  </p>
                  {item.reason && (
                    <p className="break-words text-sm" data-no-i18n>
                      {item.reason}
                    </p>
                  )}
                  {canReview && item.reviewable && (
                    <>
                      <p className="text-xs text-muted">Check provider history before reviewing. This records the result without sending another message.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={save.isPending}
                          onClick={() => {
                            setReview({ id: item.id, outcome: 'CONFIRMED_SENT' });
                            setReason('');
                          }}
                        >
                          Confirm sent
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={save.isPending}
                          onClick={() => {
                            setReview({ id: item.id, outcome: 'CONFIRMED_NOT_SENT' });
                            setReason('');
                          }}
                        >
                          Confirm not sent
                        </Button>
                      </div>
                    </>
                  )}
                  {review?.id === item.id && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold">{review.outcome === 'CONFIRMED_SENT' ? 'Confirm sent' : 'Confirm not sent'}</p>
                      <Field label="Reason">
                        <Textarea value={reason} disabled={save.isPending} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                      </Field>
                      <div className="flex gap-2">
                        <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => setReview(null)}>
                          Back
                        </Button>
                        <Button size="sm" loading={save.isPending} disabled={save.isPending || reason.trim().length < 3} onClick={() => save.mutate(undefined)}>
                          Review delivery
                        </Button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
