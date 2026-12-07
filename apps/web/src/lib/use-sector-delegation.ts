'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  hasDelegatedAccess,
  INVENTORY_ACCESS_RECIPIENT_LIMIT,
  type InventorySectorAccessGrant,
  type InventorySectorAccessPreview,
  type InventorySectorAccessScope,
} from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';

type Review = { input: InventorySectorAccessGrant; preview: InventorySectorAccessPreview; names: string[] };
export type SectorDelegation = {
  id: string;
  sector: string;
  scope: InventorySectorAccessScope;
  agentId: string;
  agent: { name: string };
  expiresAt: string;
  revokedAt: string | null;
  editAllowed: boolean;
  revision: number;
  _count: { items: number };
};

export function useSectorDelegation(sector: string, scope: InventorySectorAccessScope) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('12');
  const [unit, setUnit] = useState<'hours' | 'days'>('hours');
  const [selected, setSelected] = useState<string[]>([]);
  const [editAllowed, setEditAllowed] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [reviewing, setReviewing] = useState(false);
  useEffect(() => {
    setOpen(false);
    setSelected([]);
    setReview(null);
    setEditAllowed(false);
  }, [user?.id, user?.organization?.id, user?.role, sector, scope]);
  const durationHours = Number(amount) * (unit === 'days' ? 24 : 1);
  const valid = Number.isInteger(Number(amount)) && Number(amount) >= 1 && durationHours <= 168;
  const allowed = user?.role === 'BROKER_ADMIN' && hasDelegatedAccess(user, 'inventory', 'view', 'approve_details');
  const canEdit = hasDelegatedAccess(user, 'inventory', 'view', 'edit');
  const preview = useQuery({
    queryKey: ['sector-access-preview', user?.id, user?.organization?.id, sector, scope, durationHours],
    queryFn: () =>
      api<InventorySectorAccessPreview>(`/inventory/access/sector-preview?sector=${encodeURIComponent(sector)}&scope=${scope}&durationHours=${durationHours}`),
    enabled: allowed && open && valid && !review,
    staleTime: 0,
  });
  const delegations = useQuery({
    queryKey: ['sector-delegations', user?.id, user?.organization?.id, sector],
    queryFn: () => api<SectorDelegation[]>(`/inventory/access/sector-delegations?sector=${encodeURIComponent(sector)}`),
    enabled: allowed && open,
  });
  const refresh = () =>
    Promise.all(
      ['sector-delegations', 'ledger-item', 'ledger', 'inventory-folder-items', 'inventory-folders', 'visit-inventory-picker'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const grant = useApiMutation((input: InventorySectorAccessGrant) => api('/inventory/access/sector-grant', { method: 'POST', body: input }), {
    success: 'Sector access granted',
    onSuccess: async () => {
      setReview(null);
      setSelected([]);
      await refresh();
    },
  });
  const change = useApiMutation(
    ({ row, action }: { row: SectorDelegation; action: 'extend' | 'revoke' }) =>
      api(`/inventory/access/sector-delegations/${row.id}/review`, { method: 'POST', body: { action, expectedRevision: row.revision, durationHours } }),
    {
      success: 'Sector access updated',
      onSuccess: refresh,
    },
  );
  async function prepareReview() {
    if (!valid || !selected.length) return;
    setReviewing(true);
    try {
      const fresh = await preview.refetch();
      if (!fresh.data || fresh.error || !fresh.data.inventoryCount) return;
      const eligible = new Set(fresh.data.agents.map((agent) => agent.id));
      if (selected.some((id) => !eligible.has(id))) {
        setSelected(selected.filter((id) => eligible.has(id)));
        return;
      }
      grant.reset();
      setReview({
        input: {
          sector: fresh.data.sector,
          scope,
          requestId: fresh.data.requestId,
          previewToken: fresh.data.previewToken,
          selectionVersion: fresh.data.selectionVersion,
          agentIds: [...selected],
          durationHours,
          editAllowed: canEdit && editAllowed,
        },
        preview: fresh.data,
        names: fresh.data.agents.filter((agent) => selected.includes(agent.id)).map((agent) => agent.name),
      });
    } finally {
      setReviewing(false);
    }
  }
  const toggle = (id: string) =>
    setSelected((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : ids.length < INVENTORY_ACCESS_RECIPIENT_LIMIT ? [...ids, id] : ids));
  const close = () => {
    if (grant.isPending || change.isPending) return;
    setOpen(false);
    setReview(null);
  };
  return {
    selectionLimit: INVENTORY_ACCESS_RECIPIENT_LIMIT,
    allowed,
    canEdit,
    open,
    setOpen,
    close,
    amount,
    setAmount,
    unit,
    setUnit,
    durationHours,
    valid,
    selected,
    toggle,
    editAllowed,
    setEditAllowed,
    review,
    setReview,
    reviewing,
    prepareReview,
    preview,
    delegations,
    grant,
    change,
  };
}
