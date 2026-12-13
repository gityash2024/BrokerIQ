'use client';
import { useInventoryAccessClock } from '@/lib/use-inventory-access-clock';
import { inventoryAccessNeedsRefresh } from '@brokeriq/shared';
import { BackButton } from '@/components/ui/back-button';
import { hasPreviousPage, shouldReturnTo } from '@/lib/navigation';
import { inventoryAccessRefreshInterval } from '@brokeriq/shared';
import { LoadingArtwork } from '@/components/ui/request-loader';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Navigation } from 'lucide-react';
import { toast } from 'sonner';
import {
  hasDelegatedAccess,
  hasAssignedInventoryEditGrant,
  inventoryFolderDefaults,
  inventoryMonth,
  inventoryMonthSchema,
  inventoryTitle,
  isPendingSurvey,
  type LedgerItem,
} from '@brokeriq/shared';
import { PageHeader } from '@/components/panel/shell';
import { ApiErrorState } from '@/components/ui/api-error';
import { InventoryWhatsAppDialog } from '@/components/broker/inventory-whatsapp-dialog';
import { api, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InventoryDetailAccess } from '@/components/broker/inventory-detail-access';
import { SectorDelegation } from '@/components/broker/sector-delegation';
import { InventoryHalfMedia } from '@/components/broker/inventory-half-media';
import { PropertyOwnerPanel } from './property-owner-panel';
import { InventoryDetails } from './inventory-details';
import { PropertyForm } from './property-form';
import { PublicPublish } from './public-publish';

type Mode = 'new' | 'edit' | 'detail' | 'publish';

export function InventoryRecordPage({ base, mode }: { base: '/broker/inventory' | '/admin/inventory'; mode: Mode }) {
  return (
    <Suspense>
      <RecordContent base={base} mode={mode} />
    </Suspense>
  );
}

function RecordContent({ base, mode }: { base: string; mode: Mode }) {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const client = useQueryClient();
  const { user } = useAuth();
  const organizationId = search.get('organizationId') || '';
  const createSurvey = mode === 'new' && base === '/broker/inventory' && search.get('survey') === '1';
  const moving = mode === 'edit' && search.get('move') === '1';
  const makeRented = mode === 'edit' && search.get('makeRented') === '1';
  const makeAvailable = !createSurvey && !makeRented && (search.get('makeAvailable') === '1' || (mode === 'new' && base === '/broker/inventory'));
  const requestedMonth = inventoryMonthSchema.safeParse(search.get('directoryMonth'));
  const folderMonth = requestedMonth.success ? requestedMonth.data : inventoryMonth();
  const defaults = inventoryFolderDefaults(search.get('folderRoom'), search.get('furnishing'));
  const folderDefaults = { sector: search.get('sector') || undefined, customFolderId: search.get('customFolderId') || undefined };
  const superAdmin = user?.role === 'SUPER_ADMIN';
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const assignedEditorOnly = hasAssignedInventoryEditGrant(user) && !hasDelegatedAccess(user, 'inventory', 'edit');
  const allowed =
    !delegated ||
    (mode === 'detail'
      ? hasDelegatedAccess(user, 'inventory', 'view')
      : mode === 'new'
        ? hasDelegatedAccess(user, 'inventory', 'create')
        : mode === 'edit'
          ? hasDelegatedAccess(user, 'inventory', 'view', 'edit')
          : hasDelegatedAccess(user, 'inventory', 'publish') || hasDelegatedAccess(user, 'inventory', 'approve'));
  const detail = id ? `${base}/${encodeURIComponent(id)}` : base;
  const back = mode === 'edit' || mode === 'publish' ? detail : createSurvey ? base + '?survey=1' : base;
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState(false);
  const [changing, setChanging] = useState(false);
  const key = ['ledger-item', user?.id, id];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<LedgerItem>(`/inventory/${encodeURIComponent(id)}`),
    enabled: !!user && !!id && allowed,
    refetchInterval: (state) => (state.state.data ? inventoryAccessRefreshInterval([state.state.data]) : false),
  });
  const accessClock = useInventoryAccessClock(query.data ? [query.data] : []);
  const item = query.error || (query.data && inventoryAccessNeedsRefresh(query.data, accessClock)) ? undefined : query.data;
  const compactSurvey = createSurvey || Boolean(mode === 'edit' && item && isPendingSurvey(item) && !makeAvailable);
  const title =
    mode === 'new'
      ? createSurvey
        ? 'Add survey property'
        : 'Add property'
      : mode === 'edit'
        ? makeAvailable
          ? 'Review property availability'
          : moving
            ? 'Move property'
            : 'Edit property'
        : mode === 'publish'
          ? 'Publish / review property'
          : item
            ? inventoryTitle(item)
            : 'Property details';

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  async function refresh() {
    await Promise.all(
      [
        'ledger-item',
        'ledger',
        'ledger-stats',
        'ledger-sectors',
        'inventory-folders',
        'inventory-folder-items',
        'broker-today',
        'firm-inventory-overview',
        'agent-assignments',
        'agent-assignment-records',
        'broker-dashboard',
        'enterprise-dashboard',
      ].map((prefix) => client.invalidateQueries({ queryKey: [prefix] })),
    );
  }

  async function attachPropertyPhotos(propertyId: string, body: { url: string } | { urls: string[] }) {
    if (item?.detailAccessMode === 'HALF') throw new Error('Media changes require Full access.');
    const updated = await api<LedgerItem>(`/inventory/${propertyId}/photos`, {
      method: 'PATCH',
      ownerContext: captureAccountContext(),
      body,
    });
    client.setQueryData(key, updated);
    await refresh();
  }

  async function archive(restore = false) {
    if (!item || changing || (!restore && !window.confirm('Archive this private property? Any public listing will be withdrawn.'))) return;
    setChanging(true);
    try {
      await api(restore ? `/inventory/${item.id}/restore` : `/inventory/${item.id}`, { method: restore ? 'POST' : 'DELETE' });
      await refresh();
      if (hasPreviousPage()) router.back();
      else router.replace(base);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setChanging(false);
    }
  }

  return (
    <div className={mode === 'detail' ? 'inventory-record space-y-3' : 'space-y-5'}>
      <PageHeader
        title={title}
        actions={
          <BackButton
            variant="secondary"
            href={back}
            onClick={(event) => {
              if (dirty && !window.confirm('Discard unsaved property changes?')) event.preventDefault();
            }}
          >
            <ArrowLeft className="size-4" /> {back === base ? 'Inventory' : 'Property details'}
          </BackButton>
        }
      />
      {!allowed ? (
        <p role="alert">This action is not assigned to your account.</p>
      ) : query.error ? (
        <ApiErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <>
          {mode !== 'new' && !item && <LoadingArtwork variant="form" className="h-72" label="Loading property…" />}
          {mode === 'edit' && item?.canEdit === false && <p role="alert">Only the property owner or assigned member can edit this record.</p>}
          {(mode === 'new' || (mode === 'edit' && item && !item.deletedAt && item.canEdit !== false)) &&
            (superAdmin && mode === 'new' && !organizationId ? (
              <p role="alert">Choose a firm in Inventory before adding a property.</p>
            ) : (
              <section className="workspace-editor-panel card min-w-0">
                {item?.sourceEntry && (
                  <div className="mb-5 rounded-xl bg-surface-2 p-4">
                    {superAdmin || !item.sourceEntry.batch ? (
                      <p className="font-semibold">Source · Page {item.pageNo ?? '—'}</p>
                    ) : (
                      <Link href={`/broker/imports/${item.sourceEntry.batch.id}`} className="font-semibold text-brand-600">
                        View source · Page {item.pageNo ?? '—'}
                      </Link>
                    )}
                    <p className="mt-2 whitespace-pre-wrap text-xs text-muted">{item.sourceEntry.rawText}</p>
                  </div>
                )}
                {moving && (
                  <p className="mb-4 text-sm text-muted">
                    Choose Rent or Sale and the property category below. Saving moves this same property to its matching folder; its ID, photos and contacts
                    stay attached. Enter the correct price for the new transaction.
                  </p>
                )}
                <PropertyForm
                  key={item?.id ?? organizationId}
                  initial={
                    item ??
                    (superAdmin
                      ? { organizationId }
                      : createSurvey
                        ? folderDefaults
                        : makeAvailable
                          ? {
                              purpose: search.get('purpose') === 'SALE' ? 'SALE' : 'RENT',
                              ...(search.get('category') === 'COMMERCIAL' ? { category: 'COMMERCIAL' } : {}),
                              ...defaults,
                              ...folderDefaults,
                            }
                          : {})
                  }
                  activateInMonth={makeAvailable ? (item?.availability === 'AVAILABLE' ? (item.directoryMonth ?? folderMonth) : folderMonth) : undefined}
                  markRented={makeRented}
                  survey={compactSurvey}
                  allowUnits={!compactSurvey}
                  captureSurveyLocation={compactSurvey}
                  requireAvailability={mode === 'edit' && makeAvailable}
                  label={
                    moving
                      ? 'Save property move'
                      : makeRented
                        ? 'Save as rented out'
                        : compactSurvey
                          ? 'Save to Survey'
                          : mode === 'edit' && makeAvailable
                            ? 'Confirm availability'
                            : undefined
                  }
                  onDirty={() => setDirty(true)}
                  onSave={async (input, units, clientMutationId) => {
                    const property = !item && superAdmin ? { ...input, organizationId } : input;
                    const created = units?.length
                      ? (
                          await api<{ items: LedgerItem[] }>(item ? `/inventory/${item.id}/units` : '/inventory/units', {
                            method: 'POST',
                            body: { property, units, clientMutationId: clientMutationId ?? input.clientMutationId },
                          })
                        ).items[0]
                      : await api<LedgerItem>(item ? `/inventory/${item.id}` : '/inventory', {
                          method: item ? 'PATCH' : 'POST',
                          body: property,
                        });
                    setDirty(false);
                    await refresh();
                    const destination = createSurvey
                      ? `${back}${created.sector ? '&sector=' + encodeURIComponent(created.sector) : ''}`
                      : `${base}/${encodeURIComponent(created.id)}`;
                    if (mode === 'edit' && shouldReturnTo(destination)) router.back();
                    else router.replace(destination);
                  }}
                />
              </section>
            ))}
          {item && mode === 'detail' && (
            <div className="min-w-0 space-y-3">
              <div className="grid grid-cols-2 items-start gap-2 lg:grid-cols-5" aria-label="Property actions">
                <InventoryDetailAccess key={`access:${item.id}`} item={item} compact />
                {!!item.sector && <SectorDelegation sector={item.sector} />}
                <InventoryHalfMedia item={item} compact />
                {item.detailAccessMode !== 'HALF' && <PropertyOwnerPanel key={item.id} item={item} compact />}
                <a
                  href="#property-navigation"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold shadow-sm"
                >
                  <Navigation className="size-4 shrink-0" aria-hidden /> Navigation
                </a>
              </div>
              <InventoryDetails
                item={item}
                sourceHref={superAdmin ? null : undefined}
                onEdit={
                  item.canEdit !== false && (!delegated || hasDelegatedAccess(user, 'inventory', 'edit')) ? () => router.push(`${detail}/edit`) : undefined
                }
                onMove={
                  item.detailAccessMode !== 'HALF' && item.canEdit !== false && (!delegated || hasDelegatedAccess(user, 'inventory', 'edit'))
                    ? () => router.push(`${detail}/edit?move=1`)
                    : undefined
                }
                onPublish={
                  !assignedEditorOnly &&
                  item.detailAccessMode !== 'HALF' &&
                  item.canEdit !== false &&
                  (!delegated || hasDelegatedAccess(user, 'inventory', 'publish') || hasDelegatedAccess(user, 'inventory', 'approve'))
                    ? () => router.push(`${detail}/publish`)
                    : undefined
                }
                onMessage={() => setMessage(true)}
                onArchive={
                  !assignedEditorOnly &&
                  item.detailAccessMode !== 'HALF' &&
                  item.canEdit !== false &&
                  !changing &&
                  (!delegated || hasDelegatedAccess(user, 'inventory', 'delete'))
                    ? () => void archive()
                    : undefined
                }
                onRestore={!changing && (superAdmin || user?.role === 'BROKER_ADMIN') ? () => void archive(true) : undefined}
                onSetAgentCoverPhoto={
                  item.detailAccessMode !== 'HALF' &&
                  !item.deletedAt &&
                  (superAdmin || user?.role === 'BROKER_ADMIN' || (delegated && hasDelegatedAccess(user, 'inventory', 'view', 'edit')))
                    ? async (url) => {
                        const updated = await api<LedgerItem>(`/inventory/${item.id}/agent-cover-photo`, {
                          method: 'PATCH',
                          ownerContext: captureAccountContext(),
                          body: { url, expectedRevision: item.revision },
                        });
                        client.setQueryData(key, updated);
                        await refresh();
                        toast.success(url ? 'Agent cover photo saved' : 'Agent cover photo removed');
                      }
                    : undefined
                }
                onUploadPhoto={
                  item.detailAccessMode === 'HALF'
                    ? undefined
                    : item.canEdit !== false && (!delegated || hasDelegatedAccess(user, 'inventory', 'edit'))
                      ? (url) => attachPropertyPhotos(item.id, { url })
                      : undefined
                }
                onUploadExtractedPhotos={
                  item.detailAccessMode === 'HALF'
                    ? undefined
                    : item.canEdit !== false && (!delegated || hasDelegatedAccess(user, 'inventory', 'edit'))
                      ? (urls) => attachPropertyPhotos(item.id, { urls })
                      : undefined
                }
              />
              <InventoryWhatsAppDialog
                open={message}
                onOpenChange={setMessage}
                item={item}
                brokerName={user?.name}
                brokerFirm={item.organization?.name ?? user?.organization?.name ?? ''}
              />
            </div>
          )}
          {item && mode === 'publish' && !item.deletedAt && item.canEdit !== false && (
            <section className="workspace-editor-panel card p-4 sm:p-4">
              <PublicPublish
                item={item}
                onDone={() => {
                  void refresh();
                  toast.success('Publication saved; status follows the required review path');
                  if (shouldReturnTo(detail)) router.back();
                  else router.replace(detail);
                }}
              />
            </section>
          )}
          {item?.deletedAt && mode !== 'detail' && <p role="alert">Restore this property before editing or publishing it.</p>}
        </>
      )}
    </div>
  );
}
