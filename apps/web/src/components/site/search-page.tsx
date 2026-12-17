'use client';
import { BudgetInput } from '@/components/ui/budget-input';
import { useRouteState } from '@/lib/navigation';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import * as Pop from '@radix-ui/react-popover';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { BadgeCheck, BellPlus, Briefcase, Check, ChevronDown, LayoutGrid, List, Map as MapIcon, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  formatPriceShort,
  FURNISHING_LABELS,
  OFFICE_HUBS,
  PROPERTY_TYPE_CATEGORY,
  PROPERTY_TYPE_LABELS,
  RENTABLE_TYPES,
  PROPERTY_TYPES,
  plural,
  type LocalityListItem,
} from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn, qs } from '@/lib/utils';
import type { ListingCard as LC, Paged } from '@/lib/types';
import { Chip, Input, Select } from '../ui/field';
import { Button } from '../ui/button';
import { Empty, Switch } from '../ui/misc';
import { RequirementButton } from './requirement';
import { Sheet } from '../ui/dialog';
import { ApiErrorState } from '../ui/api-error';
import { ListingCard } from './listing-card';
import { Map } from './map';
import { SearchInput } from './search-box';
import { useFlag } from '@/lib/config';

export type SearchMode = 'buy' | 'rent' | 'commercial' | 'plots';

// Rental marketplace: every mode searches rent listings ('buy' / 'plots' routes redirect to /rent).
const MODE: Record<SearchMode, { purpose?: 'SALE' | 'RENT'; category?: string; title: string; base: string }> = {
  buy: { purpose: 'SALE', category: 'RESIDENTIAL', title: 'Homes for sale', base: '/buy' },
  rent: { purpose: 'RENT', category: 'RESIDENTIAL', title: 'Homes for rent', base: '/user/search' },
  commercial: { purpose: 'RENT', category: 'COMMERCIAL', title: 'Commercial space for rent', base: '/user/commercial' },
  plots: { purpose: 'SALE', category: 'PLOT', title: 'Plots for sale', base: '/plots' },
};

const BEDS = ['1', '2', '3', '4', '5+'];

export function SearchPage({ mode, initial }: { mode: SearchMode; initial?: Paged<LC> | null }) {
  const sp = useSearchParams();
  const commuteOn = useFlag('commute');
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const m = mode === 'buy' && sp.get('category') === 'COMMERCIAL' ? { ...MODE.buy, category: 'COMMERCIAL' } : MODE[mode];
  const [view, setView] = useRouteState<'grid' | 'list' | 'map'>('search-page.view', 'grid');
  const [moreOpen, setMoreOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [areaSearch, setAreaSearch] = useState(false);
  const [pendingBbox, setPendingBbox] = useState<string | null>(null);

  const f = useMemo(() => Object.fromEntries(sp.entries()) as Record<string, string>, [sp]);
  const purpose = m.purpose ?? 'RENT';
  const filters = { ...f, purpose, category: m.category, sort: f.sort ?? 'relevance' };

  const setF = (patch: Record<string, string | null | undefined>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '') next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, { scroll: false });
  };
  const toggleCsv = (key: string, val: string) => {
    const set = new Set((f[key] ?? '').split(',').filter(Boolean));
    if (set.has(val)) set.delete(val);
    else set.add(val);
    setF({ [key]: [...set].join(',') });
  };
  const csvHas = (key: string, val: string) => (f[key] ?? '').split(',').includes(val);

  const { data: tax } = useQuery({ queryKey: ['taxonomies'], queryFn: () => api<any>('/public/taxonomies', { auth: false }), staleTime: 600_000 });
  const { data: locs } = useQuery({
    queryKey: ['localities-all'],
    queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }),
    staleTime: 600_000,
  });

  const key = qs(filters);
  const q = useInfiniteQuery({
    queryKey: ['search', key],
    queryFn: ({ pageParam }) => api<Paged<LC>>(`/listings${qs({ ...filters, page: pageParam, pageSize: 18 })}`, { auth: false }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    initialData: initial && !Object.keys(f).length ? { pages: [initial], pageParams: [1] } : undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const total = q.data?.pages[0]?.total ?? 0;

  const mapQ = useQuery({ queryKey: ['search-map', key], queryFn: () => api<any[]>(`/listings/map${key}`, { auth: false }), enabled: view === 'map' });

  const types = (tax?.propertyTypes ?? []).filter(
    (t: any) => (m.category ? t.category === m.category : true) && (purpose === 'SALE' ? PROPERTY_TYPES : RENTABLE_TYPES).includes(t.value),
  );
  const budgets: number[] = tax?.budgets?.[purpose] ?? [];
  const selectedLocs = (f.localities ?? '').split(',').filter(Boolean);
  const activeCount = [
    'types',
    'minPrice',
    'maxPrice',
    'bedrooms',
    'furnishing',
    'possession',
    'postedBy',
    'verified',
    'amenities',
    'localities',
    'q',
    'minArea',
    'maxArea',
    'officeHub',
    'visitVerified',
  ].filter((k) => f[k]).length;

  const saveSearch = async () => {
    if (!user) return router.push(`/login?next=${encodeURIComponent(pathname + '?' + sp.toString())}`);
    const locNames = selectedLocs.map((s) => locs?.find((l) => l.slug === s)?.name ?? s).join(', ');
    const name = [f.bedrooms ? `${f.bedrooms} BHK` : '', m.title, locNames ? `in ${locNames}` : 'in Gurgaon'].filter(Boolean).join(' ');
    try {
      await api('/me/saved-searches', { method: 'POST', body: { name, filters: { ...filters }, alertsEnabled: true } });
      toast.success('Search saved — नई properties आते ही alert मिलेगा 🔔');
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  useEffect(() => {
    if (areaSearch && pendingBbox) setF({ bbox: pendingBbox });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingBbox, areaSearch]);

  return (
    <div className="min-h-dvh">
      {/* Sticky filter bar */}
      <div className="sticky top-16 z-30 border-b border-line bg-surface/85 backdrop-blur-xl">
        <div className="container-x flex flex-col gap-3 py-3">
          <div className="flex items-center gap-2">
            <SearchInput basePath={m.base} defaultValue={f.q ?? ''} className="flex-1" />
            <div className="hidden items-center rounded-xl border border-line bg-surface p-1 md:flex">
              {(
                [
                  ['grid', LayoutGrid],
                  ['list', List],
                  ['map', MapIcon],
                ] as const
              ).map(([v, Icon]) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={cn(
                    'grid size-9 place-items-center rounded-lg transition',
                    view === v ? 'bg-brand-600 text-white' : 'text-muted hover:bg-surface-2',
                  )}
                  aria-label={v}
                >
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            <LocalityPicker locs={locs ?? []} selected={selectedLocs} onChange={(v) => setF({ localities: v.join(',') })} />
            <Pop.Root>
              <Pop.Trigger asChild>
                <button
                  className={cn(
                    'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium',
                    f.minPrice || f.maxPrice
                      ? 'border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
                      : 'border-line bg-surface text-muted',
                  )}
                >
                  {f.minPrice || f.maxPrice
                    ? `${f.minPrice ? formatPriceShort(+f.minPrice) : 'Any'} – ${f.maxPrice ? formatPriceShort(+f.maxPrice) : 'Any'}`
                    : 'Budget'}{' '}
                  <ChevronDown className="size-4" />
                </button>
              </Pop.Trigger>
              <Pop.Portal>
                <Pop.Content sideOffset={8} align="start" className="z-50 w-72 rounded-2xl border border-line bg-surface p-4 shadow-xl">
                  <p className="mb-2 text-sm font-semibold">Budget</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="mb-1 text-xs">Minimum</p>
                      <BudgetInput purpose={f.purpose || 'RENT'} value={f.minPrice ?? ''} onChange={(e) => setF({ minPrice: e.target.value })} />
                    </div>
                    <div>
                      <p className="mb-1 text-xs">Maximum</p>
                      <BudgetInput purpose={f.purpose || 'RENT'} value={f.maxPrice ?? ''} onChange={(e) => setF({ maxPrice: e.target.value })} />
                    </div>
                  </div>
                </Pop.Content>
              </Pop.Portal>
            </Pop.Root>
            {m.category === 'RESIDENTIAL' &&
              BEDS.map((b) => (
                <Chip key={b} active={csvHas('bedrooms', b)} onClick={() => toggleCsv('bedrooms', b)}>
                  {b} BHK
                </Chip>
              ))}
            {m.category === 'RESIDENTIAL' && (
              <Chip active={csvHas('furnishing', 'FULLY_FURNISHED')} onClick={() => toggleCsv('furnishing', 'FULLY_FURNISHED')}>
                Furnished
              </Chip>
            )}
            {csvHas('types', 'PG') && (
              <>
                <Chip active={f.pgGender === 'FEMALE'} onClick={() => setF({ pgGender: f.pgGender === 'FEMALE' ? null : 'FEMALE' })}>
                  Girls PG
                </Chip>
                <Chip active={f.pgGender === 'MALE'} onClick={() => setF({ pgGender: f.pgGender === 'MALE' ? null : 'MALE' })}>
                  Boys PG
                </Chip>
                <Chip active={f.pgFood === 'VEG'} onClick={() => setF({ pgFood: f.pgFood === 'VEG' ? null : 'VEG' })}>
                  Veg food
                </Chip>
              </>
            )}
            <Chip active={f.verified === 'true'} onClick={() => setF({ verified: f.verified === 'true' ? null : 'true' })}>
              <Check className="size-3.5" /> Verified
            </Chip>
            <Chip active={f.postedBy === 'OWNER'} onClick={() => setF({ postedBy: f.postedBy === 'OWNER' ? null : 'OWNER' })}>
              Owner
            </Chip>
            <Chip active={f.visitVerified === 'true'} onClick={() => setF({ visitVerified: f.visitVerified === 'true' ? null : 'true' })}>
              <BadgeCheck className="size-3.5" /> Visit verified
            </Chip>
            {commuteOn && (
              <Pop.Root>
                <Pop.Trigger asChild>
                  <button
                    type="button"
                    className={cn(
                      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium',
                      f.officeHub ? 'border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/10' : 'border-line hover:border-brand-300',
                    )}
                  >
                    <Briefcase className="size-3.5" />{' '}
                    {f.officeHub ? `${OFFICE_HUBS.find((h) => h.key === f.officeHub)?.name ?? 'Office'} · ${f.maxCommute ?? 45} मिनट` : 'Office के पास'}{' '}
                    <ChevronDown className="size-3.5" />
                  </button>
                </Pop.Trigger>
                <Pop.Portal>
                  <Pop.Content align="start" sideOffset={8} className="z-50 w-72 space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-xl">
                    <p className="text-sm font-semibold">आपका office कहाँ है?</p>
                    <Select
                      value={f.officeHub ?? ''}
                      onChange={(e) =>
                        setF({
                          officeHub: e.target.value || null,
                          maxCommute: e.target.value ? (f.maxCommute ?? '45') : null,
                          commuteMode: e.target.value ? f.commuteMode : null,
                          sort: e.target.value ? 'commute' : null,
                        })
                      }
                    >
                      <option value="">— चुनें —</option>
                      {OFFICE_HUBS.map((h) => (
                        <option key={h.key} value={h.key}>
                          {h.name}
                        </option>
                      ))}
                    </Select>
                    {f.officeHub && (
                      <div className="space-y-3">
                        <Select aria-label="Travel mode" value={f.commuteMode ?? 'best'} onChange={(e) => setF({ commuteMode: e.target.value })}>
                          <option value="best">Fastest estimate</option>
                          <option value="car">Car</option>
                          <option value="metro">Metro</option>
                        </Select>
                        <div className="flex flex-wrap gap-2">
                          {['20', '30', '45', '60'].map((m) => (
                            <Chip key={m} active={(f.maxCommute ?? '45') === m} onClick={() => setF({ maxCommute: m })}>
                              {m} मिनट तक
                            </Chip>
                          ))}
                        </div>
                      </div>
                    )}
                    <p className="text-[11px] text-subtle">Peak-hour estimate from the property pin or locality centre. Live traffic is unavailable.</p>
                  </Pop.Content>
                </Pop.Portal>
              </Pop.Root>
            )}
            <Button size="sm" variant="secondary" className="shrink-0 rounded-full" onClick={() => setMoreOpen(true)}>
              <SlidersHorizontal className="size-4" /> Filters{' '}
              {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand-600 text-[10px] text-white">{activeCount}</span>}
            </Button>
            {activeCount > 0 && (
              <button onClick={() => router.replace(pathname)} className="shrink-0 px-2 text-sm font-semibold text-brand-600 hover:underline">
                Clear all
              </button>
            )}
          </div>
        </div>
      </div>

      <div className={cn(view === 'map' ? 'flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : '')}>
        <div className={cn(view === 'map' ? 'px-4 sm:px-6' : 'container-x', 'py-6')}>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-tight">
                {f.bedrooms ? `${f.bedrooms} BHK ` : ''}
                {m.title}
                {selectedLocs.length ? ` in ${selectedLocs.map((s) => locs?.find((l) => l.slug === s)?.name ?? s).join(', ')}` : ' in Gurgaon'}
              </h1>
              <p className="mt-1 text-sm text-muted">{q.isLoading ? 'Searching…' : `${plural(total, 'property', 'properties')} found`}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={saveSearch}>
                <BellPlus className="size-4" /> Save search
              </Button>
              <Select aria-label="Sort properties" value={f.sort ?? 'relevance'} onChange={(e) => setF({ sort: e.target.value })} className="h-9 w-44 text-sm">
                <option value="relevance">Relevance</option>
                {commuteOn && f.officeHub && <option value="commute">Shortest estimated commute</option>}
                <option value="newest">Newest first</option>
                <option value="price_asc">Price: low to high</option>
                <option value="price_desc">Price: high to low</option>
                <option value="psf_asc">₹/sq.ft: low to high</option>
                <option value="area_desc">Largest area</option>
              </Select>
            </div>
          </div>

          {q.error ? (
            <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : q.isLoading ? (
            <div className={cn('grid gap-5', view === 'grid' ? 'sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1')}>
              {<LoadingArtwork className="col-span-full h-52" />}
            </div>
          ) : !items.length ? (
            <Empty
              icon={<Search className="size-6" />}
              title="कोई property नहीं मिली"
              text="Filters थोड़े कम करके देखें, या search save करें — नई property आते ही हम बता देंगे।"
              action={
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => router.replace(pathname)}>
                    Clear filters
                  </Button>
                  <Button onClick={saveSearch}>
                    <BellPlus className="size-4" /> Alert me
                  </Button>
                  <RequirementButton
                    prefill={{
                      bedrooms: (f.bedrooms ?? '')
                        .split(',')
                        .map(Number)
                        .filter((n: number) => n > 0),
                      maxBudget: f.maxPrice ? Number(f.maxPrice) : undefined,
                      localitySlugs: selectedLocs,
                    }}
                  />
                </div>
              }
            />
          ) : (
            <>
              <div className={cn('grid gap-5', view === 'grid' ? 'sm:grid-cols-2 lg:grid-cols-3' : view === 'map' ? 'sm:grid-cols-2' : 'grid-cols-1')}>
                <AnimatePresence initial={false}>
                  {items.map((l, i) => (
                    <motion.div
                      key={l.id}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, delay: Math.min(i % 18, 8) * 0.03 }}
                    >
                      <ListingCard l={l} layout={view === 'list' ? 'row' : 'grid'} active={hovered === l.id} onHover={setHovered} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
              {q.hasNextPage && (
                <div className="mt-8 text-center">
                  <Button variant="secondary" onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
                    Load more properties
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
        {view === 'map' && (
          <div className="relative order-first h-[52dvh] lg:sticky lg:top-[136px] lg:order-last lg:h-[calc(100dvh-136px)]">
            <Map
              points={(mapQ.data ?? []).map((p) => ({ id: p.id, lat: p.latitude, lng: p.longitude, price: p.price, href: `/user/property/${p.slug}` }))}
              activeId={hovered}
              onBounds={(b) => setPendingBbox(b)}
              fit={!f.bbox}
            />
            {commuteOn && f.officeHub && (
              <p className="absolute bottom-3 left-3 z-[500] max-w-[85%] rounded-lg bg-surface px-3 py-2 text-xs shadow">
                Map shows matching listings with property pins.
              </p>
            )}
            <div className="absolute top-4 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-surface px-4 py-2 text-sm font-semibold shadow-lg">
              <label className="flex items-center gap-2">
                <Switch
                  checked={areaSearch}
                  onCheckedChange={(v) => {
                    setAreaSearch(v);
                    if (!v) setF({ bbox: null });
                  }}
                />
                Map move करने पर search करें
              </label>
            </div>
          </div>
        )}
      </div>

      <button
        onClick={() => setView(view === 'map' ? 'grid' : 'map')}
        className="fixed bottom-6 left-1/2 z-40 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-2xl md:hidden"
      >
        {view === 'map' ? <List className="size-4" /> : <MapIcon className="size-4" />} {view === 'map' ? 'List' : 'Map'}
      </button>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="All filters">
        <div className="space-y-6 p-5">
          <FilterGroup title="Property type">
            {types.map((t: any) => (
              <Chip key={t.value} active={csvHas('types', t.value)} onClick={() => toggleCsv('types', t.value)}>
                {t.label}
              </Chip>
            ))}
          </FilterGroup>
          {m.category !== 'PLOT' && (
            <FilterGroup title="Furnishing">
              {Object.entries(FURNISHING_LABELS).map(([v, l]) => (
                <Chip key={v} active={csvHas('furnishing', v)} onClick={() => toggleCsv('furnishing', v)}>
                  {l}
                </Chip>
              ))}
            </FilterGroup>
          )}
          {purpose === 'SALE' && (
            <FilterGroup title="Possession">
              <Chip active={f.possession === 'READY_TO_MOVE'} onClick={() => setF({ possession: f.possession === 'READY_TO_MOVE' ? null : 'READY_TO_MOVE' })}>
                Ready to move
              </Chip>
              <Chip
                active={f.possession === 'UNDER_CONSTRUCTION'}
                onClick={() => setF({ possession: f.possession === 'UNDER_CONSTRUCTION' ? null : 'UNDER_CONSTRUCTION' })}
              >
                Under construction
              </Chip>
            </FilterGroup>
          )}
          <FilterGroup title="Posted by">
            {(['OWNER', 'BROKER', 'BUILDER'] as const).map((p) => (
              <Chip key={p} active={f.postedBy === p} onClick={() => setF({ postedBy: f.postedBy === p ? null : p })}>
                {p[0] + p.slice(1).toLowerCase()}
              </Chip>
            ))}
          </FilterGroup>
          <FilterGroup title="Area (sq.ft)">
            <div className="grid w-full grid-cols-2 gap-2">
              <Input area areaUnit={'SQ_FT'} type="number" placeholder="Min" defaultValue={f.minArea} onBlur={(e) => setF({ minArea: e.target.value })} />
              <Input area areaUnit={'SQ_FT'} type="number" placeholder="Max" defaultValue={f.maxArea} onBlur={(e) => setF({ maxArea: e.target.value })} />
            </div>
          </FilterGroup>
          <FilterGroup title="Amenities">
            {(tax?.amenities ?? [])
              .filter((a: any) => (m.category === 'COMMERCIAL' ? a.category !== 'flat' : a.category !== 'commercial'))
              .map((a: any) => (
                <Chip key={a.key} active={csvHas('amenities', a.key)} onClick={() => toggleCsv('amenities', a.key)}>
                  {a.label}
                </Chip>
              ))}
          </FilterGroup>
        </div>
        <div className="sticky bottom-0 flex gap-2 border-t border-line bg-surface p-4">
          <Button variant="secondary" className="flex-1" onClick={() => router.replace(pathname)}>
            Reset
          </Button>
          <Button className="flex-1" onClick={() => setMoreOpen(false)}>
            Show {total} results
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2.5 text-sm font-semibold">{title}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function LocalityPicker({ locs, selected, onChange }: { locs: any[]; selected: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const filtered = locs.filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase()) || l.zone?.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  const label = selected.length
    ? selected.length === 1
      ? (locs.find((l) => l.slug === selected[0])?.name ?? '1 locality')
      : `${selected.length} localities`
    : 'Locality';
  return (
    <Pop.Root>
      <Pop.Trigger asChild>
        <button
          className={cn(
            'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium',
            selected.length ? 'border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300' : 'border-line bg-surface text-muted',
          )}
        >
          <MapPin className="size-4" /> {label} <ChevronDown className="size-4" />
        </button>
      </Pop.Trigger>
      <Pop.Portal>
        <Pop.Content sideOffset={8} align="start" className="z-50 w-80 rounded-2xl border border-line bg-surface p-3 shadow-xl">
          <Input autoFocus placeholder="Sector / locality खोजें" value={q} onChange={(e) => setQ(e.target.value)} className="h-10" />
          {selected.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {selected.map((s) => (
                <button
                  key={s}
                  onClick={() => onChange(selected.filter((x) => x !== s))}
                  className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white"
                >
                  {locs.find((l) => l.slug === s)?.name ?? s} <X className="size-3" />
                </button>
              ))}
            </div>
          )}
          <div className="mt-2 max-h-72 overflow-y-auto">
            {filtered.map((l) => {
              const on = selected.includes(l.slug);
              return (
                <button
                  key={l.id}
                  onClick={() => onChange(on ? selected.filter((x) => x !== l.slug) : [...selected, l.slug])}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm hover:bg-surface-2"
                >
                  <span>
                    <span className="font-medium">{l.name}</span>
                    <span className="block text-xs text-subtle">{l.zone}</span>
                  </span>
                  {on && <Check className="size-4 text-brand-600" />}
                </button>
              );
            })}
          </div>
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}

export const TYPE_CATEGORY = PROPERTY_TYPE_CATEGORY;
export const TYPE_LABELS = PROPERTY_TYPE_LABELS;
