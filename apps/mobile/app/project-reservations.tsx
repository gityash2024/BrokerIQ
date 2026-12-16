import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react-native';
import { formatINR, projectReservationLabels, projectScope, type ProjectReservationRecord } from '@brokeriq/shared';
import { api, post } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, Empty, ErrorView, Header, Loader, Row, Screen, Txt } from '@/ui';

export default function ProjectReservations() {
  const { c } = useTheme();
  const rows = useQuery({ queryKey: ['my-sale-project-reservations'], queryFn: () => api<ProjectReservationRecord[]>('/me/project-reservations') });
  const action = useMutation({
    mutationFn: ({ id, operation }: { id: string; operation: 'checkout' | 'cancel' }) =>
      post<{ url?: string }>(`/me/project-reservations/${id}/${operation}`, {}),
    onSuccess: async (row) => {
      if (row.url) await Linking.openURL(row.url);
      else await rows.refetch();
    },
    onError: showError,
  });
  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        title="Project reservations"
        subtitle="Booking requests and payments"
        right={<Button size="sm" variant="secondary" title="Browse" onPress={() => router.push('/sale-projects')} />}
      />
      {rows.isPending ? (
        <Loader />
      ) : rows.isError ? (
        <ErrorView error={rows.error} onRetry={() => rows.refetch()} />
      ) : !rows.data?.length ? (
        <Empty icon={<Building2 size={28} color={c.brand} />} title="No project reservations yet" />
      ) : (
        rows.data.map((row) => {
          const seller = row.unit.tower.project.sellerAccount;
          return (
            <Card key={row.id} style={{ padding: 14, gap: 8, marginBottom: 10 }}>
              <Txt v="bodyStrong">{projectScope(row)}</Txt>
              <Txt v="small" color="muted">
                Booking amount {formatINR(row.bookingPaise / 100)}
              </Txt>
              {row.status === 'HELD' && row.holdUntil && <Txt v="small">Hold until {new Date(row.holdUntil).toLocaleString('en-IN')}</Txt>}
              {row.status === 'HELD' && seller && (
                <Txt v="caption" color="muted">
                  {seller.liveMode ? 'Payee' : 'Sandbox payee'} · {seller.sellerName}
                </Txt>
              )}
              {row.payment?.status === 'REVIEW' && (
                <Txt v="small" color="muted">
                  Your payment is under review.
                </Txt>
              )}
              <Row wrap gap={8}>
                <Badge label={projectReservationLabels[row.status]} color={c.brand} />
                {row.status === 'REQUESTED' && (
                  <Button
                    title="Withdraw"
                    size="sm"
                    variant="secondary"
                    disabled={action.isPending}
                    onPress={() => action.mutate({ id: row.id, operation: 'cancel' })}
                  />
                )}
                {row.status === 'HELD' && seller && (
                  <Button
                    title={seller.liveMode ? 'Pay booking amount' : 'Open test checkout'}
                    size="sm"
                    disabled={action.isPending}
                    onPress={() => action.mutate({ id: row.id, operation: 'checkout' })}
                  />
                )}
              </Row>
            </Card>
          );
        })
      )}
      {!!rows.data?.length && (
        <View>
          <Button title="Refresh status" variant="secondary" onPress={() => void rows.refetch()} />
        </View>
      )}
    </Screen>
  );
}
