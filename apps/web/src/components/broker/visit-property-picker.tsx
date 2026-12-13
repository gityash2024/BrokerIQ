'use client';
import { ShareInventoryFilterFields } from './share-inventory-filters';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  inventoryAccessNeedsRefresh,
  inventoryAccessRefreshInterval,
  shareInventoryFilterQuery,
  type ShareInventoryFilters,
  visitInventoryDetails,
  visitInventoryTitle,
  type LedgerItem,
} from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { qs } from '@/lib/utils';
import { Input } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { InventoryHighlights } from './inventory-highlights';
import { useInventoryAccessClock } from '@/lib/use-inventory-access-clock';
import { ApiErrorState } from '@/components/ui/api-error';

type Result = { items: LedgerItem[]; total: number; totalPages: number };
type PickerProps = {
  value: LedgerItem | null;
  onChange: (item: LedgerItem | null) => void;
  purpose?: 'visit' | 'photos';
  excluded?: readonly string[];
  multiple?: { values: LedgerItem[]; onChange: (items: LedgerItem[]) => void };
};
export function VisitPropertyPicker(props: PickerProps) {
  const { user } = useAuth();
  const scope = JSON.stringify([user?.id, user?.organization?.id, user?.role, user?.rolePermissions ?? [], user?.delegatedPermissions ?? []]);
  return <ScopedVisitPropertyPicker key={scope} {...props} />;
}
function ScopedVisitPropertyPicker({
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
  const owner = useRef(captureAccountContext()).current;
  const selectionRun = useRef(0);
  const [selectingAll, setSelectingAll] = useState(false);
  const selectionFilters = useRef('');
  useEffect(
    () => () => {
      selectionRun.current++;
    },
    [],
  );
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ShareInventoryFilters>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const filterQuery = shareInventoryFilterQuery(filters);
  const filterKey = JSON.stringify(filterQuery);
  const term = useDebounced(search);
  selectionFilters.current = JSON.stringify([term, filterKey]);
  const list = useInfiniteQuery({
    queryKey: [
      'visit-inventory-picker',
      user?.id,
      user?.organization?.id,
      user?.role,
      user?.rolePermissions,
      user?.delegatedPermissions,
      purpose,
      term,
      filterKey,
    ],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<Result>(
        `/inventory${qs({ page: pageParam, pageSize: 25, search: term, ...filterQuery, ...(purpose === 'photos' ? { folderMode: 'AVAILABLE', currentInventory: true } : {}) })}`,
      ),
    refetchInterval: (state) => inventoryAccessRefreshInterval(state.state.data?.pages.flatMap((p) => p.items) ?? []),
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length + 1 : undefined),
  });
  const clock = useInventoryAccessClock([...(list.data?.pages.flatMap((p) => p.items) ?? []), ...(value ? [value] : []), ...(multiple?.values ?? [])]);
  const expired = (item: LedgerItem) => inventoryAccessNeedsRefresh(item, clock);
  const safeValue = value && !expired(value) ? value : null;
  const chosen = new Set(multiple?.values.map((item) => item.id));
  const eligible = (item: LedgerItem) => !expired(item) && ['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN');
  const toggle = (item: LedgerItem) => {
    selectionRun.current++;
    if (!multiple) return onChange(item);
    if (!eligible(item)) return;
    multiple.onChange(chosen.has(item.id) ? multiple.values.filter((entry) => entry.id !== item.id) : [...multiple.values, item]);
  };
  async function selectAll() {
    if (!multiple || selectingAll || search !== term) return;
    const run = ++selectionRun.current,
      fingerprint = selectionFilters.current;
    const collected = new Map(multiple.values.map((item) => [item.id, item]));
    setSelectingAll(true);
    try {
      for (let page = 1; ; page++) {
        assertAccountContext(owner);
        const result = await api<Result>(
          `/inventory${qs({ page, pageSize: 100, search: term, ...filterQuery, ...(purpose === 'photos' ? { folderMode: 'AVAILABLE', currentInventory: true } : {}) })}`,
          { ownerContext: owner },
        );
        if (selectionFilters.current !== fingerprint || selectionRun.current !== run) return;
        for (const item of result.items) if (!excluded.includes(item.id) && eligible(item)) collected.set(item.id, item);
        if (page >= result.totalPages) break;
      }
      assertAccountContext(owner);
      multiple.onChange([...collected.values()]);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSelectingAll(false);
    }
  }

  if (value && !multiple)
    return (
      <div className="rounded-xl border border-brand-300 p-3">
        {safeValue ? (
          <>
            <p className="font-semibold">{visitInventoryTitle(safeValue)}</p>
            <p className="text-xs text-muted">{visitInventoryDetails(safeValue, purpose)}</p>
            <InventoryHighlights item={safeValue} />
          </>
        ) : (
          <p role="status" className="text-sm text-muted">
            Property access expired. Select the property again.
          </p>
        )}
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
          <Button type="button" size="xs" variant="ghost" loading={selectingAll} disabled={selectingAll} onClick={() => void selectAll()}>
            Select all matching properties
          </Button>
          {!!multiple.values.length && (
            <Button type="button" size="xs" variant="ghost" onClick={() => (selectionRun.current++, multiple.onChange([]))}>
              Clear selection
            </Button>
          )}
        </div>
      )}
      {multiple && (
        <>
          <Button type="button" size="xs" variant="secondary" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
            Filters{Object.keys(filterQuery).length ? ` (${Object.keys(filterQuery).length})` : ''}
          </Button>
          {filterOpen && <ShareInventoryFilterFields value={filters} onChange={setFilters} />}
        </>
      )}
      <Input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search properties" placeholder="House / floor / sector / address" />
      {list.isError ? (
        <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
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
                className="block w-full border-b border-line px-3 py-2.5 text-left hover:bg-surface-2"
              >
                <p className="text-sm font-semibold">
                  {multiple ? (chosen.has(item.id) ? '☑ ' : '☐ ') : ''}
                  {visitInventoryTitle(item)}
                </p>
                {multiple && !eligible(item) && <p className="text-xs text-muted">Request property detail access before sharing.</p>}
                <p className="text-xs text-muted">{visitInventoryDetails(item, purpose, { mediaBadge: true })}</p>
                <InventoryHighlights item={item} />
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
