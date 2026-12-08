'use client';
import { AreaInput } from '@/components/ui/area-input';
import { BudgetInput } from '@/components/ui/budget-input';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
import { api } from '@/lib/api';
import { qs } from '@/lib/utils';
import { useDebounced } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { ApiErrorState } from '@/components/ui/api-error';

export function InventoryOverviewPanel() {
  const { user } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<'visual' | 'map'>('visual');
  const [filters, setFilters] = useState<InventoryOverviewFilters>({});
  const [sectorSearch, setSectorSearch] = useState('');
  const [selected, setSelected] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const budget = useDebounced(JSON.stringify(inventoryOverviewQuery(filters)));
  const query = useQuery({
    queryKey: ['firm-inventory-overview', user?.organization?.id, user?.id, budget],
    queryFn: () => api<InventoryOverview>(`/broker/inventory-overview${qs(JSON.parse(budget))}`),
    enabled: expanded && !!user?.organization?.id,
    refetchInterval: 60_000,
  });
  const sectors = useMemo(() => (query.data ? inventoryOverviewSectors(query.data, filters) : []), [query.data, filters]);
  const map = useMemo(() => (typeof window !== 'undefined' ? inventoryOverviewMapHtml(sectors, window.location.origin) : ''), [sectors]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== window.location.origin) return;
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'inventory-sector' && sectors.some((s) => s.sector === message.sector)) setSelected(message.sector);
      } catch {
        /* Ignore unrelated frame messages. */
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [sectors]);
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
      query.data?.cells.map((c) => (c.roomKind === 'RK' || c.roomKind === 'STUDIO' ? c.roomKind : c.bhk != null ? `${c.bhk} BHK` : 'Not recorded')) ?? [],
    ),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return (
    <section className="card space-y-4 p-4 sm:p-5" aria-label="Firm available inventory">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Available inventory</h2>
          <p className="text-xs text-muted">Your firm's confirmed available properties, sector by sector.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="firm-inventory-overview-details">
          {expanded ? 'Hide sector details ▴' : 'Show sectors & map ▾'}
        </Button>
      </div>
      {expanded && (
        <div id="firm-inventory-overview-details" className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Inventory overview view">
            <Button size="sm" variant={view === 'visual' ? 'primary' : 'secondary'} onClick={() => setView('visual')} aria-pressed={view === 'visual'}>
              Visual details
            </Button>
            <Button size="sm" variant={view === 'map' ? 'primary' : 'secondary'} onClick={() => setView('map')} aria-pressed={view === 'map'}>
              Map
            </Button>
            <Button size="sm" variant="secondary" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              Filters
            </Button>
          </div>
          {filtersOpen && (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="text-xs">
                  Transaction
                  <select
                    aria-label="Overview transaction"
                    className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
                    value={filters.purpose ?? ''}
                    onChange={(e) => setFilters({ ...filters, purpose: e.target.value })}
                  >
                    <option value="">Rent & Sale</option>
                    <option value="RENT">Rent</option>
                    <option value="SALE">Sale</option>
                  </select>
                </label>
                <label className="text-xs">
                  Category
                  <select
                    aria-label="Overview category"
                    className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
                    value={filters.category ?? ''}
                    onChange={(e) => setFilters({ ...filters, category: e.target.value })}
                  >
                    <option value="">All categories</option>
                    {['RESIDENTIAL', 'COMMERCIAL', 'PLOT', 'LAND'].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  BHK / configuration
                  <select
                    aria-label="Overview BHK"
                    className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
                    value={filters.bhk ?? ''}
                    onChange={(e) => setFilters({ ...filters, bhk: e.target.value })}
                  >
                    <option value="">All configurations</option>
                    {bhks.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <details className="relative text-xs">
                  <summary className="mt-4 cursor-pointer rounded-xl border border-line bg-surface p-3">
                    {filters.sectors?.length ? `${filters.sectors.length} sectors selected` : 'All sectors'} ▾
                  </summary>
                  <div className="absolute inset-x-0 top-full z-20 max-h-72 space-y-2 overflow-y-auto rounded-xl border border-line bg-surface p-3 shadow-xl">
                    <input
                      aria-label="Search sectors"
                      className="w-full rounded-lg border border-line bg-surface p-2"
                      placeholder="Search sectors"
                      value={sectorSearch}
                      onChange={(e) => setSectorSearch(e.target.value)}
                    />
                    <div className="flex gap-3">
                      <button type="button" onClick={() => setFilters({ ...filters, sectors: sectorChoices })}>
                        Select all
                      </button>
                      <button
                        type="button"
                        aria-label="Clear sector selection"
                        onClick={() => {
                          setFilters((previous) => ({ ...previous, sectors: [] }));
                          setSectorSearch('');
                          setSelected('');
                        }}
                      >
                        Clear
                      </button>
                    </div>
                    {sectorChoices
                      .filter((sector) => sector.toLowerCase().includes(sectorSearch.toLowerCase()))
                      .map((sector) => (
                        <label key={sector} className="flex items-center gap-2 py-1">
                          <input type="checkbox" checked={!!filters.sectors?.includes(sector)} onChange={() => toggleSector(sector)} />
                          {sector}
                        </label>
                      ))}
                  </div>
                </details>
                {(
                  [
                    { key: 'propertyType', label: 'Property type', values: INVENTORY_PROPERTY_TYPES },
                    { key: 'furnishing', label: 'Furnishing', values: ['UNFURNISHED', 'SEMI_FURNISHED', 'FULLY_FURNISHED'] },
                    { key: 'areaUnit', label: 'Area unit', values: ['SQ_FT', 'SQ_YD', 'SQ_M', 'ACRE', 'HECTARE'] },
                  ] as const
                ).map(({ key, label, values }) => (
                  <label key={key} className="text-xs">
                    {label}
                    <select
                      aria-label={label}
                      className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
                      value={filters[key] ?? ''}
                      onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
                    >
                      <option value="">All</option>
                      {values.map((value) => (
                        <option key={value} value={value}>
                          {readableValue(value)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label className="text-xs">
                  Floor
                  <input
                    className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
                    placeholder="e.g. 1 or Ground"
                    value={filters.floor ?? ''}
                    onChange={(e) => setFilters({ ...filters, floor: e.target.value })}
                  />
                </label>
                {(['minArea', 'maxArea'] as const).map((key) => (
                  <label key={key} className="text-xs">
                    {key === 'minArea' ? 'Minimum area' : 'Maximum area'}
                    <AreaInput
                      unit={filters.areaUnit}
                      type="number"
                      min={0}
                      className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
                      value={filters[key] ?? ''}
                      onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-3">
                {(['minBudget', 'maxBudget'] as const).map((key) => (
                  <label key={key} className="text-xs">
                    {key === 'minBudget' ? 'Minimum price ₹' : 'Maximum price ₹'}
                    <BudgetInput purpose={filters.purpose} value={filters[key] ?? ''} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })} />
                  </label>
                ))}
                <p className="self-end pb-2 text-xs text-muted">Rent uses monthly price; Sale uses total price.</p>
              </div>
            </>
          )}
          {query.error && <ApiErrorState error={query.error} onRetry={() => query.refetch()} />}
          {query.isPending && <p className="text-sm text-muted">Loading available inventory…</p>}
          {query.data && (
            <>
              <p className="text-sm">
                <strong>{sectors.reduce((n, s) => n + s.count, 0).toLocaleString('en-IN')}</strong> properties · {sectors.length} sectors
              </p>
              {view === 'map' && (
                <>
                  <iframe
                    ref={frame}
                    title="Gurugram available inventory map"
                    srcDoc={map}
                    className="h-[460px] w-full rounded-2xl border border-line"
                    sandbox="allow-scripts allow-same-origin allow-popups"
                  />
                  <p className="text-xs text-muted">Select a coloured sector count for its summary. Pins mark approximate sector centres.</p>
                  {sectors.some((s) => s.latitude == null) && (
                    <p className="text-xs text-muted">
                      {sectors.filter((s) => s.latitude == null).length} sectors have no recorded map centre; their counts remain in Visual details.
                    </p>
                  )}
                  {selected && (
                    <Button size="sm" variant="ghost" onClick={() => setSelected('')}>
                      Show all sectors
                    </Button>
                  )}
                </>
              )}
              {!sectors.length && <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted">No available properties match these filters.</p>}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {shown.map((s) => (
                  <article
                    key={s.sector}
                    className="rounded-2xl border border-line bg-surface p-4"
                    style={{ borderTopColor: inventoryCountColor(s.count), borderTopWidth: 4 }}
                  >
                    <div className="flex justify-between gap-3">
                      <h3 className="font-semibold">{s.sector}</h3>
                      <strong style={{ color: inventoryCountColor(s.count) }}>{s.count}</strong>
                    </div>
                    <p className="mt-2 text-xs text-muted">
                      Rent {s.rentCount} · Sale {s.saleCount} · Commercial {s.commercialCount}
                    </p>
                    <p className="mt-2 text-xs">{s.configurations.map((c) => `${c.label}: ${c.count}`).join(' · ')}</p>
                    {s.prices.map((p) => (
                      <p key={p.purpose} className="mt-1 text-xs">
                        {p.purpose === 'RENT' ? 'Rent' : 'Sale'}: {formatPriceShort(p.min)} – {formatPriceShort(p.max)}
                        {p.purpose === 'RENT' ? '/month' : ''}
                      </p>
                    ))}
                    {hasDelegatedAccess(user, 'inventory', 'view') ? (
                      <Button size="sm" variant="ghost" href={`/broker/inventory?${new URLSearchParams(inventoryOverviewTarget(s.sector, filters))}`}>
                        Open inventory
                      </Button>
                    ) : (
                      <p className="mt-3 text-xs text-muted">Ask your Broker Admin for inventory access.</p>
                    )}
                  </article>
                ))}
              </div>
              <p className="text-[10px] text-muted">Updated {new Date(query.data.generatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
