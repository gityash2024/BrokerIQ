import React from 'react';
import { InventoryDetailAccess } from '@/components/inventory-detail-access';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/lang';
import type { LedgerItem } from '@brokeriq/shared';

const { act, create } = require('react-test-renderer');
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }) }));
jest.mock('@/lib/api', () => ({ api: jest.fn(), captureAccountContext: () => undefined }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: () => Promise<unknown>) => ({ mutate: fn, reset: jest.fn(), isPending: false }) }));
jest.mock('lucide-react-native', () => ({ KeyRound: () => null }));
jest.mock('@/components/sector-delegation', () => ({ SectorDelegation: () => null }));
jest.mock('@/launch/screen', () => ({ NativeCard: ({ children }: any) => children }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Chip: 'TestChip',
  ErrorView: 'TestError',
  Input: 'TestInput',
  Row: ({ children }: any) => children,
  Sheet: ({ open, children }: any) => (open ? children : null),
  Txt: require('react-native').Text,
}));

describe('temporary native property access controls', () => {
  let tree: any;
  const item = { id: 'property', sector: 'Sector 46' } as LedgerItem;
  beforeEach(() => {
    jest.clearAllMocks();
    (api as jest.Mock).mockImplementation((path: string) =>
      Promise.resolve(path.endsWith('/capabilities') ? { version: 1, accessModes: ['FULL', 'HALF'], sectorMode: 'FULL', halfMediaReview: true } : {}),
    );
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN' } });
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) => ({
      data:
        queryKey[0] === 'inventory-access-capabilities'
          ? true
          : queryKey[0] === 'inventory-access-sector-preview'
            ? { sector: 'Sector 46', inventoryCount: 7, selectionVersion: 'a'.repeat(64), agents: [{ id: 'agent', name: 'Selected Agent' }] }
            : queryKey[0] === 'inventory-access-agents'
              ? [{ id: 'agent', name: 'Selected Agent' }]
              : [],
      refetch: jest.fn(),
    }));
  });
  afterEach(() =>
    act(() => {
      tree?.unmount();
      useLang.setState({ lang: null });
    }),
  );
  function open() {
    act(() => {
      tree = create(<InventoryDetailAccess item={item} />);
    });
    act(() => tree.root.findByProps({ title: 'Property access · 0 pending' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Give agents temporary access' }).props.onPress());
  }
  it('keeps the compact action connected to the same permission review and pending count', () => {
    act(() => {
      tree = create(<InventoryDetailAccess item={item} compact />);
    });
    const trigger = tree.root.findByProps({ label: 'Property access', accessibilityLabel: 'Property access · 0 pending' });
    act(() => trigger.props.onPress());
    expect(tree.root.findByProps({ title: 'Give agents temporary access' })).toBeDefined();
    expect(api).not.toHaveBeenCalled();
  });
  it('reviews Half property access before explicit confirmation and keeps assignment separate', async () => {
    open();
    act(() => tree.root.findByProps({ label: 'Half access' }).props.onPress());
    act(() => tree.root.findByProps({ label: '5 hours' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Allow property detail updates' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Review property access' }).props.onPress());
    expect(api).not.toHaveBeenCalled();
    await act(async () => tree.root.findByProps({ title: 'Confirm property access' }).props.onPress());
    expect(api).toHaveBeenCalledWith('/inventory/property/access/grant', {
      method: 'POST',
      body: { agentIds: ['agent'], durationHours: 5, editAllowed: true, accessMode: 'HALF' },
    });
    expect((api as jest.Mock).mock.calls.find((call) => call[1]?.method === 'POST')[1].body).not.toHaveProperty('assignedToId');
  });
  it.each([404, 503])('blocks Half POST when fresh server verification fails with %s', async (status) => {
    open();
    act(() => tree.root.findByProps({ label: 'Half access' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Review property access' }).props.onPress());
    (api as jest.Mock).mockRejectedValueOnce({ status });
    await expect(act(async () => tree.root.findByProps({ title: 'Confirm property access' }).props.onPress())).rejects.toThrow();
    expect((api as jest.Mock).mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);
  });
  it('keeps Full property sharing read-only and twelve hours unless the Admin changes it', async () => {
    open();
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Review property access' }).props.onPress());
    await act(async () => tree.root.findByProps({ title: 'Confirm property access' }).props.onPress());
    expect(api).toHaveBeenCalledWith('/inventory/property/access/grant', {
      method: 'POST',
      body: { agentIds: ['agent'], durationHours: 12, editAllowed: false, accessMode: 'FULL' },
    });
  });
  it('keeps sector-wide delegation hidden for Sub-Broker Admin reviewers', () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'delegate', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:approve_details'] },
    });
    open();
    expect(tree.root.findAllByProps({ label: 'Whole Sector 46' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Allow property detail updates' })).toHaveLength(0);
  });
  it('does not silently turn a pasted decimal duration into a longer whole-hour grant', () => {
    open();
    act(() => tree.root.findByProps({ label: 'Selected Agent' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Access duration (hours, 1–168)' }).props.onChangeText('1.5'));
    expect(tree.root.findByProps({ title: 'Review property access' }).props.disabled).toBe(true);
    expect(api).not.toHaveBeenCalled();
  });
  it('shows the recipient cap and leaves additional agents unselectable without dropping selections', () => {
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) => ({
      data: queryKey[0] === 'inventory-access-agents' ? Array.from({ length: 31 }, (_, i) => ({ id: 'agent-' + i, name: 'Agent ' + i })) : [],
      refetch: jest.fn(),
    }));
    open();
    for (let i = 0; i < 30; i++) act(() => tree.root.findByProps({ label: 'Agent ' + i }).props.onPress());
    expect(tree.root.findByProps({ label: 'Agent 30' }).props.onPress).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).toContain('30');
    act(() => tree.root.findByProps({ label: 'Agent 0' }).props.onPress());
    expect(tree.root.findByProps({ label: 'Agent 30' }).props.onPress).toEqual(expect.any(Function));
  });
  it('requires an approval review and explicit confirmation for a pending Half request', async () => {
    const row = { agentId: 'agent', agent: { name: 'Requesting Agent' }, status: 'PENDING', updatedAt: '2026-12-07T10:00:00.000Z' };
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) => ({
      data: queryKey[0] === 'inventory-access-capabilities' ? true : queryKey[0] === 'inventory-access' ? [row] : [],
      refetch: jest.fn(),
    }));
    act(() => {
      tree = create(<InventoryDetailAccess item={item} />);
    });
    act(() => tree.root.findByProps({ title: 'Property access · 1 pending' }).props.onPress());
    act(() => tree.root.findByProps({ label: 'Approve Half access' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Approve details' }).props.onPress());
    expect(api).not.toHaveBeenCalled();
    act(() => tree.root.findByProps({ label: 'Approval duration (hours, 1–168)' }).props.onChangeText('24'));
    await act(async () => tree.root.findByProps({ title: 'Confirm access approval' }).props.onPress());
    expect(api).toHaveBeenCalledWith('/inventory/property/access/agent/review', {
      method: 'POST',
      body: { action: 'approve', expectedUpdatedAt: row.updatedAt, durationHours: 24, editAllowed: false, accessMode: 'HALF' },
    });
  });

  it('localizes approval copy while preserving a real name that matches UI copy and contains replacement characters', () => {
    const name = 'Full access $&';
    const row = { agentId: 'agent', agent: { name }, status: 'PENDING', updatedAt: '2026-12-07T10:00:00.000Z' };
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) => ({
      data: queryKey[0] === 'inventory-access-capabilities' ? true : queryKey[0] === 'inventory-access' ? [row] : [],
      refetch: jest.fn(),
    }));
    act(() => {
      useLang.setState({ lang: 'hi' });
      tree = create(<InventoryDetailAccess item={item} />);
    });
    act(() => tree.root.findByProps({ title: 'Property access · 1 pending' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Approve details' }).props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain('Full access $& के लिए पहुँच स्वीकृत करें');
  });
});
