import React from 'react';
import { router } from 'expo-router';
import { NativeInventoryEntryActions } from '../inventory-entry-actions';
const { act, create } = require('react-test-renderer');
let mockUser: any;
jest.mock('@/components/property-media-preview', () => ({ PropertyMediaPreview: () => null }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ modules: undefined }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#44f' } }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('lucide-react-native', () => ({ Camera: () => null, FileText: () => null, Plus: () => null }));
jest.mock('@/ui', () => {
  const { Text, Pressable } = require('react-native');
  return {
    Txt: Text,
    Sheet: ({ open, children }: any) => (open ? <>{children}</> : null),
    Button: ({ title, ...props }: any) => (
      <Pressable {...props}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
let tree: any;
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
const openCapture = () => act(() => tree.root.findByProps({ title: 'Capture' }).props.onPress());
const controls = () => tree.root.findAll((node: any) => ['Add property', 'Scan property', 'PDF Inventory'].includes(node.props.title));
it.each(['BROKER_ADMIN', 'BROKER_AGENT'])('preserves entry destinations through the native Capture sheet for %s', (role) => {
  mockUser = { role };
  act(() => {
    tree = create(<NativeInventoryEntryActions params={{ makeAvailable: '1', directoryMonth: '2026-11' }} />);
  });
  openCapture();
  expect(controls()).toHaveLength(3);
  expect(controls().every((button: any) => button.props.disabled === false)).toBe(true);
  act(() => tree.root.findByProps({ title: 'Add property' }).props.onPress());
  act(() => tree.root.findByProps({ title: 'Scan property' }).props.onPress());
  expect(controls()).toHaveLength(1);
  openCapture();
  act(() => tree.root.findByProps({ title: 'PDF Inventory' }).props.onPress());
  expect(router.push).toHaveBeenNthCalledWith(1, { pathname: '/inventory-edit', params: { makeAvailable: '1', directoryMonth: '2026-11' } });
  expect(router.push).toHaveBeenNthCalledWith(2, '/scanner?target=INVENTORY');
  expect(router.push).toHaveBeenNthCalledWith(3, '/pdf-inventory');
});
it('keeps actions visible with an explanation for a view-only delegated account', () => {
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view'] };
  act(() => {
    tree = create(<NativeInventoryEntryActions />);
  });
  openCapture();
  expect(controls()).toHaveLength(3);
  expect(
    controls()
      .slice(0, 2)
      .every((button: any) => button.props.disabled),
  ).toBe(true);
  expect(controls()[2].props.disabled).toBe(false);
  expect(router.push).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ children: 'Ask your Broker Admin for inventory create and capture access to use these actions.' })).toBeDefined();
});
it('enables the granted delegated create and import routes', () => {
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:create', 'inbox:view', 'inbox:create'] };
  act(() => {
    tree = create(<NativeInventoryEntryActions />);
  });
  openCapture();
  expect(controls().every((button: any) => button.props.disabled === false)).toBe(true);
});
