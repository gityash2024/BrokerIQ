import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react-native';
import type { DealInventoryOption } from '@brokeriq/shared';
import { api, qs } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { Button, ErrorView, IconBtn, Input, Loader, PressableScale, Row, Sheet, Txt } from '@/ui';

/** Uses the permission-filtered CRM inventory. It never creates or republishes a listing. */
export function DealInventoryPicker({
  value,
  selectedId,
  onChange,
  disabled,
}: {
  value: DealInventoryOption | null;
  selectedId: string;
  onChange: (value: DealInventoryOption | null) => void;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1);
  const term = useDebounced(search.trim());
  useEffect(() => setPage(1), [term]);
  const q = useQuery({
    queryKey: ['deal-inventory-options', term, page],
    queryFn: () => api<{ items: DealInventoryOption[]; totalPages: number }>(`/deals/property-options${qs({ search: term, page, pageSize: 12 })}`),
    enabled: open,
  });
  return (
    <View style={{ gap: 6 }}>
      <Txt v="caption" color="muted">
        Inventory property (optional)
      </Txt>
      <Row>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt translate={false}>{value ? `${value.propertyCode}${value.sector ? ` · ${value.sector}` : ''}` : selectedId || '—'}</Txt>
        </View>
        <Button title="Choose" size="sm" variant="ghost" accessibilityLabel="Choose inventory property" disabled={disabled} onPress={() => setOpen(true)} />
        {!!selectedId && (
          <IconBtn accessibilityLabel="Clear inventory property" disabled={disabled} onPress={() => onChange(null)}>
            <X size={17} color={c.muted} />
          </IconBtn>
        )}
      </Row>
      <Sheet open={open} title="Inventory property" onClose={() => setOpen(false)}>
        <View style={{ gap: 8 }}>
          <Input
            accessibilityLabel="Search inventory properties"
            placeholder="Search inventory properties"
            value={search}
            editable={!disabled}
            onChangeText={setSearch}
          />
          {q.isError ? (
            <ErrorView error={q.error} />
          ) : q.isPending ? (
            <Loader />
          ) : !q.data?.items.length ? (
            <Txt color="muted">No matching properties</Txt>
          ) : (
            q.data.items.map((item) => (
              <PressableScale
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.propertyCode}
                disabled={disabled}
                onPress={() => {
                  onChange(item);
                  setOpen(false);
                }}
                style={{ minHeight: 48, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.line }}
              >
                <Txt translate={false}>{item.propertyCode}</Txt>
                <Txt translate={false} color="muted" v="caption">
                  {[item.sector, item.propertyType, item.bhk && `${item.bhk} BHK`].filter(Boolean).join(' · ')}
                </Txt>
              </PressableScale>
            ))
          )}
          {(q.data?.totalPages ?? 0) > 1 && (
            <Row justify="space-between">
              <Button title="Previous" size="sm" variant="ghost" disabled={disabled || page <= 1 || q.isFetching} onPress={() => setPage(page - 1)} />
              <Txt translate={false} v="caption">
                {page} / {q.data?.totalPages}
              </Txt>
              <Button
                title="Next"
                size="sm"
                variant="ghost"
                disabled={disabled || page >= (q.data?.totalPages ?? 1) || q.isFetching}
                onPress={() => setPage(page + 1)}
              />
            </Row>
          )}
        </View>
      </Sheet>
    </View>
  );
}
