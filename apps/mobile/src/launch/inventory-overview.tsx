import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  inventoryOverviewSectors,
  inventoryOverviewTarget,
  inventoryOverviewMapHtml,
  inventoryCountColor,
  formatPriceShort,
  hasDelegatedAccess,
  type InventoryOverview,
  type InventoryOverviewFilters,
} from '@brokeriq/shared';
import { api, API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { useConfig } from '@/lib/config';
import { Txt, Button, Input, ErrorView } from '@/ui';
import { ChoiceField } from './form';
import { NativeCard } from './screen';
export function NativeInventoryOverview() {
  const { user } = useAuth();
  const { c, isDark } = useTheme();
  const config = useConfig();
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<'visual' | 'map'>('visual');
  const [filters, setFilters] = useState<InventoryOverviewFilters>({});
  const [selected, setSelected] = useState('');
  const query = useQuery({
    queryKey: ['firm-inventory-overview', user?.organization?.id, user?.id],
    queryFn: () => api<InventoryOverview>('/broker/inventory-overview'),
    enabled: expanded && !!user?.organization?.id,
    refetchInterval: 60_000,
  });
  const sectors = useMemo(() => (query.data ? inventoryOverviewSectors(query.data, filters) : []), [query.data, filters]);
  const origin = config.app.siteUrl || API_URL.replace(/\/api$/, '').replace('brokeriqapi.', 'brokeriq.');
  const html = useMemo(() => inventoryOverviewMapHtml(sectors, origin, isDark), [sectors, origin, isDark]);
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
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button size="sm" title="Visual details" variant={view === 'visual' ? 'primary' : 'secondary'} onPress={() => setView('visual')} />
            <Button size="sm" title="Map" variant={view === 'map' ? 'primary' : 'secondary'} onPress={() => setView('map')} />
          </View>
          <NativeCard style={{ gap: 10 }}>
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
            <Input label="Sector" value={filters.sector ?? ''} onChangeText={(sector) => setFilters({ ...filters, sector })} placeholder="Find sector" />
          </NativeCard>
          {query.error && <ErrorView error={query.error} onRetry={() => query.refetch()} />}
          {query.isPending && <Txt color="muted">Loading available inventory…</Txt>}
          {query.data && (
            <>
              <Txt v="bodyStrong">{`${sectors.reduce((n, s) => n + s.count, 0)} properties · ${sectors.length} sectors`}</Txt>
              {view === 'map' && (
                <>
                  <View style={{ height: 380, borderRadius: 18, overflow: 'hidden', backgroundColor: c.surface }}>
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
