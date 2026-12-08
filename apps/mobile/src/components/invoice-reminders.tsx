import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Clock3 } from 'lucide-react-native';
import { formatUiDateTime } from '@brokeriq/shared';
import { api, post } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Button, ErrorView, Input, Row, Txt } from '@/ui';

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
  const { c } = useTheme();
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
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 8, gap: 8 }}>
      <Button
        title="Reminder history"
        size="sm"
        variant="ghost"
        icon={<Clock3 size={16} color={c.brand} />}
        accessibilityState={{ expanded: open }}
        disabled={save.isPending}
        onPress={() => setOpen(!open)}
      />
      {open &&
        (query.isError ? (
          <ErrorView error={query.error} />
        ) : !query.data ? (
          <Txt>Loading reminder history…</Txt>
        ) : (
          <>
            {!query.data.items.length && (
              <Txt v="caption" color="muted">
                No automatic reminder attempts yet.
              </Txt>
            )}
            {query.data.items.map((item) => (
              <View key={item.id} style={{ gap: 6, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}>
                <Txt v="bodyStrong">{labels[item.outcome] || 'Delivery pending review'}</Txt>
                <Txt v="caption" color="muted" translate={false}>
                  {formatUiDateTime(item.createdAt)}
                </Txt>
                {!!item.reason && (
                  <Txt v="caption" translate={false}>
                    {item.reason}
                  </Txt>
                )}
                {canReview && item.reviewable && (
                  <>
                    <Txt v="caption" color="muted">
                      Check provider history before reviewing. This records the result without sending another message.
                    </Txt>
                    <Row wrap gap={6}>
                      <Button
                        title="Confirm sent"
                        size="sm"
                        variant="secondary"
                        disabled={save.isPending}
                        onPress={() => {
                          setReview({ id: item.id, outcome: 'CONFIRMED_SENT' });
                          setReason('');
                        }}
                      />
                      <Button
                        title="Confirm not sent"
                        size="sm"
                        variant="ghost"
                        disabled={save.isPending}
                        onPress={() => {
                          setReview({ id: item.id, outcome: 'CONFIRMED_NOT_SENT' });
                          setReason('');
                        }}
                      />
                    </Row>
                  </>
                )}
                {review?.id === item.id && (
                  <View style={{ gap: 8 }}>
                    <Txt v="bodyStrong">{review.outcome === 'CONFIRMED_SENT' ? 'Confirm sent' : 'Confirm not sent'}</Txt>
                    <Input label="Reason" multiline value={reason} editable={!save.isPending} maxLength={500} onChangeText={setReason} />
                    <Row wrap gap={6}>
                      <Button title="Back" size="sm" variant="ghost" disabled={save.isPending} onPress={() => setReview(null)} />
                      <Button
                        title="Review delivery"
                        size="sm"
                        loading={save.isPending}
                        disabled={save.isPending || reason.trim().length < 3}
                        onPress={() => save.mutate(undefined)}
                      />
                    </Row>
                  </View>
                )}
              </View>
            ))}
          </>
        ))}
    </View>
  );
}
