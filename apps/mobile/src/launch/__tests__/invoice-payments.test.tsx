import React from 'react';
import { InvoicePayments } from '@/components/invoice-payments';
import { post } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockSummary: any;
let tree: any;
jest.mock('expo-crypto', () => ({ randomUUID: () => 'stable-report-request-id' }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-image', () => ({ Image: 'ProofImage' }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_target, name) => name }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd', success: '#080', danger: '#f00', brand: '#60f', muted: '#777' } }) }));
jest.mock('@/ui', () => Object.fromEntries(['Button', 'Chip', 'Empty', 'ErrorView', 'Input', 'Row', 'Sheet', 'Txt'].map((name) => [name, name])));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: mockSummary }) }));
jest.mock('@/lib/api', () => ({
  post: jest.fn().mockResolvedValue({}),
  api: jest.fn(),
  captureAccountContext: jest.fn(),
  assertAccountContext: jest.fn(),
  errorMessage: String,
}));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: any) => ({ isPending: false, mutate: fn }) }));
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
const item = { id: 'reported-1', amount: 400, mode: 'UPI', status: 'PENDING', createdAt: '2026-12-08T01:00:00Z' };
function mount(canReview = false) {
  mockSummary = { items: [item], paidAmount: 0, outstandingAmount: 1000 };
  act(() => {
    tree = create(<InvoicePayments invoice={{ id: 'invoice-a', number: 'INV-A', status: 'SENT' }} canReport canReview={canReview} close={jest.fn()} />);
  });
}
const button = (title: string) => tree.root.findAllByType('Button').find((node: any) => node.props.title === title);
const input = (label: string) => tree.root.findAllByType('Input').find((node: any) => node.props.label === label);

it('reporting a partial payment never verifies it and preserves the idempotency key for retry', async () => {
  mount();
  expect(button('Verify')).toBeUndefined();
  act(() => input('Amount (₹)').props.onChangeText('400.25'));
  expect(button('Report payment').props.disabled).toBe(false);
  await act(async () => {
    await button('Report payment').props.onPress();
    await button('Report payment').props.onPress();
  });
  expect(post).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenLastCalledWith(
    '/broker/invoices/invoice-a/payments',
    expect.objectContaining({ amount: 400.25, idempotencyKey: 'stable-report-request-id' }),
  );
  expect((post as jest.Mock).mock.calls.every(([url]) => !url.includes('/verify'))).toBe(true);
  act(() => input('Amount (₹)').props.onChangeText('1000.01'));
  expect(button('Report payment').props.disabled).toBe(true);
});
it('authorized verification requires explicit confirmation of the selected payment', async () => {
  mount(true);
  act(() => button('Verify').props.onPress());
  expect(post).not.toHaveBeenCalled();
  await act(async () => {
    await button('Confirm').props.onPress();
  });
  expect(post).toHaveBeenCalledWith('/broker/invoices/invoice-a/payments/reported-1/verify', { reason: undefined });
});
it('rejection requires an audit reason and does not remove the payment entry', async () => {
  mount(true);
  act(() => button('Reject').props.onPress());
  expect(button('Confirm').props.disabled).toBe(true);
  act(() => input('Reason').props.onChangeText('Not received in account'));
  expect(button('Confirm').props.disabled).toBe(false);
  await act(async () => {
    await button('Confirm').props.onPress();
  });
  expect(post).toHaveBeenCalledWith('/broker/invoices/invoice-a/payments/reported-1/reject', { reason: 'Not received in account' });
});

it('keeps plain reporting available under Half while proof access and upload stay locked', async () => {
  mount();
  mockSummary = { ...mockSummary, privacyRestricted: true, items: [{ ...item, proofUrl: '/broker/invoices/invoice-a/payments/reported-1/proof' }] };
  act(() =>
    tree.update(
      <InvoicePayments invoice={{ id: 'invoice-a', number: 'INV-A', status: 'SENT', privacyRestricted: true }} canReport canReview={false} close={jest.fn()} />,
    ),
  );
  expect(button('Proof')).toBeUndefined();
  expect(button('Attach proof').props.disabled).toBe(true);
  act(() => input('Amount (₹)').props.onChangeText('100'));
  expect(button('Report payment').props.disabled).toBe(false);
  await act(async () => button('Report payment').props.onPress());
  expect(post).toHaveBeenCalledWith('/broker/invoices/invoice-a/payments', expect.objectContaining({ amount: 100, proofMediaId: undefined }));
});
