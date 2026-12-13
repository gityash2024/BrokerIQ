import React from 'react';
import ClientLinks from '../../../app/inventory-client-links';
import { VisitPropertyPicker } from '@/components/visit-property-picker';
import { api, assertAccountContext } from '@/lib/api';
const { create, act } = require('react-test-renderer');
let mockUser: any = { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'firm' } };
let mockContext = { userId: 'admin', scope: 'firm', epoch: 1 };
const mockApi = api as jest.Mock,
  mockAssert = assertAccountContext as jest.Mock;
const mockToast = { error: jest.fn(), success: jest.fn(), info: jest.fn() };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  assertAccountContext: jest.fn(),
  captureAccountContext: () => mockContext,
  errorMessage: (e: Error) => e.message,
}));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd', brand: '#7135eb', muted: '#666', success: '#090', surface2: '#eee' } }) }));
jest.mock('@/lib/toast', () => ({
  toast: { error: (...a: any[]) => mockToast.error(...a), success: (...a: any[]) => mockToast.success(...a), info: (...a: any[]) => mockToast.info(...a) },
}));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [], refetch: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'd1962a2b-b69c-420f-8332-7c11b2b56191' }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('lucide-react-native', () => ({ Copy: () => null, ExternalLink: () => null, ShieldCheck: () => null, SlidersHorizontal: () => null }));
jest.mock('@/components/visit-property-picker', () => ({ VisitPropertyPicker: () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').View }));
jest.mock('@/launch/screen', () => ({ BrokerScreen: require('react-native').View, NativeCard: require('react-native').View }));
jest.mock('@/ui', () => {
  const { View, Text, Pressable, TextInput } = require('react-native');
  return {
    Row: View,
    Txt: Text,
    Input: TextInput,
    ErrorView: View,
    Sheet: ({ open, children }: any) => (open ? <View>{children}</View> : null),
    Chip: ({ label, ...p }: any) => (
      <Pressable {...p}>
        <Text>{label}</Text>
      </Pressable>
    ),
    Button: ({ title, ...p }: any) => (
      <Pressable {...p}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
let tree: any;
const item = { id: 'home', revision: 2, propertyCode: 'BIQ-000001', availability: 'AVAILABLE', status: 'ACTIVE', detailAccess: 'OWN' };
const preview = {
  properties: [{ key: 'BIQ-000001', propertyCode: 'BIQ-000001', caption: 'Safe caption', facts: [], photos: [], videos: [], photoCount: 1, videoCount: 0 }],
  mediaMode: 'BOTH',
  validityDays: 7,
  reviewRequired: [],
};
const button = (title: string) => tree.root.findAll((n: any) => n.props.title === title)[0];
beforeEach(() => {
  mockUser = { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'firm' } };
  mockContext = { userId: 'admin', scope: 'firm', epoch: 1 };
  mockApi.mockImplementation((p: string) =>
    p === '/inventory/home'
      ? Promise.resolve(item)
      : p.endsWith('/preview')
        ? Promise.resolve(preview)
        : Promise.resolve({
            id: 'link',
            url: 'https://example.test/client-properties/token',
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
            propertyCount: 1,
          }),
  );
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
async function choose() {
  await act(async () => {
    tree = create(<ClientLinks />);
  });
  await act(async () => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([item]));
}
it('refreshes property revision, previews without creating, and retries the same explicit create request', async () => {
  await choose();
  await act(async () => button('Review (1)').props.onPress());
  const request = mockApi.mock.calls.find((c: any[]) => c[0].endsWith('/preview'))[1].body;
  expect(request.properties).toEqual([{ id: 'home', expectedRevision: 2 }]);
  expect(request.validityDays).toBe(7);
  expect(mockApi.mock.calls.filter((c: any[]) => c[0] === '/inventory/client-links' && c[1]?.method === 'POST')).toHaveLength(0);
  mockApi.mockImplementationOnce(() => Promise.reject(new Error('Network unavailable')));
  await act(async () => button('Create link').props.onPress());
  await act(async () => button('Create link').props.onPress());
  const attempts = mockApi.mock.calls.filter((c: any[]) => c[0] === '/inventory/client-links' && c[1]?.method === 'POST');
  expect(attempts).toHaveLength(2);
  expect(attempts[0][1].body).toEqual(attempts[1][1].body);
});
it('keeps unreviewed media blocked with a readable review destination', async () => {
  mockApi.mockImplementation((p: string) =>
    p === '/inventory/home' ? Promise.resolve(item) : Promise.resolve({ ...preview, reviewRequired: [{ inventoryId: 'home', propertyCode: 'BIQ-000001' }] }),
  );
  await choose();
  await act(async () => button('Review (1)').props.onPress());
  expect(button('Create link').props.disabled).toBe(true);
});
it('rejects late account changes before exposing a prepared preview', async () => {
  await choose();
  let finish: (value: unknown) => void = () => undefined;
  mockApi.mockImplementation((p: string) =>
    p === '/inventory/home'
      ? Promise.resolve(item)
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  let task: Promise<void>;
  await act(async () => {
    task = button('Review (1)').props.onPress();
    await Promise.resolve();
  });
  mockAssert.mockImplementation(() => {
    throw new Error('Account changed');
  });
  await act(async () => {
    finish(preview);
    await task!;
  });
  expect(button('Create link')).toBeUndefined();
  expect(mockToast.error).toHaveBeenCalledWith('Account changed');
});
