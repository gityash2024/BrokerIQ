'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type CoBrokeMaskedProperty, type CoBrokeShortlistView, type CoBrokeClientOption, coBrokePriceLabel, formatUiDate } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { Badge } from '@/components/ui/misc';
import { LeadPicker } from './lead-picker';
export function CoBrokeShortlists({ networkId }: { networkId: string }) {
  const owner = useRef(captureAccountContext()).current,
    [page, setPage] = useState(1),
    [selected, setSelected] = useState<string[]>([]),
    [lead, setLead] = useState<{ id: string; name?: string | null; phone: string } | null>(null),
    [days, setDays] = useState('7'),
    [title, setTitle] = useState('Property options'),
    [review, setReview] = useState(''),
    [notice, setNotice] = useState('');
  const requestKey = useRef(crypto.randomUUID());
  const properties = useQuery({
      queryKey: ['co-shortlist-properties', owner.scope, networkId, page],
      queryFn: () =>
        api<{ items: CoBrokeMaskedProperty[]; total: number; pageSize: number }>(`/cobroking/circles/${networkId}/marketplace?page=${page}`, {
          ownerContext: owner,
        }),
    }),
    list = useQuery({
      queryKey: ['co-shortlists', owner.scope, networkId],
      queryFn: () => api<CoBrokeShortlistView[]>('/cobroking/shortlists?networkId=' + networkId, { ownerContext: owner }),
    }),
    details = useQuery({
      queryKey: ['co-shortlist-detail', owner.scope, review],
      queryFn: () => api<CoBrokeShortlistView & { items: CoBrokeClientOption[] }>('/cobroking/shortlists/' + review, { ownerContext: owner }),
      enabled: !!review,
    });
  const m = useApiMutation(
    async (p: { path: string; body: unknown }) => api<CoBrokeShortlistView>(p.path, { method: 'POST', body: p.body, ownerContext: owner }),
    {
      success: 'Client options updated',
      invalidate: [['co-shortlists']],
      onSuccess: () => {
        assertAccountContext(owner);
        requestKey.current = crypto.randomUUID();
        setSelected([]);
      },
    },
  );
  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <h3 className="font-semibold">Client property options</h3>
        <p className="text-sm text-muted">
          Choose approved partner properties. The client can shortlist their choices; owner contacts, exact address, tenant suitability and grades stay private.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <LeadPicker value={lead} onChange={setLead} />
          <Input
            aria-label="Client link validity days"
            type="number"
            min={1}
            max={30}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            placeholder="Valid for days"
          />
          <Input aria-label="Internal shortlist title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
        </div>
        <p className="text-xs text-muted">{selected.length} selected · Selection stays when changing pages. Details stay current.</p>
        {properties.isError && <p role="alert">{errorMessage(properties.error)}</p>}
        <div className="divide-y divide-line">
          {properties.data?.items.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-start gap-3 py-3">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0"
                checked={selected.includes(p.id)}
                onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)))}
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {p.propertyCode} · {p.title}
                </p>
                <p className="text-xs text-muted">
                  {coBrokePriceLabel(p.price, p.purpose)} · {p.propertyType.replaceAll('_', ' ')}
                </p>
              </div>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-xs">Page {page}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={!properties.data || page * properties.data.pageSize >= properties.data.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
        <Button
          disabled={!lead || !selected.length || selected.length > 30}
          loading={m.isPending}
          onClick={() =>
            m.mutate({
              path: '/cobroking/shortlists',
              body: { clientMutationId: requestKey.current, networkId, leadId: lead!.id, title, listingIds: selected, validityDays: Number(days) },
            })
          }
        >
          Create private client link ({selected.length})
        </Button>
      </div>
      <div className="card space-y-3 p-4">
        <h3 className="font-semibold">Shared options & client choices</h3>
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {list.data?.map((l) => (
          <article key={l.id} className="space-y-2 border-b border-line pb-3">
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-semibold">{l.title}</p>
              <Badge>{l.revokedAt ? 'Revoked' : new Date(l.expiresAt) < new Date() ? 'Expired' : 'Active'}</Badge>
            </div>
            <p className="text-xs text-muted">Until {formatUiDate(l.expiresAt)}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setReview(review === l.id ? '' : l.id)}>
                Review choices
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!!l.revokedAt}
                onClick={() => void navigator.clipboard.writeText(l.url).then(() => setNotice('Link copied.'))}
              >
                Copy link
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!!l.revokedAt}
                onClick={() => {
                  if (navigator.share) void navigator.share({ title: 'Property options', url: l.url }).catch(() => {});
                  else void navigator.clipboard.writeText(l.url).then(() => setNotice('Link copied.'));
                }}
              >
                Share
              </Button>
              <Button
                size="sm"
                variant="dangerOutline"
                disabled={!!l.revokedAt}
                onClick={() => {
                  if (confirm('Revoke this client link?')) m.mutate({ path: '/cobroking/shortlists/' + l.id + '/revoke', body: {} });
                }}
              >
                Revoke
              </Button>
            </div>
            {review === l.id &&
              details.data?.items.map((p) => (
                <p key={p.key} className="rounded bg-surface-2 p-2 text-sm">
                  {p.selected ? '✓ Selected' : '○ Not selected'} · {p.propertyCode} · {coBrokePriceLabel(p.price, p.purpose)}
                </p>
              ))}
          </article>
        ))}
        {!list.data?.length && <p className="text-sm text-muted">No client options shared yet.</p>}
      </div>
    </div>
  );
}
