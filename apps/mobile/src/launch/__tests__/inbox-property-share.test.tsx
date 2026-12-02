import React from 'react';
import { InboxPropertyShare } from '@/components/inbox-property-share';
import { VisitPropertyPicker } from '@/components/visit-property-picker';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
const mockApi = api as jest.Mock;
const mockToast = { error: jest.fn(), success: jest.fn() };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'broker', role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  captureAccountContext: () => ({ userId: 'broker', scope: 'firm' }),
  assertAccountContext: jest.fn(),
  errorMessage: (error: Error) => error.message,
}));
jest.mock('@/lib/toast', () => ({ toast: { error: (...args: any[]) => mockToast.error(...args), success: (...args: any[]) => mockToast.success(...args) } }));
jest.mock('@/components/visit-property-picker', () => ({ VisitPropertyPicker: () => null }));
jest.mock('@/ui', () => {
  const { View, Text, Pressable } = require('react-native');
  return {
    Txt: Text,
    Chip: View,
    Button: ({ title, ...props }: any) => (
      <Pressable {...props}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
const items = [1, 2].map((n) => ({
  id: `item-${n}`,
  propertyCode: `BIQ-00000${n}`,
  sector: 'Sector 45',
  purpose: 'RENT',
  bhk: 2,
  monthlyRent: 30000,
  detailAccess: 'OWN',
  photoUrls: [`https://example.test/${n}.jpg`],
}));
let tree: any;
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
const button = (prefix: string) => tree.root.findAll((node: any) => typeof node.props.title === 'string' && node.props.title.startsWith(prefix))[0];
it('previews multiple properties before sending, retains property galleries and sends only after confirmation', async () => {
  const onSend = jest.fn().mockResolvedValue(true),
    onDraft = jest.fn();
  mockApi.mockImplementation((path: string) => Promise.resolve({ url: `https://brokeriq.example/photos/${(path.includes('item-1') ? 'a' : 'b').repeat(48)}` }));
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  await act(async () => button('Preview').props.onPress());
  expect(onSend).not.toHaveBeenCalled();
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
  expect(onSend.mock.calls[0][0]).toContain('BIQ-000001');
  expect(onSend.mock.calls[1][0]).toContain('BIQ-000002');
  expect(onSend.mock.calls[0][0]).not.toContain('BIQ-000002');
  expect(onSend.mock.calls[0][0]).toContain('a'.repeat(48));
  expect(onSend.mock.calls[1][0]).toContain('b'.repeat(48));
  expect(onDraft).not.toHaveBeenCalled();
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
});
it('does not create a draft or send when any selected property loses permission', async () => {
  const onSend = jest.fn(),
    onDraft = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([{ ...items[0], detailAccess: 'RESTRICTED' }]));
  await act(async () => button('Preview').props.onPress());
  expect(onSend).not.toHaveBeenCalled();
  expect(onDraft).not.toHaveBeenCalled();
  expect(mockApi).not.toHaveBeenCalled();
  expect(mockToast.error).toHaveBeenCalled();
});

it('stops after the first failed property and never replays a partial batch', async () => {
  const onSend = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  mockApi.mockResolvedValue({ url: 'https://brokeriq.example/photos/' + 'a'.repeat(48) });
  act(() => {
    tree = create(<InboxPropertyShare onDraft={jest.fn()} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([...items, { ...items[0], id: 'item-3' }]));
  await act(async () => button('Preview').props.onPress());
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
});

it('uses the explicit photo-only option before preview without silently sharing videos', async () => {
  mockApi.mockResolvedValue({ url: 'https://brokeriq.example/photos/' + 'c'.repeat(48) });
  act(() => {
    tree = create(<InboxPropertyShare onDraft={jest.fn()} onSend={jest.fn()} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  const option = tree.root.findAll((node: any) => node.props.label === 'All photos only' && node.props.onPress)[0];
  act(() => option.props.onPress());
  await act(async () => button('Preview').props.onPress());
  expect(mockApi.mock.calls.every((call: any) => call[1].body.mediaMode === 'PHOTOS')).toBe(true);
});
