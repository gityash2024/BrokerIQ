'use client';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { visitInventoryDetails, visitInventoryTitle, type LedgerItem } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { qs } from '@/lib/utils';
import { Input } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { ApiErrorState } from '@/components/ui/api-error';

type Result = { items: LedgerItem[]; total: number; totalPages: number };
export function VisitPropertyPicker({
  value,
  onChange,
  purpose = 'visit',
  excluded = [],
  multiple,
}: {
  value: LedgerItem | null;
  onChange: (item: LedgerItem | null) => void;
  purpose?: 'visit' | 'photos';
  excluded?: readonly string[];
  multiple?: { values: LedgerItem[]; onChange: (items: LedgerItem[]) => void };
}) {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const term = useDebounced(search);
  const list = useInfiniteQuery({
    queryKey: ['visit-inventory-picker', user?.id, purpose, term],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Result>(
        `/inventory${qs({ page: pageParam, pageSize: 25, search: term, ...(purpose === 'photos' ? { folderMode: 'AVAILABLE', currentInventory: true } : {}) })}`,
      ),
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length + 1 : undefined),
  });
  const chosen = new Set(multiple?.values.map((item) => item.id));
  const eligible = (item: LedgerItem) => ['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN');
  const toggle = (item: LedgerItem) => {
    if (!multiple) return onChange(item);
    if (!eligible(item)) return;
    multiple.onChange(chosen.has(item.id) ? multiple.values.filter((entry) => entry.id !== item.id) : [...multiple.values, item]);
  };
  const loaded = list.data?.pages.flatMap((page) => page.items).filter((item) => !excluded.includes(item.id) && eligible(item)) ?? [];
  const selectLoaded = () => multiple?.onChange([...multiple.values, ...loaded.filter((item) => !chosen.has(item.id))]);
  if (value && !multiple)
    return (
      <div className="rounded-xl border border-brand-300 p-3">
        <p className="font-semibold">{visitInventoryTitle(value)}</p>
        <p className="text-xs text-muted">{visitInventoryDetails(value, purpose)}</p>
        <Button type="button" size="xs" variant="ghost" onClick={() => onChange(null)}>
          {purpose === 'photos' ? 'Change property' : 'Change / custom address'}
        </Button>
      </div>
    );
  return (
    <div className="space-y-2">
      {purpose === 'photos' && <p className="text-xs text-muted">Available properties · Rent &amp; Sale</p>}
      {multiple && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span role="status">{multiple.values.length} selected</span>
          <Button type="button" size="xs" variant="ghost" onClick={selectLoaded}>
            Select loaded properties
          </Button>
          {!!multiple.values.length && (
            <Button type="button" size="xs" variant="ghost" onClick={() => multiple.onChange([])}>
              Clear selection
            </Button>
          )}
          <p className="w-full text-muted">Search and load more without losing your selection.</p>
        </div>
      )}
      <Input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search properties" placeholder="House / floor / sector / address" />
      {list.isError ? (
        <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : (
        <div className="max-h-52 overflow-y-auto rounded-xl border border-line">
          {list.data?.pages
            .flatMap((page) => page.items)
            .filter((item) => !excluded.includes(item.id))
            .map((item) => (
              <button
                type="button"
                key={item.id}
                role={multiple ? 'checkbox' : undefined}
                aria-checked={multiple ? chosen.has(item.id) : undefined}
                aria-disabled={multiple && !eligible(item)}
                onClick={() => toggle(item)}
                className="block w-full border-b border-line p-3 text-left hover:bg-surface-2"
              >
                <p className="text-sm font-semibold">
                  {multiple ? (chosen.has(item.id) ? '☑ ' : '☐ ') : ''}
                  {visitInventoryTitle(item)}
                </p>
                {multiple && !eligible(item) && <p className="text-xs text-muted">Request property detail access before sharing.</p>}
                <p className="text-xs text-muted">{visitInventoryDetails(item, purpose)}</p>
              </button>
            ))}
          {list.isPending && <LoadingArtwork className="h-16" label="Loading…" />}
          {list.data?.pages[0].total === 0 && (
            <p className="p-3 text-sm text-muted">
              {purpose === 'photos' ? 'No matching available property.' : 'No matching property. Enter a custom meeting address below.'}
            </p>
          )}
          {list.hasNextPage && (
            <Button type="button" size="xs" variant="ghost" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
