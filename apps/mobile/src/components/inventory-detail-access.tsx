import { formatUiDateTime } from '@brokeriq/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, type LedgerItem } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { Button, Chip, ErrorView, Row, Sheet, Txt } from '@/ui';
import { NativeCard } from '@/launch/screen';

type AccessRequest = { agentId: string; status: string; updatedAt: string; expiresAt?: string | null; agent: { name: string } };

export function InventoryDetailAccess({ item }: { item: LedgerItem }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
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
  const review = useApiMutation(
    ({ row, action }: { row: AccessRequest; action: 'approve' | 'reject' | 'revoke' }) =>
      api(`/inventory/${item.id}/access/${row.agentId}/review`, { method: 'POST', body: { action, expectedUpdatedAt: row.updatedAt } }),
    { success: 'Property access updated', onSuccess: refresh },
  );
  const agents = useQuery({
    queryKey: ['inventory-access-agents', item.id, user?.id],
    queryFn: () => api<{ id: string; name: string }[]>(`/inventory/${item.id}/access/agents`),
    enabled: canReview && selecting,
  });
  const grant = useApiMutation(() => api(`/inventory/${item.id}/access/grant`, { method: 'POST', body: { agentIds: selected } }), {
    success: 'Property access updated',
    onSuccess: async () => {
      setSelected([]);
      setSelecting(false);
      await refresh();
    },
  });
  const toggleAgent = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((agentId) => agentId !== id) : current.length < 30 ? [...current, id] : current));
  if (!canReview && !locked) {
    if (!item.detailAccessExpiresAt) return null;
    const until = formatUiDateTime(new Date(item.detailAccessExpiresAt), { hour: '2-digit', minute: '2-digit' });
    return (
      <Txt v="caption" color="muted">
        Full details available until {until}
      </Txt>
    );
  }
  const content = (
    <NativeCard style={{ gap: 10 }}>
      <Txt v="h3">Property detail access</Txt>
      {canReview && (
        <View style={{ gap: 8 }}>
          <Button
            title={selecting ? 'Close agent selection' : 'Give agents 12-hour access'}
            size="sm"
            variant={selecting ? 'secondary' : 'primary'}
            onPress={() => setSelecting(!selecting)}
          />
          {selecting && (
            <>
              {agents.error && <ErrorView error={agents.error} onRetry={() => agents.refetch()} />}
              {agents.isLoading && <Txt color="muted">Loading agents…</Txt>}
              {agents.data?.length === 0 && <Txt color="muted">No eligible agents.</Txt>}
              <Row wrap>
                {agents.data?.map((agent) => (
                  <Chip key={agent.id} label={agent.name} active={selected.includes(agent.id)} onPress={() => toggleAgent(agent.id)} />
                ))}
              </Row>
              <Button title="Grant 12-hour access" size="sm" disabled={!selected.length} loading={grant.isPending} onPress={() => grant.mutate(undefined)} />
            </>
          )}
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
            <Txt>
              {row.agent.name} · {row.status.toLowerCase()}
              {row.status === 'APPROVED' && row.expiresAt ? ' · until ' + formatUiDateTime(new Date(row.expiresAt), { hour: '2-digit', minute: '2-digit' }) : ''}
            </Txt>
            <Row wrap>
              {row.status === 'PENDING' && (
                <>
                  <Button title="Approve details" size="sm" loading={review.isPending} onPress={() => review.mutate({ row, action: 'approve' })} />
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
  return locked ? content : <>
    <Button title={requests.data ? `Property access · ${requests.data.filter((row) => row.status === 'PENDING').length} pending` : 'Property detail access'} variant="secondary" size="sm" onPress={() => setOpen(true)} />
    <Sheet open={open} onClose={() => setOpen(false)} title="Property detail access">{content}</Sheet>
  </>;
}
