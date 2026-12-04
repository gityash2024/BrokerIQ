'use client';
import { formatUiDate } from '@brokeriq/shared';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/panel/shell';
import { ApiErrorState } from '@/components/ui/api-error';
import { Empty } from '@/components/ui/misc';
import { LoadingArtwork } from '@/components/ui/request-loader';
export default function Enquiries() {
  const q = useQuery({ queryKey: ['admin-enquiries'], queryFn: () => api<any>('/enquiries/admin/all') });
  return (
    <>
      <PageHeader title="Customer enquiries" subtitle="Enquiries sent through public rental listings" />
      {q.error ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending ? (
        <LoadingArtwork className="h-36" label="Loading customer enquiries" />
      ) : !(q.data?.items ?? q.data ?? []).length ? (
        <Empty title="No customer enquiries yet" text="Enquiries from public rental listings will appear here." />
      ) : (
        <div className="card divide-y divide-line">
          {(q.data?.items ?? q.data ?? []).map((r: any) => (
            <div key={r.id} className="flex flex-wrap justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-semibold">{r.listing?.title ?? r.name}</p>
                <p className="mt-1 text-xs text-muted">{r.message || r.status}</p>
              </div>
              <time className="text-xs text-muted">{formatUiDate(new Date(r.createdAt))}</time>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
