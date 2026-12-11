'use client';
import { InventoryHighlights } from '@/components/broker/inventory-highlights';
import { useInventoryAccessClock } from '@/lib/use-inventory-access-clock';
import { inventoryAccessNeedsRefresh, inventoryAccessRefreshInterval } from '@brokeriq/shared';
import { ListJump } from '@/components/ui/list-jump';
import { useRouteState } from '@/lib/navigation';

import { InventoryRowActions } from './inventory-row-actions';
import { InventoryBulkActions } from './inventory-bulk-actions';
import { InventoryFolderControls, useInventoryFolderDefinitions } from './inventory-folder-controls';
import { LoadingArtwork } from '@/components/ui/request-loader';
import {
  inventoryAvailabilityDate,
  inventoryDateLabel,
  inventoryTitle,
  inventoryPrice,
  readableValue,
  floorLabel,
  inventoryPossessionLabel,
  inventoryCreatedLabel,
  inventoryTenantLabel,
} from '@brokeriq/shared';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Suspense, useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, SlidersHorizontal, Search, X, Phone, MessageCircle, UserRound, Flame, Download, Rows3, LayoutGrid } from 'lucide-react';
import { type LedgerItem, type PagedLedger, INVENTORY_FILTER_LABELS, formatINR } from '@brokeriq/shared';
import { api, apiBlob, errorMessage } from '@/lib/api';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useDebounced } from '@/lib/hooks';
import { qs } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Dialog } from '@/components/ui/dialog';
import { InventoryFilterFields } from './inventory-filter-fields';
import { toast } from 'sonner';
import { InventoryEntryActions } from './inventory-entry-actions';
import { InventoryTabs } from './inventory-tabs';
import { InventoryHierarchyPicker } from './inventory-hierarchy-picker';
import { SortableTh } from '@/components/ui/sortable-header';

const folderScope = {
  folderMode: '',
  surveyShelf: '',
  currentInventory: '',
  folderYear: '',
  folderMonth: '',
  folderRoom: '',
  folderFurnishing: '',
  folderSector: '',
  customFolderId: '',
};
const initialFilters = {
  ...folderScope,
  archived: '',
  organizationId: '',
  status: '',
  dateFrom: '',
  dateTo: '',
  review: '',
  detailFilters: '',
  sort: '',
  hasPhotos: '',
  hasVideos: '',
  amenities: '',
  verificationStatus: '',
  floor: '',
  sector: '',
  purpose: '',
  propertyType: '',
  category: '',
  bhk: '',
  roomKinds: '',
  minRate: '',
  maxRate: '',
  furnishing: '',
  availability: '',
  sourceType: '',
  minBudget: '',
  maxBudget: '',
  minArea: '',
  maxArea: '',
  areaUnit: '',
  onlyMine: '',
  assignedToId: '',
};
export function InventoryWorkspace() {
  return (
    <Suspense>
      <LedgerInner />
    </Suspense>
  );
}
function LedgerInner() {
  const { user } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const isSuper = user?.role === 'SUPER_ADMIN';
  const folders = useInventoryFolderDefinitions(!isSuper);
  const canExport = hasDelegatedAccess(user, 'inventory', 'export');
  const canBulkEdit = hasDelegatedAccess(user, 'inventory', 'edit', 'publish');
  const canPublish = hasDelegatedAccess(user, 'inventory', 'publish');
  const canReviewPublication = hasDelegatedAccess(user, 'inventory', 'approve');
  const basePath = isSuper ? '/admin/inventory' : '/broker/inventory';
  const params = useSearchParams();
  const [search, setSearch] = useRouteState('inventory-workspace.search', params.get('search') ?? '');
  const term = useDebounced(search);
  const [filters, setFilters] = useRouteState<Record<string, string>>('inventory-workspace.filters', {
    ...initialFilters,
    ...Object.fromEntries(Object.keys(initialFilters).flatMap((key) => (params.get(key) ? [[key, params.get(key)!]] : []))),
  });
  const [filterOpen, setFilterOpen] = useRouteState('inventory-workspace.filterOpen', params.get('openFilters') === '1');
  const resetFilters = { ...initialFilters, ...Object.fromEntries(Object.keys(folderScope).map((key) => [key, params.get(key) ?? ''])) };
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useRouteState('inventory-workspace.sort', { sortBy: 'createdAt', sortOrder: 'desc' });
  const [layout, setLayout] = useRouteState<'TABLE' | 'CARDS'>('inventory-workspace.layout', 'TABLE');
  const filterKey = JSON.stringify([search, filters, sort]);
  const [pagination, setPagination] = useRouteState('inventory-workspace.pagination', { filterKey, page: 1 });
  const page = pagination.filterKey === filterKey ? pagination.page : 1;
  const setPage = (next: number) => setPagination({ filterKey, page: next });
  const requestedId = params.get('item');
  useEffect(() => {
    if (requestedId) router.replace(`${basePath}/${encodeURIComponent(requestedId)}`);
  }, [basePath, requestedId, router]);
  const [exporting, setExporting] = useState(false);
  const qc = useQueryClient();
  useEffect(() => {
    setSelected([]);
  }, [term, filters, sort]);
  const query = useQuery({
    queryKey: ['ledger', term, filters, page, sort],
    refetchInterval: (state) => inventoryAccessRefreshInterval(state.state.data?.items ?? []),
    queryFn: () => api<PagedLedger>(`/inventory${qs({ search: term, ...filters, page, pageSize: 50, ...sort })}`),
  });
  const accessClock = useInventoryAccessClock(query.data?.items ?? []);
  const visibleItems = query.data?.items.filter((item) => !inventoryAccessNeedsRefresh(item, accessClock)) ?? [];
  const stats = useQuery({
    queryKey: ['ledger-stats', filters.organizationId],
    queryFn: () => api<any>(`/inventory/stats${qs({ organizationId: filters.organizationId })}`),
  });
  const sectors = useQuery({
    queryKey: ['ledger-sectors', filters.organizationId],
    queryFn: () => api<{ sector: string; count: number }[]>(`/inventory/sectors${qs({ organizationId: filters.organizationId })}`),
  });
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const team = useQuery({
    queryKey: ['broker-team', 'inventory-assignees', user?.id],
    queryFn: () => api<any>(delegated ? '/inventory/assignees' : '/broker/team'),
    enabled: user?.role === 'BROKER_ADMIN' || (delegated && hasDelegatedAccess(user, 'inventory', 'assign')),
  });
  const teamMembers: any[] = (Array.isArray(team.data) ? team.data : (team.data as any)?.members) || [];
  async function refresh() {
    await Promise.all(
      ['ledger', 'ledger-stats', 'ledger-sectors', 'broker-dashboard', 'enterprise-dashboard'].map((key) => qc.invalidateQueries({ queryKey: [key] })),
    );
  }
  async function bulk(data: Record<string, string>) {
    try {
      await api('/inventory/bulk/update', { method: 'PATCH', body: { ids: selected, data } });
      setSelected([]);
      await refresh();
      toast.success('Properties updated');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  async function exportCsv(selectedOnly = false) {
    setExporting(true);
    try {
      const blob = await apiBlob(`/inventory/export${qs({ search: term, ...filters, ...sort, ...(selectedOnly ? { ids: selected.join(',') } : {}) })}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'brokeriq-inventory.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }
  const count = Object.values(filters).filter(Boolean).length;
  const availableView = !isSuper && filters.folderMode === 'AVAILABLE';
  return (
    <div className="inventory-ledger-studio">
      <PageHeader
        title={isSuper ? 'All firms · Inventory' : availableView ? 'Available Inventory' : 'All Inventory'}
        subtitle={
          isSuper
            ? undefined
            : availableView
              ? 'Confirmed available properties matching your selected sector and filters.'
              : 'All records, including older and incomplete entries.'
        }
        actions={
          <>
            <button
              disabled={!canExport || exporting}
              onClick={() => exportCsv()}
              title="Export filtered CSV"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50"
            >
              <Download size={16} aria-hidden="true" />
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
            {isSuper ? (
              <button
                disabled={isSuper && !filters.organizationId}
                title={isSuper && !filters.organizationId ? 'Choose a firm before adding a property' : undefined}
                onClick={() => router.push(`${basePath}/new${qs({ organizationId: isSuper ? filters.organizationId : undefined })}`)}
                className="flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
              >
                <Plus size={16} />
                Add property
              </button>
            ) : (
              <>
                <InventoryEntryActions createHref={`${basePath}/new${qs({ sector: filters.folderSector, customFolderId: filters.customFolderId })}`} />
                <InventoryFolderControls
                  onCreated={(folder) =>
                    setFilters({
                      ...filters,
                      folderSector: folder.kind === 'SECTOR' ? folder.label : '',
                      customFolderId: folder.kind === 'CUSTOM' ? folder.id : '',
                    })
                  }
                />
              </>
            )}
          </>
        }
      />
      {!isSuper && <InventoryTabs active={availableView ? '/broker/inventory' : '/broker/inventory/data'} />}
      <div className="inventory-ledger-summary">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <span className="font-semibold text-fg">
            <b>{stats.data?.total == null ? '—' : Number(stats.data.total).toLocaleString('en-IN')}</b>{' '}
            <span className="text-muted font-normal">Total Properties</span>
          </span>
          <span className="h-3 w-px bg-line" />
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <b>{stats.data?.available == null ? '—' : Number(stats.data.available).toLocaleString('en-IN')}</b> Available
          </span>
          <span className="h-3 w-px bg-line" />
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            <b>{stats.data?.unknown == null ? '—' : Number(stats.data.unknown).toLocaleString('en-IN')}</b> Unverified
          </span>
        </div>
        <div className="text-xs text-muted">
          Showing <b>{query.data?.total ?? 0}</b> properties
        </div>
      </div>
      {isSuper && (
        <section className="mb-4 flex flex-wrap items-start gap-4 rounded-xl border border-line bg-surface p-4" aria-label="Inventory hierarchy">
          <InventoryHierarchyPicker
            kind="organizations"
            value={filters.organizationId}
            onChange={(organizationId) => {
              setFilters({ ...filters, organizationId, assignedToId: '' });
            }}
          />
          <InventoryHierarchyPicker
            key={filters.organizationId}
            kind="members"
            organizationId={filters.organizationId || undefined}
            value={filters.assignedToId}
            onChange={(assignedToId) => setFilters({ ...filters, assignedToId })}
          />
          <p className="max-w-sm self-center text-xs text-muted">
            No firm is selected automatically. All-firms totals include every firm; select a firm before creating a property.
          </p>
        </section>
      )}
      <div className="inventory-list-toolbar data-toolbar mb-3 flex flex-wrap items-center gap-2">
        {!isSuper && !!folders.data?.length && (
          <select
            aria-label="Inventory folder"
            className="rounded-xl border border-line bg-surface p-2 text-sm"
            value={filters.customFolderId || filters.folderSector}
            onChange={(event) => {
              const folder = folders.data?.find(({ id, label }) => id === event.target.value || label === event.target.value);
              setFilters({
                ...filters,
                customFolderId: folder?.kind === 'CUSTOM' ? folder.id : '',
                folderSector: folder?.kind === 'SECTOR' ? folder.label : '',
              });
            }}
          >
            <option value="">All folders</option>
            {filters.folderSector && !folders.data.some(({ label }) => label === filters.folderSector) && <option>{filters.folderSector}</option>}
            {folders.data.map((folder) => (
              <option key={folder.id} value={folder.kind === 'CUSTOM' ? folder.id : folder.label}>
                {folder.label}
              </option>
            ))}
          </select>
        )}
        <div className="flex min-w-[240px] flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3">
          <Search size={17} className="text-muted" />
          <input
            aria-label="Search inventory"
            placeholder="Property ID, house, locality, contact or notes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full bg-transparent text-sm outline-none"
          />
        </div>
        <button
          onClick={() => setFilters({ ...filters, onlyMine: filters.onlyMine === 'true' ? '' : 'true' })}
          className={`flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
            filters.onlyMine === 'true' ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-line bg-surface text-muted hover:text-fg'
          }`}
        >
          <UserRound className="size-4" /> My Properties
        </button>
        {user?.role !== 'BROKER_AGENT' && teamMembers.length > 0 && (
          <select
            aria-label="Filter by assignee"
            value={filters.assignedToId || ''}
            onChange={(e) => setFilters({ ...filters, assignedToId: e.target.value })}
            className="h-11 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-fg outline-none"
          >
            <option value="">All Assignees</option>
            {teamMembers.map((m: any) => (
              <option key={m.id} value={m.id}>
                {m.name || m.email || m.phone} ({m.role === 'BROKER_ADMIN' ? 'Admin' : 'Agent'})
              </option>
            ))}
          </select>
        )}
        <button
          onClick={() => setFilterOpen(true)}
          className="flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold"
        >
          <SlidersHorizontal size={16} />
          Filters {count > 0 && `(${count})`}
        </button>
      </div>
      {!!count && (
        <div className="mb-3 flex flex-wrap gap-2">
          {Object.entries(filters)
            .filter(([key, value]) => value && !(key in folderScope && params.get(key) === value))
            .map(([key, value]) => (
              <button
                key={key}
                onClick={() => setFilters({ ...filters, [key]: '' })}
                className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-xs text-brand-700"
              >
                {INVENTORY_FILTER_LABELS[key] ?? key}: {value}
                <X size={12} />
              </button>
            ))}
          <button onClick={() => setFilters(resetFilters)} className="text-xs text-muted">
            Reset filters
          </button>
        </div>
      )}
      <ListJump page={page} totalPages={query.data?.totalPages ?? 1} onPage={setPage} />
      {canBulkEdit && (
        <InventoryBulkActions
          key={filterKey + (user?.id ?? '')}
          selected={selected}
          onSelect={setSelected}
          pageIds={visibleItems.filter((item) => !item.deletedAt).map(({ id }) => id) ?? []}
          filters={{ search: term, ...filters, ...sort }}
          count={query.data?.total ?? 0}
        />
      )}
      {!!selected.length && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">
          <b>{selected.length} selected</b>
          <>
            <button disabled={!canBulkEdit || visibleItems.some((i) => selected.includes(i.id) && !!i.deletedAt)} onClick={() => bulk({ status: 'ACTIVE' })}>
              Make active
            </button>
            <button disabled={!canBulkEdit || visibleItems.some((i) => selected.includes(i.id) && !!i.deletedAt)} onClick={() => bulk({ status: 'DRAFT' })}>
              Make draft
            </button>
            <button disabled={!canBulkEdit || visibleItems.some((i) => selected.includes(i.id) && !!i.deletedAt)} onClick={() => bulk({ status: 'INACTIVE' })}>
              Make inactive
            </button>
          </>

          <button disabled={!canExport || exporting} onClick={() => exportCsv(true)}>
            Export selected CSV
          </button>
          <button onClick={() => setSelected([])}>Clear</button>
        </div>
      )}
      <div className="inventory-layout-toggle mb-2 flex justify-end gap-2" role="group" aria-label="Inventory layout">
        {(['TABLE', 'CARDS'] as const).map((value) => (
          <button
            key={value}
            aria-pressed={layout === value}
            onClick={() => setLayout(value)}
            className={`min-h-11 rounded-xl border px-4 text-xs font-semibold ${layout === value ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface'}`}
          >
            {value === 'TABLE' ? <Rows3 className="size-4" aria-hidden="true" /> : <LayoutGrid className="size-4" aria-hidden="true" />}
            {value === 'TABLE' ? 'Table view' : 'Card view'}
          </button>
        ))}
      </div>
      {query.error ? (
        <p role="alert" className="p-4 text-rose-600">
          {errorMessage(query.error)} <button onClick={() => query.refetch()}>Retry</button>
        </p>
      ) : layout === 'CARDS' ? (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleItems.map((item) => {
            const phone = item.contacts?.find((c) => c.phone)?.phone ?? item.ownerPhone;
            return (
              <article
                key={item.id}
                onClick={() => router.push(`${basePath}/${encodeURIComponent(item.id)}`)}
                className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-line bg-surface p-4 shadow-sm transition-all hover:border-brand-500/40 hover:shadow-md cursor-pointer"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-700">
                      {item.purpose || 'Unknown'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          item.availability === 'AVAILABLE'
                            ? 'bg-emerald-50 text-emerald-700'
                            : item.availability === 'RENTED' || item.availability === 'SOLD'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {item.availability || 'UNKNOWN'}
                      </span>
                      {item.matchingLeadsCount != null && item.matchingLeadsCount > 0 && (
                        <span
                          className="inline-flex items-center rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700"
                          title={`${item.matchingLeadsCount} leads match`}
                        >
                          <Flame className="mr-1 size-3" /> {item.matchingLeadsCount}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5">
                    <h3 className="font-display text-base font-semibold text-fg group-hover:text-brand-600 transition-colors">
                      {inventoryTitle(item)}
                      {isSuper && <span className="mt-1 block text-xs font-normal text-muted">{item.organization?.name || item.organizationId}</span>}
                    </h3>
                    <p className="text-xs text-muted font-medium">
                      {[item.sector || 'Locality not recorded', item.propertyCode].filter(Boolean).join(' · ')}
                      {item.deletedAt && ' · Archived'}
                    </p>
                  </div>

                  {!!inventoryAvailabilityDate(item) && (
                    <p className="mt-2 text-xs text-muted">Available from: {inventoryDateLabel(inventoryAvailabilityDate(item)!)}</p>
                  )}
                  <p className="mt-1 text-xs text-muted">
                    {t(inventoryCreatedLabel(item))} · {t(inventoryPossessionLabel(item))}
                  </p>
                  <div className="mt-2.5 flex items-baseline gap-1.5">
                    <span className="font-display text-xl font-semibold leading-8 tracking-tight text-fg">{inventoryPrice(item)}</span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {[
                      item.bhk ? `${item.bhk} ${item.roomKind || 'BHK'}` : null,
                      item.floor ? floorLabel(item.floor) : null,
                      item.area != null ? `${item.area} ${item.areaUnit ?? 'sq ft'}` : null,
                      item.furnishing ? readableValue(item.furnishing) : null,
                    ]
                      .filter(Boolean)
                      .map((val, i) => (
                        <span key={i} className="rounded-lg bg-surface-2 px-2 py-0.5 text-[11px] text-muted font-medium">
                          {val}
                        </span>
                      ))}
                  </div>

                  <InventoryHighlights item={item} />
                  <div className="mt-3 flex items-center gap-1.5 text-[11px] text-muted">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-brand-100 text-[9px] font-semibold text-brand-700">
                      {(item.assignedTo?.name || item.createdBy?.name || 'U').charAt(0).toUpperCase()}
                    </span>
                    <span className="truncate font-medium">
                      {item.assignedTo?.name || (item.createdById === user?.id ? 'You' : item.createdBy?.name || 'Unassigned')}
                    </span>
                  </div>
                </div>

                <div className="mt-3.5 flex items-center justify-between border-t border-line pt-2.5" onClick={(e) => e.stopPropagation()}>
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    <input
                      type="checkbox"
                      aria-label={`Select property ${item.houseNo ?? item.id}`}
                      checked={selected.includes(item.id)}
                      onChange={() => setSelected(selected.includes(item.id) ? selected.filter((id) => id !== item.id) : [...selected, item.id])}
                    />
                    <span>{item.sourceType === 'PDF_REGISTER' ? 'Register' : readableValue(item.sourceType)}</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {phone && (
                      <a
                        href={`https://wa.me/91${phone.replace(/\D/g, '').slice(-10)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-line bg-surface p-1.5 text-emerald-600 hover:bg-emerald-50 transition-colors"
                        title="WhatsApp Owner"
                      >
                        <MessageCircle size={14} />
                      </a>
                    )}
                    <button
                      onClick={() => router.push(`${basePath}/${encodeURIComponent(item.id)}`)}
                      className="rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition-colors"
                    >
                      Details →
                    </button>
                    <InventoryRowActions
                      item={item}
                      basePath={basePath}
                      isSuper={isSuper}
                      canPublish={canPublish}
                      canReviewPublication={canReviewPublication}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <div className="inventory-card-sort flex flex-wrap items-center gap-2 border-b border-line p-3" aria-label="Sort inventory records">
            <label className="mr-2 flex min-h-11 items-center gap-2 text-xs font-semibold text-muted">
              <input
                aria-label="Select this page"
                type="checkbox"
                checked={!!visibleItems.length && visibleItems.every((i) => selected.includes(i.id))}
                onChange={(e) => setSelected(e.target.checked ? visibleItems.map((i) => i.id) : [])}
              />
              Select page
            </label>
            <span className="text-xs font-semibold text-muted">Sort:</span>
            {(
              [
                ['createdAt', 'Recent'],
                ['houseNo', 'Property'],
                ['sector', 'Locality'],
                ['monthlyRent', 'Price'],
                ['availability', 'Availability'],
              ] as const
            ).map(([column, label]) => (
              <button
                key={column}
                type="button"
                aria-pressed={sort.sortBy === column}
                onClick={() => {
                  setFilters((f) => ({ ...f, sort: '' }));
                  setSort({ sortBy: column, sortOrder: sort.sortBy === column && sort.sortOrder === 'asc' ? 'desc' : 'asc' });
                }}
                className={`min-h-11 rounded-xl border px-3 text-xs font-semibold ${sort.sortBy === column ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-line bg-surface text-muted'}`}
              >
                {label}
                {sort.sortBy === column ? (sort.sortOrder === 'asc' ? ' ↑' : ' ↓') : ''}
              </button>
            ))}
          </div>
          <table className="inventory-list-table w-full min-w-[1050px] text-left text-xs">
            <thead className="border-b border-line bg-surface-2 text-muted">
              <tr>
                <th className="py-2.5 px-3 w-8">
                  <input
                    aria-label="Select this page"
                    type="checkbox"
                    checked={!!visibleItems.length && visibleItems.every((i) => selected.includes(i.id))}
                    onChange={(e) => setSelected(e.target.checked ? visibleItems.map((i) => i.id) : [])}
                  />
                </th>
                <SortableTh
                  column="houseNo"
                  sortColumn={sort.sortBy}
                  sortDirection={sort.sortBy === 'houseNo' ? (sort.sortOrder as any) : null}
                  onSort={(col) => {
                    setFilters((f) => ({ ...f, sort: '' }));
                    setSort({ sortBy: col, sortOrder: sort.sortBy === col && sort.sortOrder === 'asc' ? 'desc' : 'asc' });
                  }}
                  className="py-2.5 px-3 text-xs whitespace-nowrap"
                >
                  Property
                </SortableTh>
                <SortableTh
                  column="sector"
                  sortColumn={sort.sortBy}
                  sortDirection={sort.sortBy === 'sector' ? (sort.sortOrder as any) : null}
                  onSort={(col) => {
                    setFilters((f) => ({ ...f, sort: '' }));
                    setSort({ sortBy: col, sortOrder: sort.sortBy === col && sort.sortOrder === 'asc' ? 'desc' : 'asc' });
                  }}
                  className="py-2.5 px-3 text-xs whitespace-nowrap"
                >
                  Locality
                </SortableTh>
                <th className="py-2.5 px-3 font-semibold text-xs whitespace-nowrap">Config</th>
                <SortableTh
                  column="monthlyRent"
                  sortColumn={sort.sortBy}
                  sortDirection={sort.sortBy === 'monthlyRent' ? (sort.sortOrder as any) : null}
                  onSort={(col) => {
                    setFilters((f) => ({ ...f, sort: '' }));
                    setSort({ sortBy: col, sortOrder: sort.sortBy === col && sort.sortOrder === 'asc' ? 'desc' : 'asc' });
                  }}
                  className="py-2.5 px-3 text-xs whitespace-nowrap"
                >
                  Price
                </SortableTh>
                <th className="py-2.5 px-3 font-semibold text-xs whitespace-nowrap">Assignee</th>
                <SortableTh
                  column="availability"
                  sortColumn={sort.sortBy}
                  sortDirection={sort.sortBy === 'availability' ? (sort.sortOrder as any) : null}
                  onSort={(col) => {
                    setFilters((f) => ({ ...f, sort: '' }));
                    setSort({ sortBy: col, sortOrder: sort.sortBy === col && sort.sortOrder === 'asc' ? 'desc' : 'asc' });
                  }}
                  className="py-2.5 px-3 text-xs whitespace-nowrap"
                >
                  Availability
                </SortableTh>
                <th className="py-2.5 px-3 font-semibold text-xs whitespace-nowrap">Contact</th>
                <th className="py-2.5 px-3 font-semibold text-xs whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visibleItems.map((item) => {
                const phone = item.contacts?.find((c) => c.phone)?.phone ?? item.ownerPhone;
                return (
                  <tr
                    key={item.id}
                    onClick={() => router.push(`${basePath}/${encodeURIComponent(item.id)}`)}
                    className="hover:bg-surface-2/60 transition-colors cursor-pointer group"
                  >
                    <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        aria-label={`Select property ${item.houseNo ?? item.id}`}
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        onChange={(e) => setSelected(e.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))}
                      />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-brand-600 group-hover:underline">
                          {item.houseNo || '—'}
                          {isSuper && <span className="mt-1 block text-xs font-normal text-muted">{item.organization?.name || item.organizationId}</span>}
                          {item.deletedAt && <span className="ml-1 text-xs text-rose-600">Archived</span>}
                          {item.unitLabel && ` · ${item.unitLabel}`}
                        </span>
                        {item.floor && <span className="text-[11px] text-muted">({floorLabel(item.floor)})</span>}
                      </div>
                      {item.propertyCode && <span className="block text-xs text-muted">{item.propertyCode}</span>}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inventory-mobile-field-label">Locality</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{item.sector || '—'}</span>
                        {item.purpose && (
                          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-brand-700">{item.purpose}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inventory-mobile-field-label">Configuration</span>
                      <span>{item.bhk ? `${item.bhk} BHK` : '—'}</span>
                      {item.furnishing && <span className="ml-1 text-[11px] text-muted">· {item.furnishing.replace(/_/g, ' ').toLowerCase()}</span>}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-semibold">
                      <span className="inventory-mobile-field-label">Price</span>
                      {item.purpose === 'RENT' && item.monthlyRent != null
                        ? `${formatINR(item.monthlyRent)}/mo`
                        : item.totalSalePrice != null
                          ? formatINR(item.totalSalePrice)
                          : item.ratePerArea != null
                            ? `${formatINR(item.ratePerArea)}/${item.rateAreaUnit}`
                            : '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inventory-mobile-field-label">Assignee</span>
                      <div className="flex items-center gap-1.5">
                        <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700">
                          {(item.assignedTo?.name || item.createdBy?.name || 'U').charAt(0).toUpperCase()}
                        </div>
                        <span className="truncate max-w-[110px] text-xs font-medium" title={item.assignedTo?.name || item.createdBy?.name || 'Unassigned'}>
                          {item.assignedTo?.name || (item.createdById === user?.id ? 'You' : item.createdBy?.name || 'Unassigned')}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inventory-mobile-field-label">Availability</span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.availability === 'AVAILABLE'
                              ? 'bg-emerald-50 text-emerald-700'
                              : item.availability === 'RENTED' || item.availability === 'SOLD'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {item.availability || 'UNKNOWN'}
                        </span>
                        {item.matchingLeadsCount != null && item.matchingLeadsCount > 0 && (
                          <span
                            className="inline-flex items-center rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700"
                            title={`${item.matchingLeadsCount} leads match`}
                          >
                            <Flame className="mr-1 size-3" /> {item.matchingLeadsCount}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <span className="inventory-mobile-field-label">Contact</span>
                      {phone ? (
                        <div className="flex items-center gap-2">
                          <a href={`tel:${phone}`} aria-label={`Call ${phone}`} className="text-muted hover:text-brand-600">
                            <Phone size={13} />
                          </a>
                          <span className="text-xs">{phone}</span>
                          <a
                            href={`https://wa.me/91${phone.replace(/\D/g, '').slice(-10)}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`WhatsApp ${phone}`}
                            className="text-emerald-600 hover:text-emerald-700"
                          >
                            <MessageCircle size={13} />
                          </a>
                        </div>
                      ) : (
                        <span className="text-muted text-xs">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <span className="inventory-mobile-field-label">Actions</span>
                      <InventoryRowActions
                        item={item}
                        basePath={basePath}
                        isSuper={isSuper}
                        canPublish={canPublish}
                        canReviewPublication={canReviewPublication}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {query.isLoading && <LoadingArtwork className="h-16" label="Loading inventory…" />}
          {query.data?.total === 0 && (
            <div className="p-10 text-center">
              <h2 className="font-semibold">No properties match</h2>
              <p className="mt-2 text-sm text-muted">Change filters, import a source or add a property.</p>
            </div>
          )}
        </div>
      )}
      <div className="mt-4 flex items-center justify-between text-sm">
        <span>
          {query.data?.total ?? 0} records · Page {page}
        </span>
        <div className="flex gap-4">
          <button
            disabled={page === 1}
            onClick={() => {
              setSelected([]);
              setPage(page - 1);
            }}
          >
            Previous
          </button>
          <button
            disabled={!query.data || page >= query.data.totalPages}
            onClick={() => {
              setSelected([]);
              setPage(page + 1);
            }}
          >
            Next
          </button>
        </div>
      </div>
      <Dialog open={filterOpen} onOpenChange={setFilterOpen} title="Filter inventory">
        <InventoryFilterFields
          filters={filters}
          setFilters={setFilters}
          sectors={sectors.data?.map(({ sector }) => sector) ?? []}
          canViewArchived={user?.role !== 'BROKER_AGENT'}
        />
        <button onClick={() => setFilterOpen(false)} className="mt-5 rounded-xl bg-brand-600 px-5 py-2 text-white">
          Show results
        </button>
      </Dialog>
    </div>
  );
}
