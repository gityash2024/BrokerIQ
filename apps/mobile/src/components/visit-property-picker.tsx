import { InlineLoader } from '@/components/request-loader';
import { useState } from 'react';

import { ScrollView } from '@/components/keyboard-scroll-view';
import { useInfiniteQuery } from '@tanstack/react-query';
import { visitInventoryDetails, visitInventoryTitle, type LedgerItem } from '@brokeriq/shared';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Button, ErrorView, Input, PressableScale, Txt } from '@/ui';

type Result = { items: LedgerItem[]; total: number; totalPages: number };
export function VisitPropertyPicker({
  open,
  value,
  onChange,
  purpose = 'visit',
  excluded = [],
  multiple,
}: {
  open: boolean;
  value: LedgerItem | null;
  onChange: (item: LedgerItem | null) => void;
  purpose?: 'visit' | 'photos';
  excluded?: readonly string[];
  multiple?: { values: LedgerItem[]; onChange: (items: LedgerItem[]) => void };
}) {
  const { c } = useTheme();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const term = useDebounced(search);
  const list = useInfiniteQuery({
    queryKey: ['visit-inventory-picker', user?.id, purpose, term],
    initialPageParam: 1,
    enabled: open,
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
      <>
        <Txt v="bodyStrong">{visitInventoryTitle(value)}</Txt>
        <Txt v="caption" color="muted">
          {visitInventoryDetails(value, purpose)}
        </Txt>
        <Button title={purpose === 'photos' ? 'Change property' : 'Change / custom address'} variant="secondary" onPress={() => onChange(null)} />
      </>
    );
  return (
    <>
      {purpose === 'photos' && (
        <Txt v="caption" color="muted">
          Available properties · Rent & Sale
        </Txt>
      )}
      {multiple && (
        <>
          <Txt v="caption">{multiple.values.length} selected · Search and load more without losing your selection.</Txt>
          <Button title="Select loaded properties" variant="secondary" onPress={selectLoaded} />
          {!!multiple.values.length && <Button title="Clear selection" variant="ghost" onPress={() => multiple.onChange([])} />}
        </>
      )}
      <Input value={search} onChangeText={setSearch} accessibilityLabel="Search properties" placeholder="House / floor / sector / address" />
      {list.isError ? (
        <ErrorView error={list.error} />
      ) : (
        <ScrollView nestedScrollEnabled style={{ maxHeight: 220 }}>
          {list.data?.pages
            .flatMap((page) => page.items)
            .filter((item) => !excluded.includes(item.id))
            .map((item) => (
              <PressableScale
                key={item.id}
                accessibilityRole={multiple ? 'checkbox' : 'button'}
                accessibilityState={multiple ? { checked: chosen.has(item.id), disabled: !eligible(item) } : undefined}
                onPress={() => toggle(item)}
                style={{ padding: 12, borderBottomWidth: 1, borderColor: c.line }}
              >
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
                  {visitInventoryDetails(item, purpose)}
                </Txt>
              </PressableScale>
            ))}
          {list.isPending && <InlineLoader />}
          {list.data?.pages[0].total === 0 && (
            <Txt color="muted">{purpose === 'photos' ? 'No matching available property.' : 'No matching property. Enter a custom meeting address below.'}</Txt>
          )}
          {list.hasNextPage && <Button title="Load more" variant="secondary" loading={list.isFetchingNextPage} onPress={() => list.fetchNextPage()} />}
        </ScrollView>
      )}
    </>
  );
}
