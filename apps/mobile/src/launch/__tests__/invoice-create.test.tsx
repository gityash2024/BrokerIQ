jest.mock('@/lib/use-form-draft', () => ({
  useFormDraft: () => ({
    ready: true,
    savedDraft: null,
    error: '',
    stale: false,
    clear: jest.fn(async () => {}),
    discard: jest.fn(async () => {}),
    restore: jest.fn(),
  }),
}));
import React from 'react';
import NewInvoice from '../../../app/invoices/new';
import { post } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockDealId: string | undefined, mockPending: boolean, mockDirty: boolean, tree: any;
const mockDeals = [
  { id: 'deal-a', title: 'First agreement', commissionAmount: 1250.5, dealValue: 100000, lead: { name: 'First client', phone: '9811111111' } },
  { id: 'deal-b', title: 'Second agreement', commissionAmount: 2000, dealValue: 200000, lead: { name: 'Second client', phone: '9822222222' } },
];
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ deal: mockDealId }) }));
jest.mock('lucide-react-native', () => {
  const entry = (require as unknown as { resolve: (id: string) => string })
    .resolve('lucide-react-native')
    .replace('/dist/esm/lucide-react-native.mjs', '/dist/cjs/lucide-react-native.js');
  return jest.requireActual(entry);
});
jest.mock('@/lib/api', () => ({ api: jest.fn(), post: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#55f', muted: '#666', danger: '#f00', line: '#ddd' } }) }));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: any) => ({ isPending: mockPending, mutate: fn }) }));
jest.mock('@/lib/use-unsaved-changes', () => ({
  useUnsavedChanges: (dirty: boolean) => {
    mockDirty = dirty;
  },
}));
jest.mock('@/lib/navigation', () => ({ goBack: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: mockDeals, isPending: false }) }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: (props: any) => require('react').createElement('Scroll', props, props.children) }));
jest.mock('@/launch/screen', () =>
  Object.fromEntries(['BrokerScreen', 'NativeCard'].map((name) => [name, (props: any) => require('react').createElement(name, props, props.children)])),
);
jest.mock('@/ui', () => ({
  ...Object.fromEntries(
    ['Button', 'Chip', 'ErrorView', 'IconBtn', 'Input', 'Loader', 'PressableScale', 'Row', 'Txt'].map((name) => [
      name,
      (props: any) => require('react').createElement(name, props, props.children),
    ]),
  ),
  Sheet: (props: any) => (props.open ? require('react').createElement('Sheet', props, props.children) : null),
}));
const input = (label: string) => tree.root.findAllByType('Input').find((node: any) => node.props.label === label);
const button = (title: string) => tree.root.findAllByType('Button').find((node: any) => node.props.title === title);
beforeEach(() => {
  jest.clearAllMocks();
  mockDealId = undefined;
  mockPending = false;
  mockDirty = false;
});
afterEach(() => act(() => tree?.unmount()));
it('tracks a description-only change without requiring a recipient or amount first', () => {
  act(() => {
    tree = create(<NewInvoice />);
  });
  expect(mockDirty).toBe(false);
  act(() => input('Description 1').props.onChangeText('Reviewed description'));
  expect(mockDirty).toBe(true);
});
it('links another deal without leaving the previous client or amount attached', () => {
  mockDealId = 'deal-a';
  act(() => {
    tree = create(<NewInvoice />);
  });
  expect(mockDirty).toBe(false);
  expect(input('Client का नाम').props.value).toBe('First client');
  act(() => button('Choose').props.onPress());
  act(() =>
    tree.root
      .findAllByType('PressableScale')
      .find((node: any) => node.props.accessibilityLabel === 'Second agreement')
      .props.onPress(),
  );
  expect(input('Client का नाम').props.value).toBe('Second client');
  expect(input('Client mobile').props.value).toBe('9822222222');
  expect(input('Amount (₹)').props.value).toBe('2000');
  expect(mockDirty).toBe(true);
});
it('locks form fields, GST, item actions and save while a financial request is pending', () => {
  mockDealId = 'deal-a';
  act(() => {
    tree = create(<NewInvoice />);
  });
  mockPending = true;
  act(() => tree.update(<NewInvoice />));
  for (const field of tree.root.findAllByType('Input')) expect(field.props.editable).toBe(false);
  for (const chip of tree.root.findAllByType('Chip')) expect(chip.props.disabled).toBe(true);
  expect(button('Choose').props.disabled).toBe(true);
  expect(button('Add item').props.disabled).toBe(true);
  expect(button('Create invoice').props.disabled).toBe(true);
  act(() => input('Client का नाम').props.onChangeText('Do not lose newly typed data'));
  act(() => button('Add item').props.onPress());
  act(() => button('Create invoice').props.onPress());
  expect(input('Client का नाम').props.value).toBe('First client');
  expect(input('Description 2')).toBeUndefined();
  expect(post).not.toHaveBeenCalled();
});
