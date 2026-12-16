'use client';

import { useState } from 'react';
import { useRouteState } from '@/lib/navigation';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useQuery } from '@tanstack/react-query';
import { Flag, Star } from 'lucide-react';
import { LOCALITY_REVIEW_DIMENSIONS, type LocalityReviewRecord } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { patch, post, useApiMutation } from '@/lib/hooks';
import { formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Segmented } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge, Empty } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';
import { Dialog } from '@/components/ui/dialog';

type Review = LocalityReviewRecord & { openReportCount: number; locality: { name: string; slug: string } };
type Report = { id: string; reason: string; details: string | null; createdAt: string };

export default function LocalityReviewsAdmin() {
  const [status, setStatus] = useRouteState('locality-reviews.status', 'PENDING');
  const [reportsFor, setReportsFor] = useState<Review | null>(null);
  const reported = status === 'REPORTED';
  const q = useQuery({
    queryKey: ['admin-loc-reviews', status],
    queryFn: () => api<Review[]>(`/admin/locality-reviews?status=${reported ? 'APPROVED&reported=true' : status}`),
  });
  const reports = useQuery({
    queryKey: ['admin-loc-review-reports', reportsFor?.id],
    enabled: !!reportsFor,
    queryFn: () => api<Report[]>(`/admin/locality-reviews/${reportsFor!.id}/reports`),
  });
  const invalidate = [['admin-loc-reviews'], ['admin-loc-review-reports']];
  const act = useApiMutation(
    (b: { id: string; revision: number; status: 'APPROVED' | 'REJECTED' }) =>
      patch(`/admin/locality-reviews/${b.id}`, { status: b.status, revision: b.revision }),
    { success: 'Review updated', invalidate, onSuccess: () => setReportsFor(null) },
  );
  const dismiss = useApiMutation(({ id, revision }: Pick<Review, 'id' | 'revision'>) => post(`/admin/locality-reviews/${id}/reports/dismiss`, { revision }), {
    success: 'Reports dismissed',
    invalidate,
    onSuccess: () => setReportsFor(null),
  });
  const busy = act.isPending || dismiss.isPending;
  return (
    <>
      <PageHeader title="Locality & society reviews" subtitle="Review resident feedback before it appears on locality and property pages." />
      <Segmented
        value={status}
        onChange={setStatus}
        className="mb-4"
        options={[
          { value: 'PENDING', label: 'Pending' },
          { value: 'REPORTED', label: 'Reported' },
          { value: 'APPROVED', label: 'Approved' },
          { value: 'REJECTED', label: 'Rejected' },
        ]}
      />
      {q.isLoading ? (
        <LoadingArtwork className="h-40" />
      ) : q.isError ? (
        <ApiErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data?.length ? (
        <Empty icon={<Star className="size-6" />} title={reported ? 'No open reports' : 'No reviews'} />
      ) : (
        <div className="space-y-3">
          {q.data.map((r) => (
            <div key={r.id} className="card space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {r.locality.name}
                  {r.societyName ? ` · ${r.societyName}` : ''}
                </p>
                <span className="text-xs text-muted">
                  {formatDate(r.createdAt)}
                  {r.isResident ? ' · Resident' : ''}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {LOCALITY_REVIEW_DIMENSIONS.map(([key, label]) => (
                  <Badge key={key}>
                    {label} {r[key]}★
                  </Badge>
                ))}
              </div>
              {r.pros && <p>👍 {r.pros}</p>}
              {r.cons && <p>👎 {r.cons}</p>}
              <div className="flex flex-wrap gap-2">
                {r.status !== 'APPROVED' && (
                  <Button size="sm" disabled={busy} onClick={() => act.mutate({ ...r, status: 'APPROVED' })}>
                    Approve
                  </Button>
                )}
                {r.status !== 'REJECTED' && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => act.mutate({ ...r, status: 'REJECTED' })}>
                    {r.status === 'APPROVED' ? 'Hide' : 'Reject'}
                  </Button>
                )}
                {!!r.openReportCount && (
                  <Button size="sm" variant="secondary" onClick={() => setReportsFor(r)}>
                    <Flag className="size-4" /> {r.openReportCount === 1 ? '1 report' : `${r.openReportCount} reports`}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {reportsFor && (
        <Dialog
          open
          title="Reports on review"
          onOpenChange={(open) => !open && !busy && setReportsFor(null)}
          footer={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy || !reports.data?.length} onClick={() => dismiss.mutate(reportsFor)}>
                Dismiss reports
              </Button>
              <Button disabled={busy || !reports.data?.length} onClick={() => act.mutate({ ...reportsFor, status: 'REJECTED' })}>
                Hide review
              </Button>
            </div>
          }
        >
          {reports.isLoading ? (
            <LoadingArtwork className="h-24" />
          ) : reports.isError ? (
            <ApiErrorState error={reports.error} onRetry={() => void reports.refetch()} />
          ) : !reports.data?.length ? (
            <p className="text-sm text-muted">No open reports.</p>
          ) : (
            <ul className="space-y-3">
              {reports.data.map((report) => (
                <li key={report.id} className="rounded-xl border border-line p-3">
                  <p className="font-semibold">
                    {report.reason} · {formatDate(report.createdAt)}
                  </p>
                  {report.details && <p className="mt-1 break-words text-sm text-muted">{report.details}</p>}
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
    </>
  );
}
