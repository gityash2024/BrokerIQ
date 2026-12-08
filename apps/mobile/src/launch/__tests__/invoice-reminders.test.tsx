import React from 'react';
import { InvoiceReminders } from '@/components/invoice-reminders';
import { post } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let tree: any;
jest.mock('lucide-react-native', () => ({ Clock3: 'Clock3' }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd', brand: '#60f' } }) }));
jest.mock('@/ui', () => Object.fromEntries(['Button', 'ErrorView', 'Input', 'Row', 'Txt'].map((n) => [n, n])));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: { items: [{ id: 'attempt1', outcome: 'UNCERTAIN', reviewable: true, createdAt: '2026-12-08T00:00:00Z' }] } }),
}));
jest.mock('@/lib/api', () => ({ api: jest.fn(), post: jest.fn().mockResolvedValue({}) }));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: any) => ({ isPending: false, mutate: fn }) }));
const button = (title: string) => tree.root.findAllByType('Button').find((n: any) => n.props.title === title);
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
it('keeps history collapsed and restricts review controls to finance reviewers', () => {
  act(() => {
    tree = create(<InvoiceReminders invoiceId="invoice1" canReview={false} onState={jest.fn()} />);
  });
  expect(button('Confirm sent')).toBeUndefined();
  act(() => button('Reminder history').props.onPress());
  expect(button('Confirm sent')).toBeUndefined();
  expect(post).not.toHaveBeenCalled();
});
it('records the selected outcome only after explicit confirmation and reason', async () => {
  const onState = jest.fn();
  act(() => {
    tree = create(<InvoiceReminders invoiceId="invoice1" canReview onState={onState} />);
  });
  act(() => button('Reminder history').props.onPress());
  act(() => button('Confirm not sent').props.onPress());
  expect(button('Review delivery').props.disabled).toBe(true);
  expect(post).not.toHaveBeenCalled();
  act(() => tree.root.findByType('Input').props.onChangeText('Provider console checked'));
  expect(onState).toHaveBeenLastCalledWith({ dirty: true, busy: false });
  await act(async () => button('Review delivery').props.onPress());
  expect(post).toHaveBeenCalledWith('/broker/invoices/invoice1/reminders/attempt1/review', {
    outcome: 'CONFIRMED_NOT_SENT',
    reason: 'Provider console checked',
  });
  expect((post as jest.Mock).mock.calls.some(([url]) => url.endsWith('/send'))).toBe(false);
});
