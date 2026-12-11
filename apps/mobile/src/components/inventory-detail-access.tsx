import { INVENTORY_ACCESS_RECIPIENT_LIMIT, formatUiDateTime } from '@brokeriq/shared';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, type LedgerItem, type InventoryAccessMode } from '@brokeriq/shared';
import { api, captureAccountContext } from '@/lib/api';
import { requireHalfSharing, HALF_SHARING_CHECKING, HALF_SHARING_UNSUPPORTED } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/hooks';
import { Button, Chip, ErrorView, Input, Row, Sheet, Txt } from '@/ui';
import { SectorDelegation } from './sector-delegation';
import { NativeCard } from '@/launch/screen';
import { KeyRound } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { PropertyQuickAction } from './property-quick-action';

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
  const { c } = useTheme();
  const { user } = useAuth();
  const t = useT();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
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
    queryFn: () => requireHalfSharing(() => api('/inventory/access/capabilities')),
    enabled: canReview && (selecting || !!pendingApproval || !!requests.data?.some((row) => row.status === 'PENDING')),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const halfAvailable = capabilities.data === true && !capabilities.error;
  const review = useApiMutation(
    async ({ row, action }: { row: AccessRequest; action: 'approve' | 'reject' | 'revoke' }) => {
      const ownerContext = captureAccountContext();
      if (action === 'approve' && accessMode === 'HALF') await requireHalfSharing(() => api('/inventory/access/capabilities', { ownerContext }));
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
      if (accessMode === 'HALF') await requireHalfSharing(() => api('/inventory/access/capabilities', { ownerContext }));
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
      <Txt v="caption" color="muted" translate={false}>
        {t(
          item.detailAccessMode === 'HALF'
            ? `Half access available until ${until}`
            : item.canEdit
              ? `View and update details until ${until}`
              : `Full details available until ${until}`,
        )}
      </Txt>
    );
  }
  const content = (
    <NativeCard style={{ gap: 10 }}>
      {locked && <Txt v="h3">Property detail access</Txt>}
      {canReview && requests.data?.some((row) => row.status === 'PENDING') && (
        <Row wrap>
          <Chip
            style={{ minHeight: 48 }}
            label="Approve Half access"
            active={accessMode === 'HALF'}
            onPress={halfAvailable ? () => setAccessMode('HALF') : undefined}
          />
          <Chip style={{ minHeight: 48 }} label="Approve Full access" active={accessMode === 'FULL'} onPress={() => setAccessMode('FULL')} />
        </Row>
      )}
      {canReview && (
        <View style={{ gap: 8 }}>
          <Button
            title={selecting ? 'Close agent selection' : 'Give agents temporary access'}
            size="sm"
            variant={selecting ? 'secondary' : 'primary'}
            onPress={() => setSelecting(!selecting)}
          />
          {(selecting || !!pendingApproval) && !halfAvailable && (
            <Txt v="caption">
              {capabilities.isFetching ? HALF_SHARING_CHECKING : capabilities.error instanceof Error ? capabilities.error.message : HALF_SHARING_UNSUPPORTED}
            </Txt>
          )}
          {selecting && !reviewing && (
            <>
              <Row wrap>
                <Chip
                  style={{ minHeight: 48 }}
                  label="Half access"
                  active={accessMode === 'HALF'}
                  onPress={halfAvailable ? () => setAccessMode('HALF') : undefined}
                />
                <Chip style={{ minHeight: 48 }} label="Full access" active={accessMode === 'FULL'} onPress={() => setAccessMode('FULL')} />
              </Row>
              <Row wrap>
                {[5, 10, 12].map((value) => (
                  <Chip
                    style={{ minHeight: 48 }}
                    key={value}
                    label={`${value} hours`}
                    active={durationHours === value}
                    onPress={() => setHours(String(value))}
                  />
                ))}
              </Row>
              <Input label="Access duration (hours, 1–168)" keyboardType="number-pad" value={hours} onChangeText={setHours} />
              {!validDuration && (
                <Txt color="danger" accessibilityRole="alert">
                  Enter a whole number from 1 to 168.
                </Txt>
              )}
              {canGrantEdit && (
                <Chip style={{ minHeight: 48 }} label="Allow property detail updates" active={editAllowed} onPress={() => setEditAllowed(!editAllowed)} />
              )}
              <Txt v="caption" color="muted">
                Access expires automatically. Agents also need Inventory view/edit module permissions. Permanent assignments and export permissions stay
                separate.
              </Txt>
              {agents.error && <ErrorView error={agents.error} onRetry={() => agents.refetch()} />}
              {agents.isLoading && <Txt color="muted">Loading agents…</Txt>}
              {agents.data?.length === 0 && <Txt color="muted">No eligible agents.</Txt>}
              <Txt v="caption" color="muted" translate={false}>
                {t(
                  `${selected.length} / ${INVENTORY_ACCESS_RECIPIENT_LIMIT} agents selected. Share with up to ${INVENTORY_ACCESS_RECIPIENT_LIMIT} agents at a time.`,
                )}
              </Txt>
              <Row wrap>
                {agents.data?.map((agent) => (
                  <Chip
                    key={agent.id}
                    translate={false}
                    label={
                      agent.name +
                      (agent.activeSectorExpiresAt
                        ? ' · ' + t('Sector Full until ' + formatUiDateTime(new Date(agent.activeSectorExpiresAt), { hour: '2-digit', minute: '2-digit' }))
                        : '')
                    }
                    active={selected.includes(agent.id)}
                    onPress={!selected.includes(agent.id) && selected.length >= INVENTORY_ACCESS_RECIPIENT_LIMIT ? undefined : () => toggleAgent(agent.id)}
                    style={{ minHeight: 48, ...(!selected.includes(agent.id) && selected.length >= INVENTORY_ACCESS_RECIPIENT_LIMIT ? { opacity: 0.45 } : {}) }}
                  />
                ))}
              </Row>
              <Txt v="caption" color="muted">
                Half access hides owner phone/WhatsApp, house/unit number, revealing notes, sources, navigation and unreviewed media. Active sector Full access
                takes priority until revoked or expired.
              </Txt>
              <Button
                title="Review property access"
                size="sm"
                disabled={!selected.length || !validDuration || agents.isFetching}
                onPress={() => setReviewing(true)}
              />
            </>
          )}
          {selecting && reviewing && (
            <View style={{ gap: 12 }}>
              <Txt v="bodyStrong" translate={false}>
                {t(accessMode === 'HALF' ? 'Half access' : 'Full access')} · {t(`${durationHours} hours`)}
              </Txt>
              <Txt translate={false}>
                {agents.data
                  ?.filter((agent) => selected.includes(agent.id))
                  .map((agent) => agent.name)
                  .join(', ')}
              </Txt>
              <Txt>{editAllowed ? 'Detail updates allowed' : 'View only'}</Txt>
              <Txt v="caption" color="muted">
                Active sector Full access takes priority until revoked or expired. Other valid grants and assignments stay separate.
              </Txt>
              {grant.error && (
                <ErrorView
                  error={grant.error}
                  onRetry={() => {
                    grant.reset();
                    setReviewing(false);
                  }}
                />
              )}
              <Button title="Back to selection" variant="secondary" disabled={grant.isPending} onPress={() => setReviewing(false)} />
              <Button
                title="Confirm property access"
                disabled={!validDuration || !selected.length}
                loading={grant.isPending}
                onPress={() => grant.mutate(undefined)}
              />
            </View>
          )}
        </View>
      )}
      {pendingApproval && (
        <View style={{ gap: 12 }}>
          <Txt v="h3" translate={false}>
            {t('Approve access for {n}').replace('{n}', () => pendingApproval.agent.name)}
          </Txt>
          <Input label="Approval duration (hours, 1–168)" keyboardType="number-pad" value={hours} onChangeText={setHours} />
          {!validDuration && (
            <Txt color="danger" accessibilityRole="alert">
              Enter a whole number from 1 to 168.
            </Txt>
          )}
          <Txt>
            {accessMode === 'HALF'
              ? 'Half access · only Admin-approved media; owner contact and property numbers hidden'
              : 'Full access · owner contact and property numbers visible'}
          </Txt>
          {canGrantEdit && (
            <Chip style={{ minHeight: 48 }} label="Allow approval detail updates" active={editAllowed} onPress={() => setEditAllowed(!editAllowed)} />
          )}
          <Txt v="caption" color="muted">
            Active sector Full access takes priority until revoked or expired.
          </Txt>
          {review.error && <ErrorView error={review.error} onRetry={() => review.reset()} />}
          <Button title="Cancel approval" variant="secondary" disabled={review.isPending} onPress={() => setPendingApproval(null)} />
          <Button
            title="Confirm access approval"
            disabled={!validDuration}
            loading={review.isPending}
            onPress={() => review.mutate({ row: pendingApproval, action: 'approve' })}
          />
        </View>
      )}
      {locked ? (
        <>
          <Txt color="muted">Request access to view the house number, contacts, photos and exact navigation.</Txt>
          <Button
            title={item.detailAccess === 'PENDING' ? 'Access request pending' : 'Request full property details'}
            disabled={item.detailAccess === 'PENDING'}
            loading={request.isPending}
            onPress={() => request.mutate(undefined)}
          />
        </>
      ) : requests.error ? (
        <ErrorView error={requests.error} onRetry={() => requests.refetch()} />
      ) : requests.data?.length === 0 ? (
        <Txt color="muted">No Agent access requests for this property.</Txt>
      ) : (
        requests.data?.map((row) => (
          <View key={row.agentId} style={{ gap: 8 }}>
            <Txt translate={false}>
              {row.agent.name} · {t(row.status.toLowerCase())}
              {row.status === 'APPROVED' ? ' · ' + t(row.accessMode === 'HALF' ? 'Half access' : 'Full access') : ''}
              {row.status === 'APPROVED' ? ' · ' + t(row.editAllowed ? 'detail updates allowed' : 'view only') : ''}
              {row.status === 'APPROVED' && row.expiresAt
                ? ' · ' + t('until ' + formatUiDateTime(new Date(row.expiresAt), { hour: '2-digit', minute: '2-digit' }))
                : ''}
            </Txt>
            <Row wrap>
              {row.status === 'PENDING' && (
                <>
                  <Button
                    title="Approve details"
                    size="sm"
                    disabled={!validDuration}
                    loading={review.isPending}
                    onPress={() => {
                      setPendingApproval(row);
                      setSelecting(false);
                    }}
                  />
                  <Button title="Decline" variant="secondary" size="sm" disabled={review.isPending} onPress={() => review.mutate({ row, action: 'reject' })} />
                </>
              )}
              {row.status === 'APPROVED' && (
                <Button
                  title="Revoke access"
                  variant="secondary"
                  size="sm"
                  disabled={review.isPending}
                  onPress={() => review.mutate({ row, action: 'revoke' })}
                />
              )}
            </Row>
          </View>
        ))
      )}
    </NativeCard>
  );
  return locked ? (
    compact ? (
      <View style={{ width: '100%' }}>{content}</View>
    ) : (
      content
    )
  ) : (
    <>
      {compact ? (
        <PropertyQuickAction
          label="Property access"
          accessibilityLabel={
            requests.data ? `Property access · ${requests.data.filter((row) => row.status === 'PENDING').length} pending` : 'Property detail access'
          }
          icon={<KeyRound size={18} color={c.brand} />}
          badge={requests.data?.filter((row) => row.status === 'PENDING').length}
          onPress={() => setOpen(true)}
        />
      ) : (
        <Button
          title={requests.data ? `Property access · ${requests.data.filter((row) => row.status === 'PENDING').length} pending` : 'Property detail access'}
          variant="secondary"
          size="sm"
          onPress={() => setOpen(true)}
        />
      )}
      {canReview && !!item.sector && <SectorDelegation sector={item.sector} compact={compact} />}
      <Sheet open={open} onClose={() => setOpen(false)} title="Property detail access">
        {content}
      </Sheet>
    </>
  );
}
