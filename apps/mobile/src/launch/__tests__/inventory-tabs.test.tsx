import React from 'react';
import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { NativeInventoryTabs } from '../inventory-tabs';
import { toast } from '@/lib/toast';
const { act, create } = require('react-test-renderer');
let mockUser: any;
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ modules: undefined }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/toast', () => ({ toast: { info: jest.fn() } }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#4f46e5', muted: '#64748b' } }), fonts: { semibold: 'Inter_600SemiBold' } }));
jest.mock('lucide-react-native', () => ({
  Building2: 'Building2',
  ClipboardCheck: 'ClipboardCheck',
  Database: 'Database',
  FileText: 'FileText',
  Megaphone: 'Megaphone',
}));

let tree: any;
const tab = (label: string) => tree.root.findAll((node: any) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
it.each(['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'])('shows inventory destinations directly while guarding access for %s', (role) => {
  mockUser = { role, delegatedPermissions: ['inventory:view'] };
  act(() => {
    tree = create(<NativeInventoryTabs active="/broker/inventory" />);
  });
  for (const label of ['Available Inventory', 'All Inventory', 'Publication Review', 'Publish Listing']) expect(tab(label)).toBeDefined();
  expect(tree.root.findByProps({ accessibilityLabel: 'Inventory sections' })).toBeDefined();
  act(() => tab('All Inventory').props.onPress());
  expect(router.push).toHaveBeenCalledWith('/(broker)/inventory-ledger');
  jest.clearAllMocks();
  act(() => tab('Publication Review').props.onPress());
  if (role === 'BROKER_ADMIN') expect(router.push).toHaveBeenCalledWith('/publication-reviews');
  else {
    expect(router.push).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith('Publication review requires Broker Admin approval access.');
  }
});
it('opens review for a delegated account with approval access', () => {
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:approve'] };
  act(() => {
    tree = create(<NativeInventoryTabs active="/broker/inventory" />);
  });
  act(() => tab('All Inventory').props.onPress());
  expect(router.push).toHaveBeenCalledWith('/(broker)/inventory-ledger');
  jest.clearAllMocks();
  act(() => tab('Publication Review').props.onPress());
  expect(router.push).toHaveBeenCalledWith('/publication-reviews');
});

it('stays on the current section when its visible category is selected', () => {
  mockUser = { role: 'BROKER_ADMIN' };
  act(() => {
    tree = create(<NativeInventoryTabs active="/broker/inventory" />);
  });
  act(() => tab('Available Inventory').props.onPress());
  expect(router.push).not.toHaveBeenCalled();
  expect(tab('Available Inventory')).toBeDefined();
});
