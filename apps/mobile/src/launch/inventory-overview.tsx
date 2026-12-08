import { CompactFilterGrid } from '@/components/compact-filter-grid';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { WebView } from 'react-native-webview';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  inventoryOverviewSectors,
  inventoryOverviewTarget,
  inventoryOverviewQuery,
  INVENTORY_PROPERTY_TYPES,
  readableValue,
  inventoryOverviewMapHtml,
  inventoryCountColor,
  formatPriceShort,
  hasDelegatedAccess,
  type InventoryOverview,
  type InventoryOverviewFilters,
} from '@brokeriq/shared';
import { api, API_URL, qs } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { useConfig } from '@/lib/config';
import { Txt, Button, Input, ErrorView, Sheet } from '@/ui';
import { ChoiceField } from './form';
import { NativeCard } from './screen';
export function NativeInventoryOverview({ onMapInteractionChange }: { onMapInteractionChange?: (active: boolean) => void } = {}) {
  useEffect(() => () => onMapInteractionChange?.(false), [onMapInteractionChange]);
  const { user } = useAuth();
  const { c, isDark } = useTheme();
  const config = useConfig();
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<'visual' | 'map'>('visual');
  useEffect(() => {
    if (!expanded || view !== 'map') onMapInteractionChange?.(false);
  }, [expanded, view, onMapInteractionChange]);
  const [filters, setFilters] = useState<InventoryOverviewFilters>({});
  const [sectorSearch, setSectorSearch] = useState('');
  const [sectorOpen, setSectorOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const budget = useDebounced(JSON.stringify(inventoryOverviewQuery(filters)));
  const query = useQuery({
    queryKey: ['firm-inventory-overview', user?.organization?.id, user?.id, budget],
    queryFn: () => api<InventoryOverview>(`/broker/inventory-overview${qs(JSON.parse(budget))}`),
    enabled: expanded && !!user?.organization?.id,
    refetchInterval: 60_000,
  });
  const sectors = useMemo(() => (query.data ? inventoryOverviewSectors(query.data, filters) : []), [query.data, filters]);
  const origin = config.app.siteUrl || API_URL.replace(/\/api$/, '').replace('brokeriqapi.', 'brokeriq.');
  const html = useMemo(() => inventoryOverviewMapHtml(sectors, origin, isDark), [sectors, origin, isDark]);
  const sectorChoices = [
    ...new Set([...(query.data ? inventoryOverviewSectors(query.data).map((sector) => sector.sector) : []), ...(filters.sectors ?? [])]),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const toggleSector = (sector: string) =>
    setFilters((previous) => ({
      ...previous,
      sectors: previous.sectors?.includes(sector) ? previous.sectors.filter((value) => value !== sector) : [...(previous.sectors ?? []), sector],
    }));
  const shown = view === 'map' && sectors.some((s) => s.sector === selected) ? sectors.filter((s) => s.sector === selected) : sectors;
  const bhks = [
    ...new Set(
      query.data?.cells.map((x) => (x.roomKind === 'RK' || x.roomKind === 'STUDIO' ? x.roomKind : x.bhk != null ? `${x.bhk} BHK` : 'Not recorded')) ?? [],
    ),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return (
    <View style={{ gap: 12 }}>
      <Txt v="h3">Available inventory</Txt>
      <Txt v="caption" color="muted">
        Your firm's confirmed available properties, sector by sector.
      </Txt>
      <Button
        title={expanded ? 'Hide sector details ▴' : 'Show sectors & map ▾'}
        size="sm"
        variant="secondary"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
      />
      {expanded && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button size="sm" title="Visual details" variant={view === 'visual' ? 'primary' : 'secondary'} onPress={() => setView('visual')} />
            <Button size="sm" title="Map" variant={view === 'map' ? 'primary' : 'secondary'} onPress={() => setView('map')} />
            <Button size="sm" title="Filters" variant="secondary" accessibilityState={{ expanded: filtersOpen }} onPress={() => setFiltersOpen(!filtersOpen)} />
          </View>
          {filtersOpen && (
            <NativeCard style={{ gap: 10 }}>
              <CompactFilterGrid>
                <ChoiceField
                  label="Transaction"
                  value={filters.purpose || 'ALL'}
                  choices={['ALL', 'RENT', 'SALE']}
                  labels={{ ALL: 'Rent & Sale' }}
                  onChange={(v) => setFilters({ ...filters, purpose: v === 'ALL' ? '' : (v ?? '') })}
                />
                <ChoiceField
                  label="Category"
                  value={filters.category || 'ALL'}
                  choices={['ALL', 'RESIDENTIAL', 'COMMERCIAL', 'PLOT', 'LAND']}
                  labels={{ ALL: 'All categories' }}
                  onChange={(v) => setFilters({ ...filters, category: v === 'ALL' ? '' : (v ?? '') })}
                />
                <ChoiceField
                  label="BHK / configuration"
                  value={filters.bhk || 'ALL'}
                  choices={['ALL', ...bhks]}
                  labels={{ ALL: 'All configurations' }}
                  onChange={(v) => setFilters({ ...filters, bhk: v === 'ALL' ? '' : (v ?? '') })}
                />
                <Button
                  title={filters.sectors?.length ? `${filters.sectors.length} sectors selected ▾` : 'All sectors ▾'}
                  variant="secondary"
                  onPress={() => setSectorOpen(true)}
                />

                <ChoiceField
                  label="Property type"
                  value={filters.propertyType || 'ALL'}
                  choices={['ALL', ...INVENTORY_PROPERTY_TYPES]}
                  labels={{ ALL: 'All property types', ...Object.fromEntries(INVENTORY_PROPERTY_TYPES.map((value) => [value, readableValue(value)])) }}
                  onChange={(value) => setFilters({ ...filters, propertyType: value === 'ALL' ? '' : (value ?? '') })}
                />
                <ChoiceField
                  label="Furnishing"
                  value={filters.furnishing || 'ALL'}
                  choices={['ALL', 'UNFURNISHED', 'SEMI_FURNISHED', 'FULLY_FURNISHED']}
                  onChange={(value) => setFilters({ ...filters, furnishing: value === 'ALL' ? '' : (value ?? '') })}
                />
                <Input label="Floor" placeholder="e.g. 1 or Ground" value={filters.floor ?? ''} onChangeText={(floor) => setFilters({ ...filters, floor })} />
                <Input
                  area
                  areaUnit={filters.areaUnit}
                  label="Minimum area"
                  keyboardType="numeric"
                  value={filters.minArea ?? ''}
                  onChangeText={(value) => setFilters({ ...filters, minArea: value.replace(/[^0-9.]/g, '') })}
                />
                <Input
                  area
                  areaUnit={filters.areaUnit}
                  label="Maximum area"
                  keyboardType="numeric"
                  value={filters.maxArea ?? ''}
                  onChangeText={(value) => setFilters({ ...filters, maxArea: value.replace(/[^0-9.]/g, '') })}
                />
                <ChoiceField
                  label="Area unit"
                  value={filters.areaUnit || 'ALL'}
                  choices={['ALL', 'SQ_FT', 'SQ_YD', 'SQ_M', 'ACRE', 'HECTARE']}
                  onChange={(value) => setFilters({ ...filters, areaUnit: value === 'ALL' ? '' : (value ?? '') })}
                />
                <Input
                  budget
                  label="Minimum price ₹"
                  keyboardType="numeric"
                  budgetPurpose={filters.purpose}
                  value={filters.minBudget ?? ''}
                  onChangeText={(value) => setFilters({ ...filters, minBudget: value.replace(/[^0-9.]/g, '') })}
                />
                <Input
                  budget
                  label="Maximum price ₹"
                  keyboardType="numeric"
                  budgetPurpose={filters.purpose}
                  value={filters.maxBudget ?? ''}
                  onChangeText={(value) => setFilters({ ...filters, maxBudget: value.replace(/[^0-9.]/g, '') })}
                />
              </CompactFilterGrid>
              <Sheet open={sectorOpen} title="Choose sectors" onClose={() => setSectorOpen(false)}>
                <Input label="Search sectors" value={sectorSearch} onChangeText={setSectorSearch} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    title="Select all sectors"
                    size="sm"
                    variant="secondary"
                    onPress={() => setFilters((previous) => ({ ...previous, sectors: sectorChoices }))}
                  />
                  <Button
                    title="Clear sector selection"
                    size="sm"
                    variant="ghost"
                    disabled={!filters.sectors?.length && !sectorSearch && !selected}
                    onPress={() => {
                      setFilters((previous) => ({ ...previous, sectors: [] }));
                      setSectorSearch('');
                      setSelected('');
                    }}
                  />
                </View>
                <Txt v="caption" color="muted" accessibilityLiveRegion="polite">
                  {filters.sectors?.length ? `${filters.sectors.length} sectors selected` : '0 selected · All sectors shown'}
                </Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {sectorChoices
                    .filter((sector) => sector.toLowerCase().includes(sectorSearch.toLowerCase()))
                    .map((sector) => (
                      <Pressable
                        key={sector}
                        accessibilityRole="checkbox"
                        accessibilityLabel={sector}
                        accessibilityState={{ checked: !!filters.sectors?.includes(sector) }}
                        onPress={() => toggleSector(sector)}
                        style={{
                          flexBasis: '47%',
                          flexGrow: 1,
                          minHeight: 48,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderWidth: 1,
                          borderColor: filters.sectors?.includes(sector) ? c.brand : c.line,
                          borderRadius: 10,
                          backgroundColor: filters.sectors?.includes(sector) ? c.brandSoft : c.surface,
                        }}
                      >
                        <View
                          style={{
                            width: 18,
                            height: 18,
                            borderWidth: 1,
                            borderColor: filters.sectors?.includes(sector) ? c.brand : c.muted,
                            borderRadius: 4,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {filters.sectors?.includes(sector) && <Check size={14} color={c.brand} />}
                        </View>
                        <Txt v="small" style={{ flex: 1 }}>
                          {sector}
                        </Txt>
                      </Pressable>
                    ))}
                </View>
                <Button title="Done" onPress={() => setSectorOpen(false)} />
              </Sheet>
              <Txt v="caption" color="muted">
                Rent uses monthly price; Sale uses total price.
              </Txt>
            </NativeCard>
          )}
          {query.error && <ErrorView error={query.error} onRetry={() => query.refetch()} />}
          {query.isPending && <Txt color="muted">Loading available inventory…</Txt>}
          {query.data && (
            <>
              <Txt v="bodyStrong">{`${sectors.reduce((n, s) => n + s.count, 0)} properties · ${sectors.length} sectors`}</Txt>
              {view === 'map' && (
                <>
                  <View
                    onTouchStart={() => onMapInteractionChange?.(true)}
                    onTouchEnd={(event) => {
                      if (!event.nativeEvent.touches.length) onMapInteractionChange?.(false);
                    }}
                    onTouchCancel={() => onMapInteractionChange?.(false)}
                    style={{ height: 380, borderRadius: 18, overflow: 'hidden', backgroundColor: c.surface }}
                  >
                    <WebView
                      source={{ html, baseUrl: origin }}
                      originWhitelist={['*']}
                      onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url === origin || r.url === origin + '/'}
                      onMessage={(e) => {
                        try {
                          const m = JSON.parse(e.nativeEvent.data);
                          if (m.type === 'inventory-sector' && sectors.some((s) => s.sector === m.sector)) setSelected(m.sector);
                        } catch {
                          /* Ignore unrelated messages. */
                        }
                      }}
                      nestedScrollEnabled
                      bounces={false}
                      overScrollMode="never"
                      scrollEnabled={false}
                    />
                  </View>
                  <Txt v="caption" color="muted">
                    Tap a coloured sector count for its summary. Pins mark approximate sector centres.
                  </Txt>
                  {sectors.some((s) => s.latitude == null) && (
                    <Txt v="caption" color="muted">
                      Sectors without recorded map centres remain in Visual details.
                    </Txt>
                  )}
                  {!!selected && <Button title="Show all sectors" size="sm" variant="ghost" onPress={() => setSelected('')} />}
                </>
              )}
              {!sectors.length && <Txt color="muted">No available properties match these filters.</Txt>}
              {shown.map((s) => (
                <NativeCard key={s.sector} style={{ gap: 8, borderTopWidth: 4, borderTopColor: inventoryCountColor(s.count) }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Txt v="title">{s.sector}</Txt>
                    <Txt v="h3" style={{ color: inventoryCountColor(s.count) }}>
                      {s.count}
                    </Txt>
                  </View>
                  <Txt v="caption" color="muted">{`Rent ${s.rentCount} · Sale ${s.saleCount} · Commercial ${s.commercialCount}`}</Txt>
                  <Txt v="small">{s.configurations.map((x) => `${x.label}: ${x.count}`).join(' · ')}</Txt>
                  {s.prices.map((p) => (
                    <Txt
                      key={p.purpose}
                      v="small"
                    >{`${p.purpose === 'RENT' ? 'Rent' : 'Sale'}: ${formatPriceShort(p.min)} – ${formatPriceShort(p.max)}${p.purpose === 'RENT' ? '/month' : ''}`}</Txt>
                  ))}
                  {hasDelegatedAccess(user, 'inventory', 'view') ? (
                    <Button
                      title="Open inventory"
                      size="sm"
                      variant="ghost"
                      onPress={() => router.push({ pathname: '/(broker)/inventory', params: inventoryOverviewTarget(s.sector, filters) })}
                    />
                  ) : (
                    <Txt v="caption" color="muted">
                      Ask your Broker Admin for inventory access.
                    </Txt>
                  )}
                </NativeCard>
              ))}
              <Txt v="caption" color="muted">{`Updated ${new Date(query.data.generatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`}</Txt>
            </>
          )}
        </>
      )}
    </View>
  );
}
