import React from 'react';
import { LeadsToolbar } from '@/components/leads-toolbar';
import { router } from 'expo-router';
const { act, create } = require('react-test-renderer');
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('lucide-react-native', () => {
  const entry = (require as unknown as { resolve: (id: string) => string })
    .resolve('lucide-react-native')
    .replace('/dist/esm/lucide-react-native.mjs', '/dist/cjs/lucide-react-native.js');
  return jest.requireActual(entry);
});
jest.mock('@/lib/theme', () => ({ fonts: { semibold: 'Inter_600SemiBold' }, useTheme: () => ({ c: { brand: '#55f', muted: '#666', onPrimary: '#fff' } }) }));
jest.mock('@/ui', () => {
  const { Pressable } = require('react-native');
  return { Input: 'SearchInput', Button: (props: any) => <Pressable {...props} />, IconBtn: (props: any) => <Pressable {...props} /> };
});
let tree: any;
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
it('retains search/filter callbacks and every existing destination in the compact toolbar', () => {
  const onChangeText = jest.fn(),
    onOpenFilters = jest.fn();
  act(() => {
    tree = create(<LeadsToolbar text="existing search" onChangeText={onChangeText} canCreate activeCount={2} onOpenFilters={onOpenFilters} />);
  });
  const action = (label: string) => tree.root.findAll((n: any) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
  expect(tree.root.findByType('SearchInput').props.value).toBe('existing search');
  act(() => tree.root.findByType('SearchInput').props.onChangeText('new query'));
  expect(onChangeText).toHaveBeenCalledWith('new query');
  act(() => action('Filters (2)').props.onPress());
  expect(onOpenFilters).toHaveBeenCalledTimes(1);
  expect(router.push).not.toHaveBeenCalled();
  for (const [label, destination] of [
    ['Add lead', '/add-lead'],
    ['Requirements', '/requirements'],
    ['Pipeline', '/pipeline'],
    ['Follow-ups', '/follow-ups'],
    ['Visits', '/visits'],
  ]) {
    act(() => action(label).props.onPress());
    expect(router.push).toHaveBeenLastCalledWith(destination);
  }
});
