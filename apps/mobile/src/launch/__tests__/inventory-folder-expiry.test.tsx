import React from 'react';
import { NativeInventoryFolders } from '../inventory-folders';
import { NativeCard } from '../screen';
import { NativeInventoryBulkActions } from '../inventory-bulk-actions';
const { act, create } = require('react-test-renderer');

let mockRecords: any;
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => undefined }));
jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement('Image', props) }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'agent', role: 'BROKER_AGENT', organization: { id: 'firm' } } }) }));
jest.mock('@/lib/theme', () => ({ fonts: { semibold: 'Inter_600SemiBold' }, useTheme: () => ({ c: {} }) }));
jest.mock('@/lib/hooks', () => ({ useDebounced: (value: any) => value }));
jest.mock('@/lib/api', () => ({ api: jest.fn(), errorMessage: String, qs: () => '' }));
jest.mock('@/lib/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useQuery: (options: any) => ({
    isPending: false,
    isRefetching: false,
    isError: false,
    refetch: jest.fn(),
    data: options.queryKey[0] === 'inventory-folders' ? { folders: [{ key: 'Sector 46', label: 'Sector 46', count: 1 }], extraFolders: [] } : [],
  }),
  useInfiniteQuery: () => mockRecords,
}));
jest.mock('@/components/list-jump', () => ({ useListJump: () => ({ visible: false, measure: jest.fn() }), ListJumpControls: () => null }));
jest.mock('@/components/request-loader', () => ({ InlineLoader: () => null, LoadingArtwork: () => null }));
jest.mock('@/components/sector-delegation', () => ({ SectorDelegation: () => null }));
jest.mock('@/launch/screen', () => {
  const { View, Pressable } = require('react-native');
  return {
    BrokerScreen: ({ children }: any) => <View>{children}</View>,
    NativeCard: ({ children, onPress }: any) => <Pressable onPress={onPress}>{children}</Pressable>,
  };
});
jest.mock('@/launch/inventory-entry-actions', () => ({ NativeInventoryEntryActions: () => null }));
jest.mock('@/launch/inventory-tabs', () => ({ NativeInventoryTabs: () => null }));
jest.mock('@/launch/inventory-record-actions', () => ({
  NativeInventoryRecordActions: ({ item, inline }: any) => (inline ? require('react').createElement('Text', null, item.houseNo + ' sheet') : null),
}));
jest.mock('@/launch/inventory-bulk-actions', () => ({ NativeInventoryBulkActions: () => null }));
jest.mock('@/launch/inventory-folder-controls', () => ({ NativeInventoryFolderControls: () => null }));
jest.mock('@/launch/survey-photo-action', () => ({ SurveyPhotoAction: () => null }));
jest.mock('@/launch/survey-phone-action', () => ({ SurveyPhoneAction: () => null }));
jest.mock('@/launch/inventory-filter-fields', () => ({ NativeInventoryFilterFields: () => null }));
jest.mock('@/ui', () => {
  const { View, Text, Pressable } = require('react-native');
  return {
    Txt: Text,
    Row: View,
    Input: () => null,
    Segmented: () => null,
    Chip: () => null,
    IconBtn: () => null,
    Button: ({ title, onPress }: any) => (
      <Pressable onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    ),
    Sheet: ({ open, children }: any) => (open ? <View>{children}</View> : null),
    ErrorView: () => <Text>Unavailable server</Text>,
  };
});

let tree: any;
const visibleText = () =>
  tree.root
    .findAll((node: any) => typeof node.props.children === 'string')
    .map((node: any) => node.props.children)
    .join('|');
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-07T12:00:00Z'));
  mockRecords = {
    data: {
      pages: [
        {
          items: [
            {
              id: 'property',
              propertyCode: 'BIQ123456',
              revision: 1,
              houseNo: 'PRIVATE-813',
              sector: 'Sector 46',
              contacts: [{ phone: '9812340987' }],
              photoUrls: ['https://private.example/original.jpg'],
              detailAccess: 'APPROVED',
              detailAccessMode: 'FULL',
              detailAccessExpiresAt: new Date(Date.now() + 1000).toISOString(),
              canEdit: true,
            },
          ],
          total: 1,
          totalPages: 1,
        },
      ],
    },
    isError: false,
    isPending: false,
    isRefetching: false,
    refetch: jest.fn(),
  };
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
});

it('hides expired cached folder facts, clears selection and closes private actions while the server is unavailable', () => {
  act(() => {
    tree = create(<NativeInventoryFolders initialMode="SURVEY" />);
  });
  act(() => tree.root.findAllByType(NativeCard)[0].props.onPress());
  expect(visibleText()).toContain('PRIVATE-813');
  act(() => tree.root.findByProps({ title: 'Select properties' }).props.onPress());
  act(() => tree.root.findByType(NativeInventoryBulkActions).props.onSelect(['property']));
  act(() => tree.root.findByProps({ title: 'More' }).props.onPress());
  expect(visibleText()).toContain('PRIVATE-813 sheet');
  expect(tree.root.findByType(NativeInventoryBulkActions).props.selected).toEqual(['property']);

  // React Query keeps the last successful rows on a failed refresh. No replacement response arrives.
  mockRecords.isError = true;
  mockRecords.error = new Error('503');
  act(() => {
    jest.advanceTimersByTime(1001);
  });
  const expired = visibleText();
  expect(expired).not.toContain('PRIVATE-813');
  expect(expired).not.toContain('9812340987');
  expect(tree.root.findAllByType('Image')).toHaveLength(0);
  expect(expired).toContain('Unavailable server');
  expect(tree.root.findByType(NativeInventoryBulkActions).props.selected).toEqual([]);
  expect(tree.root.findByType(NativeInventoryBulkActions).props.pageIds).toEqual([]);

  // A later authorized extension may display the record again, but cannot revive old selection/actions.
  mockRecords.data.pages[0].items[0] = { ...mockRecords.data.pages[0].items[0], detailAccessExpiresAt: new Date(Date.now() + 60_000).toISOString() };
  mockRecords.isError = false;
  act(() => tree.update(<NativeInventoryFolders initialMode="SURVEY" />));
  expect(visibleText()).toContain('PRIVATE-813');
  expect(visibleText()).not.toContain('PRIVATE-813 sheet');
  expect(tree.root.findByType(NativeInventoryBulkActions).props.selected).toEqual([]);
});
