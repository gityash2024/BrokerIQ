'use client';
import { canEditAssignedInventory } from '@brokeriq/shared';
import { PropertyGradeEditor } from '@/components/broker/property-grade-editor';
import { InventoryHighlights } from '@/components/broker/inventory-highlights';
import { SectorDelegation } from '@/components/broker/sector-delegation';
import { DateInput } from '@/components/ui/date-input';

import { BudgetInput } from '@/components/ui/budget-input';
import { ListJump } from '@/components/ui/list-jump';
import { InventoryBulkActions } from './inventory-bulk-actions';
import { pushRouteView, useRouteState } from '@/lib/navigation';
import { inventoryAccessNeedsRefresh, inventoryAccessRefreshInterval } from '@brokeriq/shared';
import { useInventoryAccessClock } from '@/lib/use-inventory-access-clock';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Folder,
  KeyRound,
  Phone,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  hasDelegatedAccess,
  isAvailableInventoryGroup,
  inventoryPossessionLabel,
  inventoryCreatedLabel,
  inventoryTenantLabel,
  inventoryAvailabilityDate,
  inventoryAvailabilityLabel,
  lastSurveyNoAnswer,
  normalizePropertyCode,
  type SurveyWhatsAppNote,
  inventoryDate,
  inventoryDateFilter,
  inventoryFilterDay,
  inventoryPrice,
  inventoryCardTitle,
  inventoryConfigurationLabel,
  readableValue,
  type InventoryFolder,
  type InventoryFolderMode,
  type InventoryFolders,
  type LedgerItem,
  type PagedLedger,
} from '@brokeriq/shared';
import { PageHeader } from '@/components/panel/shell';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { ApiErrorState } from '@/components/ui/api-error';
import { Button } from '@/components/ui/button';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useDebounced } from '@/lib/hooks';
import { qs } from '@/lib/utils';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { InventoryEntryActions } from './inventory-entry-actions';
import { InventoryTabs } from './inventory-tabs';
import { AvailabilitySwitch } from './inventory-status-actions';
import { InventoryRecordActions } from './inventory-record-actions';
import { InventoryFolderControls } from './inventory-folder-controls';
import { InventoryFilterFields } from './inventory-filter-fields';

const initial = { sector: '', minBudget: '', maxBudget: '', dateFrom: '', dateTo: '' };
const inputClass = 'w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm';

export function InventoryFoldersPage({
  initialMode = 'AVAILABLE',
  initialSector,
}: { initialMode?: Exclude<InventoryFolderMode, 'REVIEW'>; initialSector?: string } = {}) {
  const router = useRouter();
  const [today, setToday] = useState(inventoryDate);
  const current = today.slice(0, 7);
  useEffect(() => {
    const timer = setInterval(() => setToday(inventoryDate()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const { user } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [mode, setMode] = useRouteState('inventory-folders.mode', initialMode);
  const survey = mode === 'SURVEY';
  const [notesOpen, setNotesOpen] = useState(false);
  const [surveyShelf, setSurveyShelf] = useRouteState<'PENDING' | 'NO_ANSWER'>('inventory-folders.surveyShelf', 'PENDING');
  const [hideEmptyFolders, setHideEmptyFolders] = useRouteState('inventory-folders.hideEmptyFolders', false);
  const [selectedPath, setPath] = useRouteState<InventoryFolder[]>(
    'inventory-folders.selectedPath',
    initialMode === 'SURVEY' && initialSector ? [{ key: initialSector, label: initialSector, count: 0 }] : [],
  );
  const kind = selectedPath[0]?.kind;
  const path = mode === 'AVAILABLE' && !kind && selectedPath.length && !isAvailableInventoryGroup(selectedPath[0]?.key) ? [] : selectedPath;
  const availableGroup = mode === 'AVAILABLE' && !kind && isAvailableInventoryGroup(path[0]?.key) ? path[0].key : undefined;
  const [search, setSearch] = useRouteState('inventory-folders.search', '');
  const [filters, setFilters] = useRouteState<Record<string, string>>('inventory-folders.filters', initial);
  const [advancedDraft, setAdvancedDraft] = useState<Record<string, string> | null>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [refinementsOpen, setRefinementsOpen] = useState(false);
  const [dates, setDates] = useState({ from: '', to: '' });
  const [page, setPage] = useRouteState('inventory-folders.page', 1);
  const [busy, setBusy] = useState('');
  const term = useDebounced(search);
  const shelf = {
    folderMode: mode,
    ...(mode === 'AVAILABLE' ? { availableView: 'TRANSACTION_SECTOR', availableGroup } : {}),
    surveyShelf: survey ? surveyShelf : undefined,
    ...(hideEmptyFolders ? { hideEmptyFolders: 'true' } : {}),
    currentInventory: mode === 'AVAILABLE' ? 'true' : undefined,
    ...(kind === 'CUSTOM'
      ? { customFolderId: path[0].key }
      : kind === 'SECTOR'
        ? { folderSector: path[0].key }
        : survey
          ? { folderSector: path[0]?.key }
          : term
            ? {}
            : mode === 'AVAILABLE'
              ? { folderSector: path[1]?.key, folderFurnishing: path[2]?.key }
              : { folderSector: path[0]?.key }),
  };
  const filter = {
    ...filters,
    dateFrom: inventoryDateFilter(filters.dateFrom),
    dateTo: inventoryDateFilter(filters.dateTo, true),
    search: survey && !path.length && !normalizePropertyCode(term) ? '' : term,
  };
  const leaf = !!kind || Boolean(normalizePropertyCode(term)) || (!survey && Boolean(term)) || path.length === (mode === 'AVAILABLE' ? 3 : 1);
  const notes = useQuery({
    queryKey: ['survey-whatsapp-notes', user?.id],
    queryFn: () => api<SurveyWhatsAppNote[]>('/inventory/survey-notes'),
    enabled: survey && notesOpen && user?.role === 'BROKER_ADMIN',
  });
  const folders = useQuery({
    queryKey: ['inventory-folders', user?.id, today, shelf, filter],
    queryFn: () => api<InventoryFolders>(`/inventory/folders${qs({ ...filter, ...shelf })}`),
    enabled: !!user && (!leaf || survey),
  });
  const records = useQuery({
    queryKey: ['inventory-folder-items', user?.id, today, shelf, filter, page],
    queryFn: () => api<PagedLedger>(`/inventory${qs({ ...filter, ...shelf, page, pageSize: 30 })}`),
    enabled: !!user && leaf,
    refetchInterval: (state) => inventoryAccessRefreshInterval(state.state.data?.items ?? []),
  });
  const canEdit = hasDelegatedAccess(user, 'inventory', 'edit');
  const cachedRecords = records.data?.items ?? [];
  const accessClock = useInventoryAccessClock(cachedRecords);
  const expiredIds = new Set(cachedRecords.filter((item) => inventoryAccessNeedsRefresh(item, accessClock)).map((item) => item.id));
  const visibleRecords = cachedRecords.filter((item) => !expiredIds.has(item.id));
  const bulkScope = JSON.stringify([user?.id, user?.organization?.id, shelf, filter]);
  const [bulkSelection, setBulkSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const selection = bulkSelection.scope === bulkScope ? bulkSelection.ids.filter((id) => !expiredIds.has(id)) : [];
  const select = (ids: string[]) => setBulkSelection({ scope: bulkScope, ids });
  const expiredSelection = bulkSelection.ids.filter((id) => expiredIds.has(id)).join('\0');
  useEffect(() => {
    if (expiredSelection) setBulkSelection((current) => ({ ...current, ids: current.ids.filter((id) => !expiredSelection.split('\0').includes(id)) }));
  }, [expiredSelection]);
  const customFolderId = kind === 'CUSTOM' ? path[0].key : undefined;
  const folderMonth = current;
  const sector =
    mode === 'AVAILABLE' && availableGroup ? path[1]?.key : kind === 'SECTOR' || (survey && !kind && path[0]?.key !== '__unset__') ? path[0]?.key : undefined;
  const createUrl = `/broker/inventory/new${qs({ makeAvailable: '1', sector, customFolderId, directoryMonth: folderMonth, furnishing: mode === 'AVAILABLE' && availableGroup ? path[2]?.key : undefined, purpose: availableGroup !== 'COMMERCIAL' ? availableGroup : undefined, category: availableGroup === 'COMMERCIAL' ? 'COMMERCIAL' : undefined })}`;
  const activeQuery = leaf ? records : folders;
  const photoCounts = leaf ? records.data?.photoCounts : folders.data?.photoCounts;
  const folderRows = [...(folders.data?.folders ?? []), ...(folders.data?.extraFolders ?? [])];
  const sectors = useQuery({
    queryKey: ['ledger-sectors', user?.id, user?.organization?.id, mode],
    queryFn: () => api<{ sector: string }[]>('/inventory/sectors' + qs({ folderMode: mode })),
    enabled: !!user && advancedDraft !== null,
  });

  function applyAdvancedFilters() {
    if (!advancedDraft) return;
    if (advancedDraft.dateFrom && advancedDraft.dateTo && advancedDraft.dateFrom > advancedDraft.dateTo) {
      toast.error('Enter a valid record date range');
      return;
    }
    setFilters({ ...advancedDraft, dateFrom: inventoryFilterDay(advancedDraft.dateFrom), dateTo: inventoryFilterDay(advancedDraft.dateTo) });
    setPage(1);
    setAdvancedDraft(null);
  }

  function changePath(next: InventoryFolder[]) {
    if (pushRouteView({ 'inventory-folders.selectedPath': next, 'inventory-folders.page': 1 })) return;
    setPath(next);
    setPage(1);
  }
  function setShelf(next: Exclude<InventoryFolderMode, 'REVIEW'>) {
    if (pushRouteView({ 'inventory-folders.mode': next, 'inventory-folders.selectedPath': [], 'inventory-folders.page': 1 })) return;
    setMode(next);
    setPath([]);
    setPage(1);
  }
  async function markNoAnswer(item: LedgerItem) {
    if (!canEdit || item.canEdit === false || busy) return;
    setBusy(item.id);
    try {
      await api(`/inventory/${encodeURIComponent(item.id)}/survey-call`, { method: 'PATCH', body: { expectedRevision: item.revision } });
      await Promise.all(['inventory-folder-items', 'ledger-item', 'ledger'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      toast.success('No answer recorded. Property moved to No answer.');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy('');
    }
  }

  async function rentOut(item: LedgerItem) {
    if (
      busy ||
      !window.confirm(
        item.publishedListing?.status === 'ACTIVE' ? 'Mark this property rented out and withdraw its public listing?' : 'Mark this property rented out?',
      )
    )
      return;
    setBusy(item.id);
    try {
      await api(`/inventory/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: { status: 'RENTED', availability: 'RENTED', expectedRevision: item.revision },
      });
      await Promise.all(
        [
          'inventory-folders',
          'inventory-folder-items',
          'ledger',
          'ledger-item',
          'ledger-stats',
          'broker-today',
          'agent-assignments',
          'agent-assignment-records',
        ].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      );
      toast.success('Marked as rented out');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="inventory-browser inventory-studio">
      <PageHeader
        title={survey ? 'Survey' : 'Available Inventory'}
        actions={
          <>
            <InventoryEntryActions
              createHref={survey ? '/broker/inventory/new' + qs({ survey: '1', sector, customFolderId }) : createUrl}
              survey={survey}
              sector={sector}
              customFolderId={customFolderId}
            />
          </>
        }
      />
      <InventoryTabs active={survey ? '/broker/inventory?survey=1' : '/broker/inventory'} />
      <div className="inventory-workbench">
        <aside className="inventory-refinements" aria-label="Inventory filters" data-open={refinementsOpen}>
          <div className="inventory-refinements-heading">
            <SlidersHorizontal className="size-4" />
            <h2>Refine inventory</h2>
          </div>
          <button type="button" className="inventory-mobile-filters" aria-expanded={refinementsOpen} onClick={() => setRefinementsOpen(!refinementsOpen)}>
            <SlidersHorizontal className="size-4" /> Filters <ChevronRight className={`ml-auto size-4 ${refinementsOpen ? 'rotate-90' : ''}`} />
          </button>
          <div className="inventory-filters">
            <div className="inventory-refinement-fields">
              <input
                aria-label="Sector / locality"
                className={inputClass}
                placeholder="Sector / locality"
                value={filters.sector}
                onChange={(event) => {
                  setFilters({ ...filters, sector: event.target.value });
                  setPage(1);
                }}
              />
              <div className="min-w-0">
                <p className="mb-1 text-xs font-medium text-muted">Minimum price</p>
                <BudgetInput
                  purpose={availableGroup === 'SALE' ? 'SALE' : availableGroup === 'RENT' ? 'RENT' : undefined}
                  aria-label="Minimum price"
                  className={inputClass}
                  type="number"
                  min={0}
                  placeholder="Min ₹"
                  value={filters.minBudget}
                  onChange={(event) => {
                    setFilters({ ...filters, minBudget: event.target.value });
                    setPage(1);
                  }}
                />
              </div>
              <div className="min-w-0">
                <p className="mb-1 text-xs font-medium text-muted">Maximum price</p>
                <BudgetInput
                  purpose={availableGroup === 'SALE' ? 'SALE' : availableGroup === 'RENT' ? 'RENT' : undefined}
                  aria-label="Maximum price"
                  className={inputClass}
                  type="number"
                  min={0}
                  placeholder="Max ₹"
                  value={filters.maxBudget}
                  onChange={(event) => {
                    setFilters({ ...filters, maxBudget: event.target.value });
                    setPage(1);
                  }}
                />
              </div>
              <button
                type="button"
                className={inputClass + ' flex items-center gap-2 text-left'}
                onClick={() => {
                  setDates({ from: filters.dateFrom, to: filters.dateTo });
                  setDatesOpen(true);
                }}
              >
                <CalendarDays className="size-4 shrink-0" /> {filters.dateFrom || filters.dateTo ? 'Record dates applied' : 'Record dates'}
              </button>
              <button
                type="button"
                onClick={() => setAdvancedDraft({ ...filters, dateFrom: filter.dateFrom, dateTo: filter.dateTo })}
                className="inventory-advanced-filter inline-flex items-center gap-2 py-2 text-sm font-semibold text-brand-600"
              >
                <SlidersHorizontal className="size-4" /> Advanced filters
              </button>
            </div>
          </div>
        </aside>
        <section className="inventory-results" aria-label="Inventory workspace">
          <div className="inventory-results-top">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl bg-surface-2 p-1" role="group" aria-label="Availability">
                {(['AVAILABLE', 'RENTED', 'SURVEY'] as const).map((status) => (
                  <button
                    key={status}
                    aria-pressed={mode === status}
                    onClick={() => setShelf(status)}
                    className={`min-h-10 rounded-lg px-4 text-sm font-semibold ${mode === status ? 'bg-brand-600 text-white shadow-sm' : 'text-muted hover:text-fg'}`}
                  >
                    {status === 'AVAILABLE' ? (
                      <Building2 className="size-4" aria-hidden="true" />
                    ) : status === 'SURVEY' ? (
                      <ClipboardList className="size-4" aria-hidden="true" />
                    ) : (
                      <KeyRound className="size-4" aria-hidden="true" />
                    )}
                    {status === 'AVAILABLE' ? 'Available' : status === 'SURVEY' ? 'Survey' : 'Rented out'}
                  </button>
                ))}
              </div>
              {survey && (
                <div className="inventory-survey-controls flex flex-wrap gap-2" role="group" aria-label="Survey status">
                  <Button
                    size="sm"
                    variant={surveyShelf === 'PENDING' ? 'primary' : 'secondary'}
                    aria-pressed={surveyShelf === 'PENDING'}
                    onClick={() => {
                      setSurveyShelf('PENDING');
                      setPage(1);
                    }}
                  >
                    <CalendarDays className="size-4" aria-hidden="true" /> Pending {folders.data?.surveyCounts?.pending ?? ''}
                  </Button>
                  <Button
                    size="sm"
                    variant={surveyShelf === 'NO_ANSWER' ? 'primary' : 'secondary'}
                    aria-pressed={surveyShelf === 'NO_ANSWER'}
                    onClick={() => {
                      setSurveyShelf('NO_ANSWER');
                      setPage(1);
                    }}
                  >
                    <Phone className="size-4" aria-hidden="true" /> No answer {folders.data?.surveyCounts?.noAnswer ?? ''}
                  </Button>
                  {user?.role === 'BROKER_ADMIN' && (
                    <Button size="sm" variant="secondary" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>
                      <ClipboardList className="size-4" aria-hidden="true" /> WhatsApp notes
                    </Button>
                  )}
                </div>
              )}
              {!leaf && (
                <label className="inventory-nonempty-toggle flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" checked={hideEmptyFolders} onChange={(event) => setHideEmptyFolders(event.target.checked)} />
                  Show only folders with properties
                </label>
              )}
              {survey ? (
                <p className="basis-full text-sm text-muted">Call the contact and confirm availability before moving a survey property.</p>
              ) : (
                <p className="basis-full text-sm text-muted sm:order-last">
                  Browse properties with complete details. Review older or incomplete records in{' '}
                  <Link href="/broker/inventory/data" className="font-semibold text-brand-600">
                    All Inventory
                  </Link>
                  .
                </p>
              )}
            </div>
            {survey && notesOpen && user?.role === 'BROKER_ADMIN' && (
              <div className="mt-3 space-y-2 rounded-xl border border-line bg-surface p-3">
                {notes.isLoading && <p className="text-sm">Loading notes…</p>}
                {notes.isError && (
                  <Button size="sm" variant="secondary" onClick={() => void notes.refetch()}>
                    Retry notes
                  </Button>
                )}
                {notes.data?.length === 0 && <p className="text-sm text-muted">No WhatsApp notes to review.</p>}
                {notes.data?.map((note) => (
                  <Link key={note.id} href={`/broker/inbox?c=${note.conversationId}`} className="block rounded-lg bg-surface-2 p-2">
                    <strong className="text-sm">
                      {note.conversation.contactName || note.conversation.contactPhone || 'WhatsApp'} ·{' '}
                      {note.state === 'REVIEW' ? 'Needs review' : 'No Survey match'}
                    </strong>
                    <p className="line-clamp-2 whitespace-pre-wrap text-sm text-muted">{note.body}</p>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="inventory-search-toolbar">
            <label className="inventory-search relative">
              <span className="sr-only">Search inventory</span>
              <Search className="absolute left-3 top-3 size-4 text-muted" />
              <input
                className={inputClass + ' pl-9'}
                placeholder="Search Property ID, house, sector or contact"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </label>{' '}
            <span className="inventory-view-label">
              <Folder className="size-4" />
              {leaf ? 'Property records' : 'Folder explorer'}
            </span>
          </div>
          <Dialog
            open={advancedDraft !== null}
            onOpenChange={(open) => {
              if (!open) setAdvancedDraft(null);
            }}
            title="Filter inventory"
          >
            {advancedDraft && (
              <InventoryFilterFields
                filters={advancedDraft}
                setFilters={setAdvancedDraft}
                sectors={sectors.data?.map(({ sector }) => sector) ?? []}
                canViewArchived={user?.role !== 'BROKER_AGENT'}
              />
            )}
            <div className="mt-5 flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setAdvancedDraft(initial)}>
                Reset filters
              </Button>
              <Button type="button" onClick={applyAdvancedFilters}>
                Show results
              </Button>
            </div>
          </Dialog>
          <div className="inventory-results-heading">
            <nav aria-label="Inventory folder path" className="inventory-breadcrumb flex flex-wrap items-center gap-2 text-sm">
              <button className="font-semibold text-brand-600" onClick={() => changePath([])}>
                {mode === 'AVAILABLE' ? 'Available' : readableValue(mode)}
              </button>
              {path.map((folder, index) => (
                <button className="text-muted hover:text-fg" key={folder.key} onClick={() => changePath(path.slice(0, index + 1))}>
                  / {folder.label}
                </button>
              ))}
              {path.length > 0 && (
                <button aria-label="Parent folder" onClick={() => changePath(path.slice(0, -1))}>
                  <ArrowLeft className="size-4" />
                </button>
              )}
            </nav>
            {photoCounts && (
              <div className="inventory-photo-summary flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                <span>With photos: {photoCounts.withPhotos}</span>
                <span>Without photos: {photoCounts.withoutPhotos}</span>
              </div>
            )}
            <div className="inventory-folder-tools">
              <InventoryFolderControls
                onCreated={(folder) =>
                  changePath([{ key: folder.kind === 'CUSTOM' ? folder.id : folder.label, label: folder.label, kind: folder.kind, count: 0 }])
                }
              />
            </div>
          </div>
          {activeQuery.isPending ? (
            <LoadingArtwork label="Loading inventory" />
          ) : activeQuery.isError ? (
            <ApiErrorState error={activeQuery.error} onRetry={() => activeQuery.refetch()} />
          ) : leaf ? (
            <>
              <ListJump page={page} totalPages={records.data?.totalPages ?? 1} onPage={setPage} />
              {canEdit && (
                <InventoryBulkActions
                  key={bulkScope}
                  selected={selection}
                  onSelect={select}
                  pageIds={visibleRecords.filter((item) => item.canEdit !== false).map(({ id }) => id)}
                  filters={{ ...filter, ...shelf }}
                  count={records.data?.total ?? 0}
                />
              )}
              {!visibleRecords.length && <p className="rounded-2xl border border-line p-4 text-muted">No properties match this view.</p>}
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {visibleRecords.map((item) => (
                  <article key={item.id} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
                    {!!selection.length && item.canEdit !== false && (
                      <label className="flex items-center gap-2 px-4 py-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selection.includes(item.id)}
                          onChange={(event) => select(event.target.checked ? [...selection, item.id] : selection.filter((id) => id !== item.id))}
                        />
                        Select {item.propertyCode}
                      </label>
                    )}
                    <Link className="block" href={`/broker/inventory/${encodeURIComponent(item.id)}`}>
                      {item.agentCoverPhotoUrl || item.photoUrls?.[0] ? (
                        // Real property media supplied by the firm.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.agentCoverPhotoUrl || item.photoUrls?.[0]}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-32 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-20 items-center bg-brand-500/5 px-5 text-brand-600">
                          <Building2 className="size-7" />
                        </div>
                      )}
                      <div className="space-y-1 p-4 pb-2">
                        {mode !== 'RENTED' && (
                          <p className="text-sm font-semibold text-brand-600">
                            {mode === 'AVAILABLE' && (inventoryAvailabilityDate(item) ?? '') > today
                              ? inventoryAvailabilityLabel(item)
                              : inventoryPossessionLabel(item)}
                          </p>
                        )}
                        {!survey && <p className="break-words text-xl font-semibold leading-8">{inventoryPrice(item)}</p>}
                        <h3 className="break-words font-semibold">{inventoryCardTitle(item)}</h3>
                        {item.propertyCode && <p className="text-xs text-muted">{item.propertyCode}</p>}
                        <p className="text-sm text-muted">
                          {[inventoryConfigurationLabel(item), item.furnishing ? readableValue(item.furnishing) : null].filter(Boolean).join(' · ')}
                        </p>
                        <InventoryHighlights item={item} />
                        <p className="text-xs text-muted">
                          {t(inventoryCreatedLabel(item))}
                          {mode === 'RENTED' ? ` · ${t(inventoryPossessionLabel(item))}` : ''}
                        </p>
                      </div>
                    </Link>
                    <div className="mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
                      <Link
                        href={`/broker/inventory/${encodeURIComponent(item.id)}`}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600"
                      >
                        View details <ArrowUpRight className="size-4" />
                      </Link>
                      <PropertyGradeEditor item={item} />
                      <InventoryRecordActions item={item} />
                      {survey ? (
                        <>
                          {lastSurveyNoAnswer(item.notes) && <span className="basis-full text-xs text-muted">{lastSurveyNoAnswer(item.notes)}</span>}
                          <Button size="sm" variant="ghost" disabled={!canEdit || item.canEdit === false || !!busy} onClick={() => void markNoAnswer(item)}>
                            <Phone className="size-4" aria-hidden="true" /> No answer
                          </Button>
                          {!!(item.contacts?.find((contact) => contact.phone)?.phone ?? item.ownerPhone) && (
                            <a
                              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-600"
                              href={`tel:${item.contacts?.find((contact) => contact.phone)?.phone ?? item.ownerPhone}`}
                            >
                              <Phone className="size-4" aria-hidden="true" /> Call contact
                            </a>
                          )}
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={(!canEdit && !canEditAssignedInventory(user, item)) || item.canEdit === false}
                            href={`/broker/inventory/${encodeURIComponent(item.id)}/edit?makeAvailable=1`}
                          >
                            <CheckCircle2 className="size-4" aria-hidden="true" /> Confirm availability
                          </Button>
                          <Button size="sm" variant="ghost" disabled={!canEdit || item.canEdit === false || !!busy} onClick={() => void rentOut(item)}>
                            <KeyRound className="size-4" aria-hidden="true" /> Mark rented out
                          </Button>
                        </>
                      ) : (
                        <AvailabilitySwitch
                          active={mode === 'AVAILABLE'}
                          label={mode === 'AVAILABLE' ? 'Mark property rented out' : 'Make property available'}
                          disabled={!canEdit || item.canEdit === false || !!busy}
                          onToggle={() =>
                            mode === 'AVAILABLE' ? void rentOut(item) : router.push(`/broker/inventory/${encodeURIComponent(item.id)}/edit?makeAvailable=1`)
                          }
                        />
                      )}
                    </div>
                  </article>
                ))}
              </div>
              {(records.data?.totalPages ?? 0) > 1 && (
                <div className="flex items-center gap-3">
                  <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </Button>
                  <span className="text-sm">
                    Page {page} of {records.data?.totalPages}
                  </span>
                  <Button variant="secondary" disabled={page >= (records.data?.totalPages ?? 1)} onClick={() => setPage(page + 1)}>
                    Next
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="inventory-folder-list">
              <div className="inventory-folder-list-head" aria-hidden="true">
                <span>Folder</span>
                <span>Properties</span>
                <span />
              </div>
              {folderRows
                .filter((folder) => !survey || !term || folder.label.toLowerCase().includes(term.toLowerCase()))
                .map((folder) => (
                  <div key={folder.key} className="flex items-center gap-2">
                    <button onClick={() => changePath([...path, folder])} className="inventory-folder-row group min-w-0 flex-1">
                      <span
                        className={`grid size-10 shrink-0 place-items-center rounded-xl ${folder.count ? 'bg-brand-500/10 text-brand-600' : 'bg-surface-2 text-muted'}`}
                      >
                        <Folder className="size-5" />
                      </span>
                      <span className="inventory-folder-name">{folder.label}</span>
                      <span className="inventory-folder-count">
                        {folder.count.toLocaleString('en-IN')}
                        <span className="sr-only"> {folder.count === 1 ? 'property' : 'properties'}</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted" />
                    </button>
                    {survey && surveyShelf === 'PENDING' && folder.count > 0 && !path.length && folder.kind !== 'CUSTOM' && (
                      <SectorDelegation sector={folder.key} scope="SURVEY_PENDING" />
                    )}
                  </div>
                ))}
              {!folderRows.length && <p className="col-span-full py-6 text-muted">No folders match this view.</p>}
            </div>
          )}
        </section>
      </div>
      <Dialog open={datesOpen} onOpenChange={setDatesOpen} title="Record dates" size="sm">
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({ ...filters, dateFrom: dates.from, dateTo: dates.to });
            setPage(1);
            setDatesOpen(false);
          }}
        >
          <label className="block text-sm">
            From
            <DateInput
              type="date"
              max={dates.to || undefined}
              className={inputClass}
              value={dates.from}
              onChange={(e) => setDates({ ...dates, from: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            Through
            <DateInput
              type="date"
              min={dates.from || undefined}
              className={inputClass}
              value={dates.to}
              onChange={(e) => setDates({ ...dates, to: e.target.value })}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setFilters({ ...filters, dateFrom: '', dateTo: '' });
                setPage(1);
                setDatesOpen(false);
              }}
            >
              Clear
            </Button>
            <Button type="submit">Apply dates</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
