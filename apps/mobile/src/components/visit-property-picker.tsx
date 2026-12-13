import { InventoryHighlights, InventoryMediaThumbnail } from './inventory-highlights';
import { ShareInventoryFilterFields } from './share-inventory-filters';
import { InlineLoader } from '@/components/request-loader';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { CheckCheck, X } from 'lucide-react-native';

import { ScrollView } from '@/components/keyboard-scroll-view';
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
import { api, qs, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { useInventoryAccessClock } from '@/lib/use-inventory-access-clock';
import { Button, ErrorView, Input, PressableScale, Txt } from '@/ui';

type Result = { items: LedgerItem[]; total: number; totalPages: number };
export function VisitPropertyPicker({
  open,
  value,
  onChange,
  purpose = 'visit',
  excluded = [],
  multiple,
  fill = false,
  conversationId,
}: {
  open: boolean;
  conversationId?: string;
  /** Inbox owns a full-height sheet; other pickers retain their existing layout. */
  fill?: boolean;
  value: LedgerItem | null;
  onChange: (item: LedgerItem | null) => void;
  purpose?: 'visit' | 'photos';
  excluded?: readonly string[];
  multiple?: { values: LedgerItem[]; onChange: (items: LedgerItem[]) => void };
}) {
  const { c } = useTheme();
  const { user } = useAuth();
  const accountKey = JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions ?? [], user?.delegatedPermissions ?? []]);
  const owner = useMemo(() => captureAccountContext(), [accountKey]);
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
  selectionFilters.current = JSON.stringify([owner.scope, owner.epoch, term, filterKey, filters.media]);
  const list = useInfiniteQuery({
    queryKey: ['visit-inventory-picker', user?.id, owner.scope, owner.epoch, purpose, term, filterKey],
    initialPageParam: 1,
    enabled: open,
    queryFn: ({ pageParam }) =>
      api<Result>(
        `/inventory${qs({ page: pageParam, pageSize: 25, search: term, ...filterQuery, ...(purpose === 'photos' ? { folderMode: 'AVAILABLE', currentInventory: true } : {}) })}`,
        { ownerContext: owner },
      ),
    getNextPageParam: (last, pages) => (pages.length < last.totalPages ? pages.length + 1 : undefined),
    refetchInterval: (query) => inventoryAccessRefreshInterval(query.state.data?.pages.flatMap((page) => page.items) ?? []),
  });
  const cached = list.data?.pages.flatMap((page) => page.items) ?? [];
  const accessNow = useInventoryAccessClock(value ? [...cached, value] : cached);
  const chosen = new Set(multiple?.values.map((item) => item.id));
  const eligible = (item: LedgerItem) => !inventoryAccessNeedsRefresh(item, accessNow) && ['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN');
  const toggle = (item: LedgerItem) => {
    if (inventoryAccessNeedsRefresh(item, accessNow)) return;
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
        !inventoryAccessNeedsRefresh(item, accessNow) &&
        (!selectedOnly || `${visitInventoryTitle(item)} ${visitInventoryDetails(item, purpose)}`.toLocaleLowerCase().includes(term.toLocaleLowerCase())),
    )
    .sort((a, b) => (bestFirst ? (clientFacts.get(b.id)?.match.score ?? -1) - (clientFacts.get(a.id)?.match.score ?? -1) : 0));
  if (value && !multiple && inventoryAccessNeedsRefresh(value, accessNow))
    return (
      <>
        <Txt color="muted">Property access expired. Select the property again.</Txt>
        <Button title={purpose === 'photos' ? 'Change property' : 'Change / custom address'} variant="secondary" onPress={() => onChange(null)} />
      </>
    );
  if (value && !multiple)
    return (
      <>
        <Txt v="bodyStrong">{visitInventoryTitle(value)}</Txt>
        <Txt v="caption" color="muted">
          {visitInventoryDetails(value, purpose)}
        </Txt>
        {!inventoryAccessNeedsRefresh(value, accessNow) && <InventoryHighlights item={value} />}
        <Button title={purpose === 'photos' ? 'Change property' : 'Change / custom address'} variant="secondary" onPress={() => onChange(null)} />
      </>
    );
  const content = (
    <>
      {purpose === 'photos' && !fill && (
        <Txt v="caption" color="muted">
          Available properties · Rent & Sale
        </Txt>
      )}
      {multiple && (
        <>
          {!fill && (
            <Txt v="caption" color="muted">
              {multiple.values.length} selected · Search and load more without losing your selection.
            </Txt>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: fill ? 4 : 8, alignItems: 'center' }}>
            <Button
              size="sm"
              title={fill ? 'All' : 'Select all matching properties'}
              icon={fill ? <CheckCheck size={16} color={c.primary} /> : undefined}
              accessibilityLabel="Select all matching properties"
              variant="secondary"
              loading={selectingAll}
              disabled={selectingAll}
              onPress={() => void selectAll()}
              style={fill ? { minHeight: 44, paddingHorizontal: 8 } : { maxWidth: '78%' }}
            />
            <Button
              size="sm"
              title={`Filters${activeFilterCount ? ` (${activeFilterCount})` : ''}`}
              variant="secondary"
              style={fill ? { minHeight: 44, paddingHorizontal: 8 } : undefined}
              accessibilityState={{ expanded: filterOpen }}
              onPress={() => setFilterOpen(!filterOpen)}
            />
            <Button
              size="sm"
              title={fill ? `Selected (${multiple.values.length})` : 'Selected only'}
              accessibilityLabel="Selected only"
              accessibilityState={{ selected: selectedOnly }}
              variant={selectedOnly ? 'secondary' : 'ghost'}
              onPress={() => setSelectedOnly(!selectedOnly)}
            />
            {!!multiple.values.length && (
              <Button
                size="sm"
                title={fill ? undefined : 'Clear selection'}
                icon={fill ? <X size={18} color={c.muted} /> : undefined}
                accessibilityLabel="Clear selection"
                style={fill ? { width: 44, minHeight: 44, paddingHorizontal: 0 } : undefined}
                variant="ghost"
                onPress={() => (selectionRun.current++, multiple.onChange([]))}
              />
            )}
          </View>
        </>
      )}
      {multiple &&
        filterOpen &&
        (fill ? (
          <ScrollView style={{ maxHeight: 210 }}>
            {clientContext?.hasRequirement && (
              <Button
                title="Best matches first · loaded results"
                variant={bestFirst ? 'secondary' : 'ghost'}
                accessibilityState={{ selected: bestFirst }}
                onPress={() => setBestFirst(!bestFirst)}
              />
            )}
            <ShareInventoryFilterFields value={filters} onChange={setFilters} />
          </ScrollView>
        ) : (
          <ShareInventoryFilterFields value={filters} onChange={setFilters} />
        ))}
      <Input value={search} onChangeText={setSearch} accessibilityLabel="Search properties" placeholder="House / floor / sector / address" />
      {list.isError ? (
        <ErrorView error={list.error} />
      ) : (
        <ScrollView nestedScrollEnabled style={fill ? { flex: 1, minHeight: 0 } : { maxHeight: 170 }}>
          {visibleItems.map((item) => (
            <PressableScale
              key={item.id}
              accessibilityRole={multiple ? 'checkbox' : 'button'}
              accessibilityState={multiple ? { checked: chosen.has(item.id), disabled: !eligible(item) } : undefined}
              onPress={() => toggle(item)}
              style={{ paddingHorizontal: 10, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.line }}
            >
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <InventoryMediaThumbnail item={item} width={48} height={50} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt v="bodyStrong">
                    {multiple ? (chosen.has(item.id) ? '☑ ' : '☐ ') : ''}
                    {visitInventoryTitle(item)}
                  </Txt>
                  {multiple && !eligible(item) && (
                    <Txt v="caption" color="muted">
                      Request property detail access before sharing.
                    </Txt>
                  )}
                  <Txt v="caption" color="muted">
                    {visitInventoryDetails(item, purpose, { mediaBadge: true })}
                  </Txt>
                </View>
              </View>
              <View style={{ marginTop: 6 }}>
                <InventoryHighlights item={item} style={{ gap: 4 }}>
                  <ClientShareFacts entry={clientFacts.get(item.id)} />
                </InventoryHighlights>
              </View>
            </PressableScale>
          ))}
          {!list.isPending && !visibleItems.length && (selectedOnly || !!list.data?.pages[0].total) && (
            <Txt color="muted">No properties match this view. Adjust the search or filters; your selection is kept.</Txt>
          )}
          {!selectedOnly && list.isPending && <InlineLoader />}
          {!selectedOnly && list.data?.pages[0].total === 0 && (
            <Txt color="muted">{purpose === 'photos' ? 'No matching available property.' : 'No matching property. Enter a custom meeting address below.'}</Txt>
          )}
          {!selectedOnly && list.hasNextPage && (
            <Button title="Load more" variant="secondary" loading={list.isFetchingNextPage} onPress={() => list.fetchNextPage()} />
          )}
        </ScrollView>
      )}
    </>
  );
  return fill ? <View style={{ flex: 1, minHeight: 0, gap: 6 }}>{content}</View> : content;
}

function ClientShareFacts({ entry }: { entry?: PropertySharingContext['items'][number] }) {
  const { c } = useTheme();
  if (!entry) return null;
  const description = [
    `Matches: ${entry.match.reasons.join(', ') || 'None recorded'}`,
    `Different: ${entry.match.differences.join(', ') || 'None'}`,
    `Unknown: ${entry.match.unknown.join(', ') || 'None'}`,
  ].join('. ');
  return (
    <>
      {entry.match.total > 0 && (
        <View
          accessible
          accessibilityLabel={description}
          style={{ maxWidth: '100%', borderRadius: 8, backgroundColor: c.surface2, paddingHorizontal: 7, paddingVertical: 4 }}
        >
          <Txt v="caption" color="muted" style={{ flexShrink: 1 }}>
            Match {entry.match.matched}/{entry.match.total}
            {entry.match.differences[0] ? ` · ${entry.match.differences[0]} differs` : entry.match.unknown[0] ? ` · ${entry.match.unknown[0]} unknown` : ''}
          </Txt>
        </View>
      )}
      {entry.lastSharedAt && (
        <View style={{ maxWidth: '100%', borderRadius: 8, backgroundColor: c.surface2, paddingHorizontal: 7, paddingVertical: 4 }}>
          <Txt v="caption" color="muted">
            Shared {new Date(entry.lastSharedAt).toLocaleDateString('en-GB')} ·{' '}
            {entry.status === 'SENT' ? 'Sent' : entry.status === 'READ' ? 'Read' : 'Delivered'}
          </Txt>
        </View>
      )}
    </>
  );
}
