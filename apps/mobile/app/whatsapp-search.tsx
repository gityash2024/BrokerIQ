import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR, type FirmWhatsAppListingPage } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { Badge, Button, Card, ErrorView, Header, Input, Loader, Row, Screen, Txt } from '@/ui';

export default function WhatsAppSearchSettings() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const canManage = user?.role === 'BROKER_ADMIN';
  const q = useQuery({
    queryKey: ['firm-whatsapp-listings', user?.id, user?.organizationId, search, page],
    queryFn: () => api<FirmWhatsAppListingPage>(`/broker/whatsapp-search/listings?q=${encodeURIComponent(search)}&page=${page}`),
    enabled: canManage,
  });
  const save = useApiMutation(
    ({ id, enabled }: { id: string; enabled: boolean }) => api(`/broker/whatsapp-search/listings/${id}`, { method: 'PUT', body: { enabled } }),
    {
      success: 'WhatsApp search updated',
      invalidate: [['firm-whatsapp-listings']],
    },
  );
  return (
    <Screen edges={['top', 'bottom']} keyboard>
      <Header title="WhatsApp search listings" subtitle="Choose the published rentals your firm’s bot can show." />
      {canManage ? (
        <>
          <Input
            accessibilityLabel="Search published rentals"
            placeholder="Search property or locality"
            maxLength={100}
            value={search}
            onChangeText={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          {q.isError ? (
            <ErrorView error={q.error} onRetry={() => q.refetch()} />
          ) : q.isPending ? (
            <Loader />
          ) : (
            <>
              {q.data.items.length === 0 && <Txt color="muted">No matching published rentals.</Txt>}
              {q.data.items.map((item) => (
                <Card key={item.id} style={{ padding: 14, gap: 8, marginTop: 10 }}>
                  <Txt v="bodyStrong" translate={false}>
                    {item.title}
                  </Txt>
                  <Txt color="muted">
                    {item.locality.name} · {formatINR(item.price)}/month
                  </Txt>
                  <Row wrap>
                    {item.whatsappBotEnabledAt && <Badge label="Enabled" />}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={save.isPending}
                      title={item.whatsappBotEnabledAt ? 'Remove from search' : 'Enable for search'}
                      onPress={() => save.mutate({ id: item.id, enabled: !item.whatsappBotEnabledAt })}
                    />
                  </Row>
                </Card>
              ))}
            </>
          )}
          {q.data && q.data.total > q.data.pageSize && (
            <Row justify="space-between" style={{ marginTop: 12 }}>
              <Button size="sm" variant="secondary" disabled={page === 1} title="Previous" onPress={() => setPage(page - 1)} />
              <Txt color="muted">Page {page}</Txt>
              <Button size="sm" variant="secondary" disabled={page * q.data.pageSize >= q.data.total} title="Next" onPress={() => setPage(page + 1)} />
            </Row>
          )}
        </>
      ) : (
        <Txt>Broker Admin access is required.</Txt>
      )}
    </Screen>
  );
}
