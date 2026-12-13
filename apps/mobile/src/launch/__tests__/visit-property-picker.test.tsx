import React from 'react';
import type { LedgerItem } from '@brokeriq/shared';
import { VisitPropertyPicker } from '@/components/visit-property-picker';

const { act, create } = require('react-test-renderer');
const base = { organizationId: 'firm', sourceType: 'MANUAL', revision: 1, contacts: [], createdAt: '', updatedAt: '' };
const mockItems: LedgerItem[] = [
  { ...base, id: 'has-photos', houseNo: '30', availability: 'AVAILABLE', photoUrls: ['https://example.test/house-photo.jpg'] },
  { ...base, id: 'no-photos', houseNo: '31', availability: 'AVAILABLE', photoUrls: [] },
];

jest.mock('@tanstack/react-query', () => ({ useInfiniteQuery: () => ({ data: { pages: [{ items: mockItems, total: 2 }] } }) }));
jest.mock('lucide-react-native', () => ({
  ArrowUpDown: () => null,
  Images: () => null,
  UsersRound: () => null,
  Video: () => null,
  CheckCheck: () => null,
  X: () => null,
}));
jest.mock('@/components/share-inventory-filters', () => ({ ShareInventoryFilterFields: () => null }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'broker' } }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  qs: jest.fn(),
  captureAccountContext: () => ({ userId: 'broker', scope: 'firm' }),
  assertAccountContext: jest.fn(),
  errorMessage: (e: Error) => e.message,
}));
jest.mock('@/lib/hooks', () => ({ useDebounced: (value: string) => value }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd' } }) }));
jest.mock('@/components/request-loader', () => ({ InlineLoader: () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').ScrollView }));
jest.mock('@/ui', () => {
  const { View, Text, TextInput, Pressable } = require('react-native');
  return { Input: TextInput, Txt: Text, Button: View, ErrorView: View, PressableScale: Pressable };
});

it('keeps media badges and selection while omitting duplicate Photos text from sharing result facts', () => {
  const onChange = jest.fn();
  let tree: any;
  const labels = () => tree.root.findAll((node: any) => typeof node.props.children === 'string' && node.props.children.endsWith('· Photos'));
  try {
    act(() => {
      tree = create(<VisitPropertyPicker open value={null} onChange={onChange} purpose="photos" />);
    });
    expect(labels()).toHaveLength(0);
    let eligible = tree.root.findAll((node: any) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function')[0];
    while (eligible && typeof eligible.props.onPress !== 'function') eligible = eligible.parent;
    expect(eligible).toBeDefined();
    act(() => eligible.props.onPress());
    expect(onChange).toHaveBeenCalledWith(mockItems[0]);
    act(() => tree.update(<VisitPropertyPicker open value={mockItems[0]} onChange={onChange} purpose="photos" />));
    expect(labels().length).toBeGreaterThan(0);
    act(() => tree.update(<VisitPropertyPicker open value={null} onChange={onChange} />));
    expect(labels()).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});
it('supports multiple properties across search changes without changing the single-value visit flow', () => {
  let tree: any;
  let values: LedgerItem[] = [];
  const singleChange = jest.fn();
  const render = () => (
    <VisitPropertyPicker
      open
      value={null}
      onChange={singleChange}
      purpose="photos"
      multiple={{
        values,
        onChange: (next) => {
          values = next;
          tree.update(render());
        },
      }}
    />
  );
  try {
    act(() => {
      tree = create(render());
    });
    const choose = (index: number) =>
      tree.root.findAll((node: any) => node.props.accessibilityRole === 'checkbox' && typeof node.props.onPress === 'function')[index];
    act(() => choose(0).props.onPress());
    expect(values.map((item) => item.id)).toEqual(['has-photos']);
    const input = tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Search properties' && node.props.onChangeText)[0];
    act(() => input.props.onChangeText('31'));
    act(() => choose(1).props.onPress());
    expect(values.map((item) => item.id)).toEqual(['has-photos', 'no-photos']);
    act(() => choose(0).props.onPress());
    expect(values.map((item) => item.id)).toEqual(['no-photos']);
    expect(singleChange).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
  }
});

it('select all loads every filtered page while retaining prior selection and skipping restricted items', async () => {
  const { api } = require('@/lib/api');
  api
    .mockResolvedValueOnce({ items: [mockItems[0]], totalPages: 2 })
    .mockResolvedValueOnce({ items: [mockItems[1], { ...mockItems[0], id: 'locked', detailAccess: 'RESTRICTED' }], totalPages: 2 });
  let tree: any;
  let values: LedgerItem[] = [];
  const render = () => (
    <VisitPropertyPicker
      open
      value={null}
      onChange={jest.fn()}
      purpose="photos"
      multiple={{
        values,
        onChange: (next) => {
          values = next;
          tree.update(render());
        },
      }}
    />
  );
  act(() => {
    tree = create(render());
  });
  const button = tree.root.findAll((n: any) => n.props.title === 'Select all matching properties' && n.props.onPress)[0];
  await act(async () => button.props.onPress());
  expect(api).toHaveBeenCalledTimes(2);
  expect(values.map((x) => x.id)).toEqual(['has-photos', 'no-photos']);
  act(() => tree.unmount());
  api.mockReset();
});
