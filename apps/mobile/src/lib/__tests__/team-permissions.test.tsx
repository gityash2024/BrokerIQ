import React from 'react';
import TeamPermissions from '../../../app/team-member/[id]/permissions';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { patch } from '@/lib/api';
import { DelegatedPermissions } from '@/components/delegated-permissions';

const { act, create } = require('react-test-renderer');
jest.mock('expo-router', () => ({ useLocalSearchParams: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn() }));
jest.mock('@/lib/api', () => ({ api: jest.fn(), patch: jest.fn(), ApiError: class extends Error {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'firm-admin', role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ modules: undefined, loaded: true }) }));
jest.mock('@/lib/navigation', () => ({ goBack: jest.fn() }));
jest.mock('@/lib/hooks', () => ({
  useApiMutation: (mutation: () => Promise<unknown>) => ({ mutate: mutation, isPending: false, reset: jest.fn() }),
}));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').View }));
jest.mock('@/components/delegated-permissions', () => ({ DelegatedPermissions: () => null }));
jest.mock('@/launch/screen', () => ({ BrokerScreen: ({ children }: any) => children, NativeCard: ({ children }: any) => children }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Chip: 'TestChip',
  ErrorView: 'TestError',
  Input: 'TestInput',
  Loader: 'TestLoader',
  Txt: require('react-native').Text,
}));

describe('native team permission updates', () => {
  let tree: any;
  const member = {
    id: 'agent/encoded',
    role: 'BROKER_AGENT',
    name: 'Permission test',
    updatedAt: '2026-12-01T12:00:00.000Z',
    rolePermissions: ['inventory:view'],
    delegatedPermissions: [],
  };
  beforeEach(() => {
    jest.clearAllMocks();
    (patch as jest.Mock).mockResolvedValue({});
    (useQuery as jest.Mock).mockImplementation((options: any) =>
      options.queryKey[1] === 'member' ? { data: { member }, refetch: jest.fn() } : { data: { selectedAgentIds: [], agents: [] }, refetch: jest.fn() },
    );
  });
  afterEach(() => act(() => tree?.unmount()));

  it('saves Agent module grants without promoting the Agent or writing delegated assignment settings', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: member.id, mode: 'role' });
    act(() => {
      tree = create(<TeamPermissions />);
    });
    act(() => tree.root.findByType(DelegatedPermissions).props.onChange(['inventory:view', 'inventory:edit']));
    await act(async () => tree.root.findByProps({ title: 'Save permissions' }).props.onPress());
    expect(patch).toHaveBeenCalledWith('/broker/team/members/agent%2Fencoded/module-access', {
      expectedUpdatedAt: member.updatedAt,
      rolePermissions: ['inventory:view', 'inventory:edit'],
    });
    expect((useQuery as jest.Mock).mock.calls.find(([options]) => options.queryKey[1] === 'assignment-dashboard')![0].enabled).toBe(false);
    expect((patch as jest.Mock).mock.calls[0][1]).not.toHaveProperty('role');
    expect((patch as jest.Mock).mock.calls[0][1]).not.toHaveProperty('delegatedPermissions');
  });

  it('preserves the explicit Sub-Broker Admin delegation workflow outside module mode', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: member.id });
    act(() => {
      tree = create(<TeamPermissions />);
    });
    act(() => tree.root.findByType(DelegatedPermissions).props.onChange(['inventory:view', 'today:view']));
    await act(async () => tree.root.findByProps({ title: 'Save permissions' }).props.onPress());
    expect(patch).toHaveBeenCalledWith('/broker/team/agent%2Fencoded', {
      expectedUpdatedAt: member.updatedAt,
      role: 'SUB_BROKER_ADMIN',
      delegatedPermissions: ['inventory:view', 'today:view'],
    });
    expect((patch as jest.Mock).mock.calls[0][1]).not.toHaveProperty('rolePermissions');
  });
});
