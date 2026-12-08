'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { DealInventoryOption } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { qs } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';

/** Permission-filtered CRM inventory is a separate link from an existing published listing. */
export function DealInventoryPicker({
  value,
  selectedId,
  onChange,
}: {
  value: DealInventoryOption | null;
  selectedId: string;
  onChange: (value: DealInventoryOption | null) => void;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [term, setTerm] = useState(''),
    [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const q = useQuery({
    queryKey: ['deal-inventory-options', term, page],
    queryFn: () => api<{ items: DealInventoryOption[]; totalPages: number }>(`/deals/property-options${qs({ search: term, page, pageSize: 12 })}`),
    enabled: open,
  });
  return (
    <>
      <Field label="Inventory property (optional)">
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 break-words text-sm" data-no-i18n>
            {value ? `${value.propertyCode}${value.sector ? ` · ${value.sector}` : ''}` : selectedId || '—'}
          </p>
          <Button size="sm" variant="ghost" aria-label="Choose inventory property" onClick={() => setOpen(true)}>
            Choose
          </Button>
          {!!selectedId && (
            <Button size="icon-sm" variant="ghost" aria-label="Clear inventory property" onClick={() => onChange(null)}>
              <X className="size-4" />
            </Button>
          )}
        </div>
      </Field>
      <Dialog open={open} title="Inventory property" onOpenChange={setOpen}>
        <div className="space-y-3">
          <Input
            aria-label="Search inventory properties"
            placeholder="Search inventory properties"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {q.isError ? (
            <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : q.isPending ? (
            <p role="status">Loading properties…</p>
          ) : !q.data?.items.length ? (
            <p className="text-sm text-muted">No matching properties</p>
          ) : (
            <div className="divide-y divide-line">
              {q.data.items.map((item) => (
                <button
                  key={item.id}
                  className="block min-h-12 w-full py-2 text-start hover:bg-surface-2"
                  onClick={() => {
                    onChange(item);
                    setOpen(false);
                  }}
                >
                  <span className="block break-words font-semibold" data-no-i18n>
                    {item.propertyCode}
                  </span>
                  <span className="block text-xs text-muted" data-no-i18n>
                    {[item.sector, item.propertyType, item.bhk && `${item.bhk} BHK`].filter(Boolean).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          )}
          {(q.data?.totalPages ?? 0) > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button size="sm" variant="ghost" disabled={page <= 1 || q.isFetching} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="text-xs" data-no-i18n>
                {page} / {q.data?.totalPages}
              </span>
              <Button size="sm" variant="ghost" disabled={page >= (q.data?.totalPages ?? 1) || q.isFetching} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
