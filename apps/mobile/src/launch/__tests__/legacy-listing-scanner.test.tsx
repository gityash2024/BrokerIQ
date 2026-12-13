import React from 'react';
import Scanner from '@/legacy/listing-scanner';
const { act, create } = require('react-test-renderer');
let mockGalleryFailure = false;
let mockEpoch = 1,
  mockRows: any[] = [];
const mockApi = jest.fn(),
  mockDiscard = jest.fn().mockResolvedValue(undefined),
  mockShowError = jest.fn();
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: require('react-native').View },
  FadeInDown: { delay: () => undefined },
  useSharedValue: (value: any) => ({ value }),
  useAnimatedStyle: () => ({}),
  withRepeat: (value: any) => value,
  withTiming: (value: any) => value,
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('expo-image', () => ({ Image: 'TestImage' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '754ced59-6d33-421d-94be-c26a29a93714' }));
jest.mock('react-native-document-scanner-plugin', () => ({ __esModule: true, default: { scanDocument: jest.fn() } }));
jest.mock('@/lib/image-picker', () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: async () => {
    if (mockGalleryFailure) throw new Error('Gallery unavailable');
    return { canceled: false, assets: [{ uri: 'file:///isolated-page.jpg' }] };
  },
}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, manipulateAsync: async () => ({ base64: 'isolated-page' }) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [] }), useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('@/lib/api', () => ({
  api: (...args: any[]) => mockApi(...args),
  captureAccountContext: () => ({ userId: 'admin', scope: 'firm', epoch: mockEpoch }),
  assertAccountContext: (owner: any) => {
    if (owner.epoch !== mockEpoch) throw Error('Account changed');
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'admin', role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/hooks', () => ({ showError: (...args: any[]) => mockShowError(...args) }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: {} }) }));
jest.mock('@/lib/use-form-draft', () => ({
  useFormDraft: (_name: any, _value: any, _dirty: any, _revision: any, restore: any) => {
    const React = require('react');
    React.useEffect(() => {
      if (mockRows.length) restore({ rows: mockRows, pages: [] });
    }, []);
    return { ready: true, savedDraft: null, error: '', discard: mockDiscard };
  },
}));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').ScrollView }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Card: 'TestCard',
  Chip: 'TestChip',
  ErrorView: 'TestError',
  Header: 'TestHeader',
  IconBtn: 'TestIcon',
  Input: 'TestInput',
  PressableScale: 'TestPressable',
  Row: require('react-native').View,
  Screen: require('react-native').View,
  Sheet: ({ open, children }: any) => (open ? <>{children}</> : null),
  Txt: require('react-native').Text,
  Badge: 'TestBadge',
}));
let tree: any;
const button = (title: string) => tree.root.findAll((n: any) => n.props.title === title && n.props.onPress)[0];
beforeEach(() => {
  mockEpoch = 1;
  mockGalleryFailure = false;
  mockRows = [];
  mockApi.mockReset();
  mockDiscard.mockClear();
  mockShowError.mockClear();
});
afterEach(() => act(() => tree?.unmount()));
it('keeps row identity through a lost response and retries only when the author asks', async () => {
  mockRows = [{ clientRowId: '754ced59-6d33-421d-94be-c26a29a93714', propertyType: 'APARTMENT', localityId: 'recorded-locality', price: 42000 }];
  mockApi.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({ created: 1, errors: [] });
  act(() => {
    tree = create(<Scanner />);
  });
  await act(async () => button('Save drafts').props.onPress());
  expect(mockApi).toHaveBeenCalledTimes(1);
  await act(async () => button('Save drafts').props.onPress());
  expect(mockApi).toHaveBeenCalledTimes(2);
  expect(mockApi.mock.calls[0][1].body).toEqual(mockApi.mock.calls[1][1].body);
  expect(mockApi.mock.calls[0][1].body.rows[0].clientRowId).toBe(mockRows[0].clientRowId);
  expect(mockDiscard).toHaveBeenCalledTimes(1);
});
it('fences a pending scan after account switching instead of displaying the previous firm result', async () => {
  let complete: any;
  mockApi.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  act(() => {
    tree = create(<Scanner />);
  });
  let task: any;
  await act(async () => {
    task = button('Gallery').props.onPress();
    await Promise.resolve();
    await Promise.resolve();
  });
  mockEpoch = 2;
  act(() => tree.update(<Scanner />));
  await act(async () => {
    complete({ rows: [{ propertyType: 'APARTMENT', localityId: 'private-old-firm', price: 42000 }] });
    await task;
  });
  expect(button('Save drafts')).toBeUndefined();
});

it('shows picker failures without an unhandled rejection or a stuck scanner', async () => {
  mockGalleryFailure = true;
  act(() => {
    tree = create(<Scanner />);
  });
  await act(async () => {
    button('Gallery').props.onPress();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockShowError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Gallery unavailable' }));
  expect(mockApi).not.toHaveBeenCalled();
  expect(button('Gallery').props.disabled).toBeFalsy();
});
