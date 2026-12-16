'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR, type FirmWhatsAppListingPage } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { PageHeader } from '@/components/panel/shell';
import { ApiErrorState } from '@/components/ui/api-error';
import { Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';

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
    <div className="space-y-4">
      <PageHeader title="WhatsApp search listings" subtitle="Choose the published rentals your firm’s bot can show." />
      {canManage ? (
        <>
          <Input
            aria-label="Search published rentals"
            placeholder="Search property or locality"
            maxLength={100}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
          {q.isError ? (
            <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : q.isPending ? (
            <p>Loading published rentals…</p>
          ) : (
            <section className="card divide-y divide-line">
              {q.data.items.length === 0 && <p className="p-4 text-muted">No matching published rentals.</p>}
              {q.data.items.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold break-words" data-no-i18n>
                      {item.title}
                    </p>
                    <p className="text-sm text-muted">
                      {item.locality.name} · {formatINR(item.price)}/month
                    </p>
                  </div>
                  {item.whatsappBotEnabledAt && <Badge tone="success">Enabled</Badge>}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={save.isPending}
                    onClick={() => save.mutate({ id: item.id, enabled: !item.whatsappBotEnabledAt })}
                  >
                    {item.whatsappBotEnabledAt ? 'Remove from search' : 'Enable for search'}
                  </Button>
                </div>
              ))}
            </section>
          )}
          {q.data && q.data.total > q.data.pageSize && (
            <div className="flex items-center justify-between gap-3">
              <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="text-sm text-muted">Page {page}</span>
              <Button size="sm" variant="secondary" disabled={page * q.data.pageSize >= q.data.total} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          )}
        </>
      ) : (
        <p>Broker Admin access is required.</p>
      )}
    </div>
  );
}
