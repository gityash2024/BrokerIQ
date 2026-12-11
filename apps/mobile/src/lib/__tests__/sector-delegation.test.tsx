import React from 'react';
import { SectorDelegation } from '@/components/sector-delegation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/lang';
const { act, create } = require('react-test-renderer');
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }) }));
jest.mock('lucide-react-native', () => ({ UsersRound: () => null }));
jest.mock('@/lib/api', () => ({ api: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: (input: unknown) => Promise<unknown>) => ({ mutate: fn, reset: jest.fn(), isPending: false }) }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Chip: 'TestChip',
  ErrorView: 'TestError',
  Input: 'TestInput',
  Row: ({ children }: any) => children,
  Sheet: ({ open, children, footer }: any) => (open ? require('react').createElement(require('react').Fragment, null, children, footer) : null),
  Txt: require('react-native').Text,
}));

describe('Pending sector delegation review', () => {
  let tree: any;
  const snapshot = {
    previewToken: 'server-signed-preview',
    sector: 'Sector 46',
    scope: 'SURVEY_PENDING',
    inventoryCount: 3,
    requestId: '11b29f52-163a-4436-a421-e12237423af8',
    selectionVersion: 'a'.repeat(64),
    serverTime: '2026-12-07T10:00:00Z',
    expiresAt: '2026-12-08T10:00:00Z',
    agents: [{ id: 'agent', name: 'Selected Agent' }],
  };
  let refetch: jest.Mock;
  beforeEach(() => {
    jest.clearAllMocks();
    refetch = jest.fn().mockResolvedValue({ data: snapshot });
    (api as jest.Mock).mockResolvedValue({});
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN' } });
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) =>
      queryKey[0] === 'sector-access-preview' ? { data: snapshot, refetch } : { data: [], refetch: jest.fn() },
    );
  });
  afterEach(() =>
    act(() => {
      tree?.unmount();
      useLang.setState({ lang: null });
    }),
  );
  function open() {
    act(() => {
      tree = create(<SectorDelegation sector="Sector 46" scope="SURVEY_PENDING" />);
    });
    act(() =>
      tree.root
        .findAllByType('TestButton')
        .find((node: any) => node.props.title === 'Delegate sector')
        .props.onPress(),
    );
  }
  it('requires a fresh review and explicit confirmation, with days converted to hours and no access mode', async () => {
    open();
    act(() => tree.root.findByProps({ label: 'Days' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Selected Agent' }).props.onPress());
    await act(async () => tree.root.findByProps({ title: 'Review access' }).props.onPress());
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(api).not.toHaveBeenCalled();
    expect(tree.root.findAllByProps({ label: 'Half access' })).toHaveLength(0);
    await act(async () => tree.root.findByProps({ title: 'Confirm sector access' }).props.onPress());
    const payload = (api as jest.Mock).mock.calls[0][1].body;
    expect(payload).toMatchObject({
      scope: 'SURVEY_PENDING',
      durationHours: 24,
      agentIds: ['agent'],
      requestId: snapshot.requestId,
      selectionVersion: snapshot.selectionVersion,
    });
    expect(payload).not.toHaveProperty('accessMode');
    expect(payload).not.toHaveProperty('assignedToId');
  });
  it('requires selection again when a recipient is no longer eligible', async () => {
    open();
    act(() => tree.root.findByProps({ title: 'Selected Agent' }).props.onPress());
    refetch.mockResolvedValueOnce({ data: { ...snapshot, agents: [] } });
    await act(async () => tree.root.findByProps({ title: 'Review access' }).props.onPress());
    expect(tree.root.findAllByProps({ title: 'Confirm sector access' })).toHaveLength(0);
    expect(api).not.toHaveBeenCalled();
  });
  it('rejects fractional or out-of-range days without sending a grant', () => {
    open();
    act(() => tree.root.findByProps({ label: 'Days' }).props.onPress());
    act(() => tree.root.findByProps({ title: 'Selected Agent' }).props.onPress());
    for (const value of ['1.5', '8', '0']) {
      act(() => tree.root.findByProps({ label: 'Duration (1–7 days)' }).props.onChangeText(value));
      expect(tree.root.findByProps({ title: 'Review access' }).props.disabled).toBe(true);
    }
    expect(api).not.toHaveBeenCalled();
  });
  it('does not offer sector delegation to a delegated reviewer', () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'delegate', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:approve_details'] },
    });
    act(() => {
      tree = create(<SectorDelegation sector="Sector 46" />);
    });
    expect(tree.root.findAllByProps({ title: 'Delegate sector' })).toHaveLength(0);
  });
  it('shows the selection limit and disables only unchecked agents at the limit', () => {
    const agents = Array.from({ length: 31 }, (_, index) => ({ id: 'agent-' + index, name: 'Eligible agent ' + index }));
    (useQuery as jest.Mock).mockImplementation(({ queryKey }: any) =>
      queryKey[0] === 'sector-access-preview' ? { data: { ...snapshot, agents }, refetch } : { data: [], refetch: jest.fn() },
    );
    open();
    act(() => {
      for (let index = 0; index < 30; index++) tree.root.findByProps({ title: 'Eligible agent ' + index }).props.onPress();
    });
    expect(tree.root.findByProps({ title: 'Eligible agent 30' }).props.disabled).toBe(true);
    expect(tree.root.findByProps({ title: 'Eligible agent 0' }).props.disabled).toBe(false);
    act(() => tree.root.findByProps({ title: 'Eligible agent 0' }).props.onPress());
    expect(tree.root.findByProps({ title: 'Eligible agent 30' }).props.disabled).toBe(false);
  });
  it('clears the open selection when the account workspace changes', () => {
    open();
    act(() => tree.root.findByProps({ title: 'Selected Agent' }).props.onPress());
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'other-firm' } } });
    act(() => tree.update(<SectorDelegation sector="Sector 46" scope="SURVEY_PENDING" />));
    expect(tree.root.findAllByProps({ title: 'Review access' })).toHaveLength(0);
    expect(api).not.toHaveBeenCalled();
  });
  it('translates the delegation accessibility label without translating the actual sector name', () => {
    act(() => {
      useLang.setState({ lang: 'hi' });
      tree = create(<SectorDelegation sector="Full access $&" />);
    });
    expect(tree.root.findByProps({ accessibilityLabel: 'Full access $& की पहुँच दें' }).props.title).toBe('सेक्टर की पहुँच दें');
  });
});
