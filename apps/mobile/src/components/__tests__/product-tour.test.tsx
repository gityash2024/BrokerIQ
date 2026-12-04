jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue(null), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
import React from 'react';
import { NativeProductTour } from '../product-tour';
import * as SecureStore from 'expo-secure-store';
const { act, create } = require('react-test-renderer');
let mockPath = '/inbox',
  mockUser = { id: 'account-a', role: 'BROKER_ADMIN' };
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
jest.mock('@/lib/api', () => ({ useSession: (select: any) => select({ session: { user: mockUser } }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#5146e5', line: '#ddd', surface2: '#fafafa' } }) }));
jest.mock('lucide-react-native', () => ({ Compass: () => null }));
jest.mock('@/ui', () => {
  const React = require('react');
  return {
    Button: (p: any) => React.createElement('TourButton', p),
    IconBtn: (p: any) => React.createElement('TourTrigger', p),
    Txt: (p: any) => React.createElement('TourText', p),
    Sheet: (p: any) => (p.open ? React.createElement('TourSheet', p, p.children, p.footer) : null),
  };
});
let tree: any;
beforeEach(() => {
  mockPath = '/inbox';
  mockUser = { id: 'account-a', role: 'BROKER_ADMIN' };
  jest.clearAllMocks();
});
afterEach(() => act(() => tree?.unmount()));
async function mount() {
  await act(async () => {
    tree = create(<NativeProductTour />);
  });
}
const trigger = () => tree.root.findByType('TourTrigger');
const button = (title: string) => tree.root.findByProps({ title });
it('opens only explicitly, supports Skip and can be replayed', async () => {
  await mount();
  expect(tree.root.findAllByType('TourSheet')).toHaveLength(0);
  act(() => trigger().props.onPress());
  expect(tree.root.findAllByType('TourSheet')).toHaveLength(1);
  act(() => button('Next').props.onPress());
  expect(button('Back')).toBeDefined();
  act(() => button('Skip tour').props.onPress());
  expect(tree.root.findAllByType('TourSheet')).toHaveLength(0);
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('biq-tour-v1-account-a-BROKER_ADMIN-inbox', 'seen');
  act(() => trigger().props.onPress());
  expect(tree.root.findAllByProps({ title: 'Back' })).toHaveLength(0);
});
it('closes when route changes, including a change within the same guidance family', async () => {
  await mount();
  act(() => trigger().props.onPress());
  mockPath = '/wa/real-thread';
  await act(async () => tree.update(<NativeProductTour />));
  expect(tree.root.findAllByType('TourSheet')).toHaveLength(0);
});
it('does not retain another account tour state', async () => {
  await mount();
  act(() => trigger().props.onPress());
  mockUser = { id: 'account-b', role: 'BROKER_ADMIN' };
  await act(async () => tree.update(<NativeProductTour />));
  expect(tree.root.findAllByType('TourSheet')).toHaveLength(0);
  expect(SecureStore.getItemAsync).toHaveBeenLastCalledWith('biq-tour-v1-account-b-BROKER_ADMIN-inbox');
});
