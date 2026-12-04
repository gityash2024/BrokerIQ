import React from 'react';
import { InventoryDetailAccess } from '@/components/inventory-detail-access';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { LedgerItem } from '@brokeriq/shared';

const { act, create } = require('react-test-renderer');
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }) }));
jest.mock('@/lib/api', () => ({ api: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: () => Promise<unknown>) => ({ mutate: fn, reset: jest.fn(), isPending: false }) }));
jest.mock('@/launch/screen', () => ({ NativeCard: ({ children }: any) => children }));
jest.mock('@/ui', () => ({
  Button: 'TestButton', Chip: 'TestChip', ErrorView: 'TestError', Input: 'TestInput',
  Row: ({ children }: any) => children, Sheet: ({ open, children }: any) => open ? children : null, Txt: require('react-native').Text,
}));

describe('temporary native property access controls', () => {
  let tree: any;
  const item = { id: 'property', sector: 'Sector 46' } as LedgerItem;
  beforeEach(() => {
    jest.clearAllMocks();
    (api as jest.Mock).mockResolvedValue({});
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN' } });
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) => ({ data: queryKey[0] === 'inventory-access-sector-preview'
      ? { sector: 'Sector 46', inventoryCount: 7, selectionVersion: 'a'.repeat(64), agents: [{ id: 'agent', name: 'Selected Agent' }] }
      : queryKey[0] === 'inventory-access-agents' ? [{ id: 'agent', name: 'Selected Agent' }] : [], refetch: jest.fn() }));
  });
  afterEach(() => act(() => tree?.unmount()));
  function open() {
    act(() => { tree = create(<InventoryDetailAccess item={item} />); });
    act(() => tree.root.findByProps({ title: 'Property access · 0 pending' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Give agents temporary access' }).props.onPress());
  }
  it('does not grant access until confirmation and sends the selected sector, hours and edit choice', async () => {
    open();
    act(() => tree.root.findByProps({ label: 'Whole Sector 46' }).props.onPress());
    act(() => tree.root.findByProps({ label: '5 hours' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Allow property detail updates' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    expect(api).not.toHaveBeenCalled();
    await act(async () => tree.root.findByProps({ title: 'Grant 5-hour access' }).props.onPress());
    expect(api).toHaveBeenCalledWith('/inventory/access/sector-grant', { method: 'POST', body: {
      sector: 'Sector 46', selectionVersion: 'a'.repeat(64), agentIds: ['agent'], durationHours: 5, editAllowed: true,
    } });
    expect((api as jest.Mock).mock.calls[0][1].body).not.toHaveProperty('assignedToId');
  });
  it('keeps the existing property grant read-only and twelve hours unless the Admin changes it', async () => {
    open();
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    await act(async () => tree.root.findByProps({ title: 'Grant 12-hour access' }).props.onPress());
    expect(api).toHaveBeenCalledWith('/inventory/property/access/grant', { method: 'POST', body: { agentIds: ['agent'], durationHours: 12, editAllowed: false } });
  });
  it('keeps sector-wide delegation hidden for Sub-Broker Admin reviewers', () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'delegate', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:approve_details'] } });
    open();
    expect(tree.root.findAllByProps({ label: 'Whole Sector 46' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Allow property detail updates' })).toHaveLength(0);
  });
  it('does not silently turn a pasted decimal duration into a longer whole-hour grant', () => {
    open();
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Access duration (hours, 1–168)' }).props.onChangeText('1.5'));
    expect(tree.root.findByProps({ title: 'Grant selected-hour access' }).props.disabled).toBe(true);
    expect(api).not.toHaveBeenCalled();
  });
});
