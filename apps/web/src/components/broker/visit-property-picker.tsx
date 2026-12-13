'use client';
import { Video, X } from 'lucide-react';
import { ShareInventoryFilterFields } from './share-inventory-filters';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  inventoryAccessNeedsRefresh,
  readPropertySharingContext,
  type PropertySharingContext,
  inventoryAccessRefreshInterval,
  shareInventoryFilterQuery,
  matchesSharingMedia,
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
  conversationId?: string;
  value: LedgerItem | null;
  onChange: (item: LedgerItem | null) => void;
  purpose?: 'visit' | 'photos';
  excluded?: readonly string[];
  multiple?: { values: LedgerItem[]; onChange: (items: LedgerItem[]) => void };
};
export function VisitPropertyPicker(props: PickerProps) {
  const { user } = useAuth();
  const scope = JSON.stringify([
    user?.id,
    user?.organization?.id,
    user?.role,
    user?.rolePermissions ?? [],
    user?.delegatedPermissions ?? [],
    props.conversationId,
  ]);
  return <ScopedVisitPropertyPicker key={scope} {...props} />;
}
function ScopedVisitPropertyPicker({ value, onChange, purpose = 'visit', conversationId, excluded = [], multiple }: PickerProps) {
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
  const [selectedOnly, setSelectedOnly] = useState(false);
  const filterQuery = shareInventoryFilterQuery(filters);
  const filterKey = JSON.stringify(filterQuery);
  const activeFilterCount = Object.keys(filterQuery).length + (filters.media ? 1 : 0);
  const term = useDebounced(search);
  selectionFilters.current = JSON.stringify([term, filterKey, filters.media]);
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
        { ownerContext: owner },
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
    if (chosen.has(item.id)) return multiple.onChange(multiple.values.filter((entry) => entry.id !== item.id));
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
        for (const item of result.items)
          if (!excluded.includes(item.id) && eligible(item) && matchesSharingMedia(item, filters.media)) collected.set(item.id, item);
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

  const [clientContext, setClientContext] = useState<PropertySharingContext | null>(null);
  const [clientContextUnavailable, setClientContextUnavailable] = useState(false);
  const [bestFirst, setBestFirst] = useState(false);
  const contextIds = [...new Set([...(list.data?.pages.flatMap((page) => page.items) ?? []), ...(multiple?.values ?? [])].map((item) => item.id))]
    .sort()
    .join(',');
  useEffect(() => {
    let active = true;
    setClientContext(null);
    setClientContextUnavailable(false);
    if (conversationId && contextIds)
      void readPropertySharingContext((path) => api<PropertySharingContext>(path, { ownerContext: owner }), conversationId, contextIds.split(','))
        .then((value) => {
          assertAccountContext(owner);
          if (active) setClientContext(value);
        })
        .catch(() => {
          if (active) setClientContextUnavailable(true);
        });
    return () => {
      active = false;
    };
  }, [conversationId, contextIds, owner]);
  const clientFacts = new Map(clientContext?.items.map((item) => [item.id, item]));
  const visibleItems = (selectedOnly && multiple ? multiple.values : (list.data?.pages.flatMap((page) => page.items) ?? []))
    .filter(
      (item) =>
        !excluded.includes(item.id) &&
        (selectedOnly || matchesSharingMedia(item, filters.media)) &&
        !expired(item) &&
        (!selectedOnly || `${visitInventoryTitle(item)} ${visitInventoryDetails(item, purpose)}`.toLocaleLowerCase().includes(term.toLocaleLowerCase())),
    )
    .sort((a, b) => (bestFirst ? (clientFacts.get(b.id)?.match.score ?? -1) - (clientFacts.get(a.id)?.match.score ?? -1) : 0));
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
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
          <span role="status" className="sr-only">
            {multiple.values.length} selected
          </span>
          <Button
            type="button"
            size="xs"
            className="min-h-10"
            variant="ghost"
            aria-label="Select all matching properties"
            loading={selectingAll}
            disabled={selectingAll || search !== term}
            onClick={() => void selectAll()}
          >
            All
          </Button>
          <Button
            type="button"
            size="xs"
            className="min-h-10"
            variant={selectedOnly ? 'secondary' : 'ghost'}
            aria-label="Selected only"
            aria-pressed={selectedOnly}
            onClick={() => setSelectedOnly(!selectedOnly)}
          >
            Selected ({multiple.values.length})
          </Button>
          <Button type="button" size="xs" className="min-h-10" variant="secondary" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
            Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </Button>
          {!!multiple.values.length && (
            <Button
              type="button"
              size="xs"
              className="min-h-10"
              variant="ghost"
              aria-label="Clear selection"
              onClick={() => (selectionRun.current++, multiple.onChange([]))}
            >
              <X className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      )}
      {multiple && (
        <>
          {filterOpen && (
            <>
              {clientContext?.hasRequirement && (
                <Button type="button" size="xs" variant={bestFirst ? 'secondary' : 'ghost'} aria-pressed={bestFirst} onClick={() => setBestFirst(!bestFirst)}>
                  Best matches first · loaded results
                </Button>
              )}
              <ShareInventoryFilterFields value={filters} onChange={setFilters} />
            </>
          )}
        </>
      )}
      {conversationId && clientContextUnavailable && (
        <p className="text-xs text-muted">Client history is unavailable. Preview will let you review before sharing.</p>
      )}
      <Input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search properties" placeholder="House / floor / sector / address" />
      {list.isError ? (
        <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : (
        <div className="max-h-[min(52dvh,32rem)] overflow-y-auto rounded-xl border border-line">
          {selectedOnly && (
            <p className="px-3 py-2 text-xs text-muted">
              Selected properties · search within your selection. Expired access is hidden; Preview rechecks current access.
            </p>
          )}
          {visibleItems.map((item) => (
            <button
              type="button"
              key={item.id}
              role={multiple ? 'checkbox' : undefined}
              aria-checked={multiple ? chosen.has(item.id) : undefined}
              aria-disabled={multiple && !eligible(item)}
              onClick={() => toggle(item)}
              className="block w-full border-b border-line px-3 py-2.5 text-left hover:bg-surface-2"
            >
              <PickerThumbnail item={item} />
              <p className="text-sm font-semibold">
                {multiple ? (chosen.has(item.id) ? '☑ ' : '☐ ') : ''}
                {visitInventoryTitle(item)}
              </p>
              {multiple && !eligible(item) && <p className="text-xs text-muted">Request property detail access before sharing.</p>}
              <p className="text-xs text-muted">{visitInventoryDetails(item, purpose, { mediaBadge: true })}</p>
              <InventoryHighlights item={item} compact>
                <ClientShareFacts entry={clientFacts.get(item.id)} />
              </InventoryHighlights>
            </button>
          ))}
          {!list.isPending && !visibleItems.length && (selectedOnly || !!list.data?.pages[0].total) && (
            <p className="p-3 text-sm text-muted">No properties match this view. Adjust the search or filters; your selection is kept.</p>
          )}
          {!selectedOnly && list.isPending && <LoadingArtwork className="h-16" label="Loading…" />}
          {!selectedOnly && list.data?.pages[0].total === 0 && (
            <p className="p-3 text-sm text-muted">
              {purpose === 'photos' ? 'No matching available property.' : 'No matching property. Enter a custom meeting address below.'}
            </p>
          )}
          {!selectedOnly && list.hasNextPage && (
            <Button type="button" size="xs" variant="ghost" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function PickerThumbnail({ item }: { item: LedgerItem }) {
  const source = item.agentCoverPhotoUrl || item.photoUrls?.[0];
  if (source)
    return (
      // Authorized server-projected media; no third-party image optimizer receives private tokens.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key={source}
        src={source}
        alt="Property photograph"
        loading="lazy"
        referrerPolicy="no-referrer"
        className="float-left mr-2 h-14 w-12 rounded-lg object-cover"
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    );
  if (!item.videoUrls?.length) return null;
  return (
    <span role="img" aria-label="Property video" className="float-left mr-2 flex h-14 w-12 items-center justify-center rounded-lg bg-surface-2">
      <Video className="size-5 text-brand-600" aria-hidden />
    </span>
  );
}

function ClientShareFacts({ entry }: { entry?: PropertySharingContext['items'][number] }) {
  if (!entry) return null;
  const description = [
    `Matches: ${entry.match.reasons.join(', ') || 'None recorded'}`,
    `Different: ${entry.match.differences.join(', ') || 'None'}`,
    `Unknown: ${entry.match.unknown.join(', ') || 'None'}`,
  ].join('. ');
  return (
    <>
      {entry.match.total > 0 && (
        <span
          title={description}
          aria-label={description}
          className="inline-flex max-w-full items-center rounded-lg bg-surface-2 px-2 py-1 text-xs font-medium leading-4 text-muted"
        >
          Match {entry.match.matched}/{entry.match.total}
          {entry.match.differences[0] ? ` · ${entry.match.differences[0]} differs` : entry.match.unknown[0] ? ` · ${entry.match.unknown[0]} unknown` : ''}
        </span>
      )}
      {entry.lastSharedAt && (
        <span
          className="inline-flex max-w-full items-center rounded-lg bg-surface-2 px-2 py-1 text-xs font-medium leading-4 text-muted"
          title={`${entry.channel} · ${entry.status}`}
        >
          Shared {new Date(entry.lastSharedAt).toLocaleDateString('en-GB')} ·{' '}
          {entry.status === 'SENT' ? 'Sent' : entry.status === 'READ' ? 'Read' : 'Delivered'}
        </span>
      )}
    </>
  );
}
