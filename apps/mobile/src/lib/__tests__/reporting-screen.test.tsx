import React from 'react';
import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import Reports from '../../../app/reports';
import { api, assertAccountContext } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockUser: any = { id: 'admin-1', role: 'BROKER_ADMIN', organization: { id: 'firm-a' } };
let mockEpoch = 1;
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_target, name) => name }));
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser, ready: true }) }));
jest.mock('@/lib/lang', () => ({ useLang: (selector: (state: { lang: string }) => unknown) => selector({ lang: 'en' }) }));
jest.mock('@/lib/i18n', () => ({ useT: () => (s: string) => s }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#60f', fg: '#111', line: '#eee' } }) }));
jest.mock('@/lib/hooks', () => ({ showError: jest.fn() }));
jest.mock('@/lib/api', () => ({
  API_URL: 'https://api.example.test/api',
  api: jest.fn(),
  AccountScopeChangedError: class extends Error {},
  accountScope: (user: any) => JSON.stringify([user?.id, user?.role, user?.organization?.id]),
  captureAccountContext: () => ({ scope: mockUser.organization.id, epoch: mockEpoch }),
  assertAccountContext: jest.fn(),
  qs: (values: any) =>
    '?' +
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('&'),
}));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').View }));
jest.mock('@/launch/screen', () => ({ BrokerScreen: ({ children }: any) => children }));
jest.mock('@/components/analytics-ui', () => ({ ReportMetric: 'Metric', ReportSection: 'Section' }));
jest.mock('@/ui', () => ({
  ...Object.fromEntries(['Button', 'Chip', 'ErrorView', 'IconBtn', 'Input', 'Loader', 'Row', 'Txt'].map((name) => [name, name])),
  Sheet: ({ open, children, footer }: any) =>
    open ? (
      <>
        {children}
        {footer}
      </>
    ) : null,
}));
const summary = {
  from: '2026-04-01',
  to: '2026-12-11',
  months: [],
  agents: [],
  totals: { deals: 1, leads: 3, visits: 2, commission: 100, received: 20, pending: 80, invoiced: 200, gst: 10, invoiceReceived: 70, invoiceOutstanding: 130 },
};
let tree: any;
const button = (title: string) => tree.root.findAllByType('Button').find((node: any) => node.props.title === title);
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'admin-1', role: 'BROKER_ADMIN', organization: { id: 'firm-a' } };
  mockEpoch = 1;
  (useQuery as jest.Mock).mockReturnValue({ data: summary, isRefetching: false, refetch: jest.fn() });
  (assertAccountContext as jest.Mock).mockImplementation((owner) => {
    if (owner.epoch !== mockEpoch) throw new Error('Switched account');
  });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  act(() => {
    tree = create(<Reports />);
  });
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.restoreAllMocks();
});
it('scopes report queries by user, role and firm and retains every existing export format', () => {
  expect((useQuery as jest.Mock).mock.calls[0][0].queryKey).toEqual([
    'broker-reports',
    JSON.stringify(['admin-1', 'BROKER_ADMIN', 'firm-a']),
    expect.any(Object),
  ]);
  act(() => button('Export').props.onPress());
  for (const label of ['Business PDF', 'Deals CSV', 'Invoices CSV', 'GST CSV', 'Agents CSV']) expect(button(label)).toBeTruthy();
});
it('exports exactly the loaded date range and prevents duplicate taps', async () => {
  let finish!: (value: any) => void;
  (api as jest.Mock).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  act(() => button('Export').props.onPress());
  let pending!: Promise<void>;
  act(() => {
    pending = button('Deals CSV').props.onPress();
    button('Deals CSV').props.onPress();
  });
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith(
    '/broker/reports/download-link',
    expect.objectContaining({
      body: { format: 'csv', type: 'deals', from: summary.from, to: summary.to, lang: 'en' },
      ownerContext: expect.objectContaining({ epoch: 1 }),
    }),
  );
  await act(async () => {
    finish({ url: 'https://api.example.test/api/public/reports/download/test-token' });
    await pending;
  });
  expect(Linking.openURL).toHaveBeenCalledTimes(1);
});
it('does not open a late financial download after an account switch', async () => {
  let finish!: (value: any) => void;
  (api as jest.Mock).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  act(() => button('Export').props.onPress());
  let pending!: Promise<void>;
  act(() => {
    pending = button('Business PDF').props.onPress();
  });
  mockEpoch = 2;
  await act(async () => {
    finish({ url: 'https://api.example.test/api/public/reports/download/test-token' });
    await pending;
  });
  expect(Linking.openURL).not.toHaveBeenCalled();
});
it('keeps malformed custom dates out of the next report request', () => {
  act(() => button('Dates').props.onPress());
  act(() =>
    tree.root
      .findAllByType('Input')
      .find((node: any) => node.props.label === 'From')
      .props.onChangeText('31/02/2026'),
  );
  expect(button('Apply').props.disabled).toBe(true);
});
