import React from 'react';
import type { LedgerItem } from '@brokeriq/shared';
import { VisitPropertyPicker } from '@/components/visit-property-picker';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockUser: any;
let mockOwner: any;
let mockItems: LedgerItem[];
jest.mock('lucide-react-native', () => ({ CheckCheck: () => null, X: () => null }));
jest.mock('@tanstack/react-query', () => ({ useInfiniteQuery: jest.fn(() => ({ data: { pages: [{ items: mockItems, total: mockItems.length }] } })) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn().mockResolvedValue({ items: [], totalPages: 1 }),
  qs: () => '',
  captureAccountContext: () => mockOwner,
  assertAccountContext: jest.fn(),
  errorMessage: (e: Error) => e.message,
}));
jest.mock('@/components/inventory-highlights', () => ({ InventoryHighlights: () => null }));
jest.mock('@/components/share-inventory-filters', () => ({ ShareInventoryFilterFields: () => null }));
jest.mock('@/components/request-loader', () => ({ InlineLoader: () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').ScrollView }));
jest.mock('@/lib/hooks', () => ({ useDebounced: (v: string) => v }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd' } }) }));
jest.mock('@/ui', () => ({
  Input: 'TestInput',
  Txt: require('react-native').Text,
  Button: 'TestButton',
  ErrorView: 'TestError',
  PressableScale: 'TestChoice',
}));
let tree: any;
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(1000);
  jest.clearAllMocks();
  mockUser = { id: 'agent', role: 'BROKER_AGENT', organization: { id: 'first-firm' } };
  mockOwner = { userId: 'agent', scope: 'first-firm', epoch: 1 };
  mockItems = [
    {
      id: 'timed',
      detailAccess: 'APPROVED',
      detailAccessMode: 'FULL',
      detailAccessExpiresAt: new Date(2000).toISOString(),
      photoUrls: [],
      contacts: [],
    } as unknown as LedgerItem,
  ];
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});
function render() {
  return <VisitPropertyPicker open value={null} onChange={jest.fn()} purpose="photos" />;
}
it('separates cached media results by workspace and fences fetches to that exact account context', async () => {
  await act(async () => {
    tree = create(render());
  });
  const first = (useInfiniteQuery as jest.Mock).mock.calls.at(-1)[0];
  expect(first.queryKey).toContain('first-firm');
  mockUser = { ...mockUser, organization: { id: 'second-firm' } };
  mockOwner = { ...mockOwner, scope: 'second-firm', epoch: 2 };
  await act(async () => tree.update(render()));
  const next = (useInfiniteQuery as jest.Mock).mock.calls.at(-1)[0];
  expect(next.queryKey).toContain('second-firm');
  expect(next.queryKey).not.toEqual(first.queryKey);
  await next.queryFn({ pageParam: 1 });
  expect(api).toHaveBeenLastCalledWith('/inventory', { ownerContext: mockOwner });
});
it('removes a cached grant-expired result before it can be selected from the open picker', async () => {
  await act(async () => {
    tree = create(render());
  });
  expect(tree.root.findAllByType('TestChoice')).toHaveLength(1);
  await act(async () => jest.advanceTimersByTime(1001));
  expect(tree.root.findAllByType('TestChoice')).toHaveLength(0);
});

it('hides a chosen expired property projection even when it is no longer in loaded result pages', async () => {
  const selected = { ...mockItems[0], houseNo: 'PRIVATE UNIT', photoUrls: ['https://example.test/private-gallery.jpg'] };
  mockItems = [];
  await act(async () => {
    tree = create(<VisitPropertyPicker open value={selected} onChange={jest.fn()} purpose="photos" />);
  });
  await act(async () => jest.advanceTimersByTime(1001));
  const labels = tree.root
    .findAll((node: any) => typeof node.props.children === 'string')
    .map((node: any) => node.props.children)
    .join(' ');
  expect(labels).toContain('Property access expired. Select the property again.');
  expect(labels).not.toContain('PRIVATE UNIT');
});
