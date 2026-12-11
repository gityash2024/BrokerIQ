'use client';

import { INVENTORY_ACCESS_RECIPIENT_LIMIT, formatUiDateTime, languageOf } from '@brokeriq/shared';
import { useEffect, useState } from 'react';
import { SectorDelegation } from './sector-delegation';
import { Users, KeyRound } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, type LedgerItem, type InventoryAccessMode } from '@brokeriq/shared';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';
import { api, captureAccountContext } from '@/lib/api';
import { HALF_SHARING_CHECKING, HALF_SHARING_UNSUPPORTED, requireHalfSharing } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useApiMutation } from '@/lib/hooks';

type AccessRequest = {
  agentId: string;
  status: string;
  updatedAt: string;
  expiresAt?: string | null;
  editAllowed?: boolean;
  accessMode?: InventoryAccessMode;
  agent: { name: string };
};

export function InventoryDetailAccess({ item, compact = false }: { item: LedgerItem; compact?: boolean }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const review =
    user?.role === 'BROKER_ADMIN' ||
    user?.role === 'SUPER_ADMIN' ||
    (user?.role === 'SUB_BROKER_ADMIN' && hasDelegatedAccess(user, 'inventory', 'view', 'approve_details'));
  const requests = useQuery({
    queryKey: ['inventory-access', item.id, user?.id],
    queryFn: () => api<AccessRequest[]>(`/inventory/${item.id}/access`),
    enabled: compact && review,
  });
  if (!compact) return <InventoryDetailAccessContent item={item} />;
  const pending = requests.data?.filter((row) => row.status === 'PENDING').length ?? 0;
  return (
    <>
      <Button
        variant="secondary"
        className="min-h-11 justify-start"
        style={{ minHeight: 44 }}
        aria-label={t('Property detail access')}
        onClick={() => setOpen(true)}
      >
        <KeyRound className="size-4 shrink-0" aria-hidden />
        <span>{t('Property access')}</span>
        {pending > 0 && <span className="rounded-full bg-brand-500/10 px-1.5 text-xs">{pending}</span>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Property detail access" size="xl">
        {open && <InventoryDetailAccessContent item={item} />}
      </Dialog>
    </>
  );
}
function InventoryDetailAccessContent({ item }: { item: LedgerItem }) {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const client = useQueryClient();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [accessMode, setAccessMode] = useState<InventoryAccessMode>('FULL');
  const [reviewing, setReviewing] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<AccessRequest | null>(null);
  const [hours, setHours] = useState('12');
  const [editAllowed, setEditAllowed] = useState(false);
  useEffect(() => {
    setSelected([]);
    setPendingApproval(null);
    setSelecting(false);
    setReviewing(false);
    setEditAllowed(false);
    setAccessMode('FULL');
  }, [user?.id, user?.organization?.id, item.id]);
  const durationHours = Number(hours);
  const validDuration = Number.isInteger(durationHours) && durationHours >= 1 && durationHours <= 168;
  const canGrantEdit = hasDelegatedAccess(user, 'inventory', 'view', 'edit');
  const canReview =
    user?.role === 'BROKER_ADMIN' ||
    user?.role === 'SUPER_ADMIN' ||
    (user?.role === 'SUB_BROKER_ADMIN' && hasDelegatedAccess(user, 'inventory', 'view', 'approve_details'));
  const locked = user?.role === 'BROKER_AGENT' && !['OWN', 'APPROVED'].includes(item.detailAccess ?? 'OWN');
  const refresh = () =>
    Promise.all(
      ['inventory-access', 'ledger-item', 'ledger', 'inventory-folder-items', 'visit-inventory-picker'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const requests = useQuery({
    queryKey: ['inventory-access', item.id, user?.id],
    queryFn: () => api<AccessRequest[]>(`/inventory/${item.id}/access`),
    enabled: canReview,
  });
  const request = useApiMutation(() => api(`/inventory/${item.id}/access/request`, { method: 'POST' }), {
    success: 'Property access requested',
    onSuccess: refresh,
  });
  const capabilities = useQuery({
    queryKey: ['inventory-access-capabilities', user?.id, user?.organization?.id, user?.role],
    queryFn: () => requireHalfSharing(() => api<unknown>('/inventory/access/capabilities', { cache: 'no-store' })),
    enabled: canReview && (selecting || !!pendingApproval || !!requests.data?.some((row) => row.status === 'PENDING')),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const halfAvailable = capabilities.data === true && !capabilities.error;
  const capabilityHint = capabilities.isFetching
    ? HALF_SHARING_CHECKING
    : capabilities.error instanceof Error
      ? capabilities.error.message
      : HALF_SHARING_UNSUPPORTED;
  const review = useApiMutation(
    async ({ row, action }: { row: AccessRequest; action: 'approve' | 'reject' | 'revoke' }) => {
      const ownerContext = captureAccountContext();
      if (action === 'approve' && accessMode === 'HALF')
        await requireHalfSharing(() => api<unknown>('/inventory/access/capabilities', { ownerContext, cache: 'no-store' }));
      return api(`/inventory/${item.id}/access/${row.agentId}/review`, {
        method: 'POST',
        ownerContext,
        body: { action, expectedUpdatedAt: row.updatedAt, ...(action === 'approve' ? { durationHours, editAllowed, accessMode } : {}) },
      });
    },
    {
      success: 'Property access updated',
      onSuccess: async () => {
        setPendingApproval(null);
        await refresh();
      },
    },
  );
  const agents = useQuery({
    queryKey: ['inventory-access-agents', item.id, user?.id],
    queryFn: () => api<{ id: string; name: string; activeSectorExpiresAt?: string | null }[]>(`/inventory/${item.id}/access/agents`),
    enabled: canReview && selecting,
  });
  const grant = useApiMutation(
    async () => {
      const ownerContext = captureAccountContext();
      if (accessMode === 'HALF') await requireHalfSharing(() => api<unknown>('/inventory/access/capabilities', { ownerContext, cache: 'no-store' }));
      return api(`/inventory/${item.id}/access/grant`, {
        method: 'POST',
        ownerContext,
        body: { agentIds: selected, durationHours, editAllowed, accessMode, expectedRevision: item.revision },
      });
    },
    {
      success: 'Property access updated',
      onSuccess: async () => {
        setSelected([]);
        setSelecting(false);
        setReviewing(false);
        await refresh();
      },
    },
  );
  const toggleAgent = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((agentId) => agentId !== id) : current.length < INVENTORY_ACCESS_RECIPIENT_LIMIT ? [...current, id] : current,
    );
  if (!canReview && !locked) {
    if (!item.detailAccessExpiresAt) return null;
    const until = formatUiDateTime(new Date(item.detailAccessExpiresAt), { hour: '2-digit', minute: '2-digit' });
    return (
      <p className="mb-3 text-sm text-muted">
        <span data-no-i18n>
          {t(
            item.detailAccessMode === 'HALF'
              ? `Half access available until ${until}`
              : item.canEdit
                ? `View and update details until ${until}`
                : `Full details available until ${until}`,
          )}
        </span>
      </p>
    );
  }
  return (
    <section dir={lang ? languageOf(lang).dir : undefined} className="card mb-3 space-y-2 p-4" aria-label="Property detail access">
      <h2 className="font-semibold">Property detail access</h2>
      {canReview && (selecting || !!pendingApproval || !!requests.data?.some((row) => row.status === 'PENDING')) && !halfAvailable && (
        <div className="space-y-2">
          <p role="status" className="text-sm text-muted" data-no-i18n>
            {t(capabilityHint)}
          </p>
          {capabilities.error && (
            <Button size="sm" variant="secondary" disabled={capabilities.isFetching} onClick={() => void capabilities.refetch()}>
              Retry
            </Button>
          )}
        </div>
      )}
      {canReview && requests.data?.some((row) => row.status === 'PENDING') && (
        <Field label="Approval access">
          <Select className="min-h-11" value={accessMode} onChange={(e) => setAccessMode(e.target.value as InventoryAccessMode)}>
            <option value="HALF" disabled={!halfAvailable}>
              Half access
            </option>
            <option value="FULL">Full access</option>
          </Select>
        </Field>
      )}
      {canReview && (
        <div className="space-y-2">
          <Button className="min-h-11" size="sm" variant={selecting ? 'secondary' : 'primary'} onClick={() => setSelecting(!selecting)}>
            {!selecting && <Users className="size-4" />}
            {selecting ? 'Close agent selection' : 'Give agents temporary access'}
          </Button>
          {selecting && !reviewing && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Property access">
                  <Select className="min-h-11" value={accessMode} onChange={(event) => setAccessMode(event.target.value as InventoryAccessMode)}>
                    <option value="HALF" disabled={!halfAvailable}>
                      Half access
                    </option>
                    <option value="FULL">Full access</option>
                  </Select>
                </Field>
                <Field label="Access duration (hours)" hint="Use 1–168 whole hours." error={!validDuration ? 'Enter a whole number from 1 to 168.' : undefined}>
                  <Input type="number" min={1} max={168} step={1} value={hours} onChange={(event) => setHours(event.target.value)} className="min-h-11 w-28" />
                </Field>
                {canGrantEdit && (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" checked={editAllowed} onChange={(event) => setEditAllowed(event.target.checked)} />
                    Allow property detail updates
                  </label>
                )}
              </div>
              <p className="text-xs text-muted">
                Access expires automatically. Agents also need Inventory view/edit module permissions. Permanent assignments and export permissions stay
                separate.
              </p>
              {agents.error && <ApiErrorState error={agents.error} onRetry={() => agents.refetch()} />}
              {agents.isLoading && <p className="text-sm text-muted">Loading agents…</p>}
              {agents.data?.length === 0 && <p className="text-sm text-muted">No eligible agents.</p>}
              <p role="status" className="text-sm text-muted">
                <span data-no-i18n>
                  {t(
                    `${selected.length} / ${INVENTORY_ACCESS_RECIPIENT_LIMIT} agents selected. Share with up to ${INVENTORY_ACCESS_RECIPIENT_LIMIT} agents at a time.`,
                  )}
                </span>
              </p>
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {agents.data?.map((agent) => (
                  <label key={agent.id} className="flex min-h-11 items-center gap-2 py-1 text-sm">
                    <input
                      type="checkbox"
                      checked={selected.includes(agent.id)}
                      disabled={!selected.includes(agent.id) && selected.length >= INVENTORY_ACCESS_RECIPIENT_LIMIT}
                      onChange={() => toggleAgent(agent.id)}
                    />
                    <span data-no-i18n>{agent.name}</span>
                    {agent.activeSectorExpiresAt && (
                      <span data-no-i18n>
                        {' · ' + t('Sector Full until ' + formatUiDateTime(new Date(agent.activeSectorExpiresAt), { hour: '2-digit', minute: '2-digit' }))}
                      </span>
                    )}
                  </label>
                ))}
              </div>
              <p className="text-sm text-muted">
                Half access hides owner phone/WhatsApp, house/unit number, revealing notes, sources, navigation and unreviewed media. Active sector Full access
                takes priority until revoked or expired.
              </p>
              <Button className="min-h-11" size="sm" disabled={!selected.length || !validDuration || agents.isFetching} onClick={() => setReviewing(true)}>
                Review property access
              </Button>
            </div>
          )}
          {selecting && reviewing && (
            <div className="space-y-3" aria-label="Review property access">
              <p className="font-semibold">
                <span data-no-i18n>
                  {t(accessMode === 'HALF' ? 'Half access' : 'Full access')} · {t(`${durationHours} hours`)}
                </span>
              </p>
              <p className="text-sm" data-no-i18n>
                {agents.data
                  ?.filter((agent) => selected.includes(agent.id))
                  .map((agent) => agent.name)
                  .join(', ')}
              </p>
              <p className="text-sm">{editAllowed ? 'Detail updates allowed' : 'View only'}</p>
              <p className="text-sm text-muted">
                Active sector Full access takes priority until revoked or expired. Other valid grants and assignments stay separate.
              </p>
              {grant.error && (
                <ApiErrorState
                  error={grant.error}
                  onRetry={() => {
                    grant.reset();
                    setReviewing(false);
                  }}
                />
              )}
              <div className="flex flex-wrap gap-2">
                <Button className="min-h-11" variant="secondary" disabled={grant.isPending} onClick={() => setReviewing(false)}>
                  Back to selection
                </Button>
                <Button
                  className="min-h-11"
                  disabled={!validDuration || !selected.length || (accessMode === 'HALF' && !halfAvailable)}
                  loading={grant.isPending}
                  onClick={() => grant.mutate(undefined)}
                >
                  Confirm property access
                </Button>
              </div>
            </div>
          )}
          {!!item.sector && <SectorDelegation sector={item.sector} />}
        </div>
      )}
      {pendingApproval && (
        <div className="space-y-3 rounded-xl border border-line p-3" aria-label="Review access request approval">
          <h3 className="font-semibold" data-no-i18n>
            {t('Approve access for {n}').replace('{n}', () => pendingApproval.agent.name)}
          </h3>
          <Field label="Approval duration (hours)" hint="Use 1–168 whole hours." error={!validDuration ? 'Enter a whole number from 1 to 168.' : undefined}>
            <Input className="min-h-11" type="number" min={1} max={168} step={1} value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
          <p>
            {accessMode === 'HALF'
              ? 'Half access · only Admin-approved media; owner contact and property numbers hidden'
              : 'Full access · owner contact and property numbers visible'}
          </p>
          {canGrantEdit && (
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={editAllowed} onChange={(e) => setEditAllowed(e.target.checked)} />
              Allow property detail updates
            </label>
          )}
          <p className="text-sm text-muted">Active sector Full access takes priority until revoked or expired.</p>
          {review.error && <ApiErrorState error={review.error} onRetry={() => review.reset()} />}
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" variant="secondary" disabled={review.isPending} onClick={() => setPendingApproval(null)}>
              Cancel approval
            </Button>
            <Button
              className="min-h-11"
              disabled={!validDuration || (accessMode === 'HALF' && !halfAvailable)}
              loading={review.isPending}
              onClick={() => review.mutate({ row: pendingApproval, action: 'approve' })}
            >
              Confirm access approval
            </Button>
          </div>
        </div>
      )}
      {locked ? (
        <>
          <p className="text-sm text-muted">Request access to view the house number, contact details, photos and exact navigation.</p>
          <Button className="min-h-11" disabled={item.detailAccess === 'PENDING'} loading={request.isPending} onClick={() => request.mutate(undefined)}>
            {item.detailAccess === 'PENDING' ? 'Access request pending' : 'Request full property details'}
          </Button>
        </>
      ) : requests.error ? (
        <ApiErrorState error={requests.error} onRetry={() => requests.refetch()} />
      ) : requests.data?.length === 0 ? (
        <p className="text-sm text-muted">No Agent access requests for this property.</p>
      ) : (
        requests.data?.map((row) => (
          <div key={row.agentId} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
            <p className="flex-1 text-sm">
              <span data-no-i18n>
                {row.agent.name} · {t(row.status.toLowerCase())}
                {row.status === 'APPROVED' ? ' · ' + t(row.accessMode === 'HALF' ? 'Half access' : 'Full access') : ''}
                {row.status === 'APPROVED' ? ' · ' + t(row.editAllowed ? 'detail updates allowed' : 'view only') : ''}
                {row.status === 'APPROVED' && row.expiresAt
                  ? ' · ' + t('until ' + formatUiDateTime(new Date(row.expiresAt), { hour: '2-digit', minute: '2-digit' }))
                  : ''}
              </span>
            </p>
            {row.status === 'PENDING' && (
              <>
                <Button
                  className="min-h-11"
                  size="sm"
                  disabled={!validDuration}
                  loading={review.isPending}
                  onClick={() => {
                    setPendingApproval(row);
                    setSelecting(false);
                  }}
                >
                  Approve details
                </Button>
                <Button className="min-h-11" size="sm" variant="secondary" disabled={review.isPending} onClick={() => review.mutate({ row, action: 'reject' })}>
                  Decline
                </Button>
              </>
            )}
            {row.status === 'APPROVED' && (
              <Button className="min-h-11" size="sm" variant="secondary" disabled={review.isPending} onClick={() => review.mutate({ row, action: 'revoke' })}>
                Revoke access
              </Button>
            )}
          </div>
        ))
      )}
    </section>
  );
}
