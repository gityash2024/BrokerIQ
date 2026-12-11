import React from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Analytics from '../../../app/analytics';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockUser: any = { id: 'agent-1', role: 'BROKER_AGENT', organization: { id: 'firm-a' } };
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_target, name) => name }));
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useInfiniteQuery: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser, ready: true }) }));
jest.mock('@/lib/i18n', () => ({ useT: () => (s: string) => s }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#60f', fg: '#111', line: '#eee', muted: '#555' } }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  accountScope: (user: any) => JSON.stringify([user?.id, user?.role, user?.organization?.id]),
  captureAccountContext: () => ({ scope: mockUser.organization.id, epoch: 1 }),
  qs: (values: any) =>
    '?' +
    Object.entries(values)
      .filter(([, value]) => value != null && value !== '')
      .map(([key, value]) => `${key}=${value}`)
      .join('&'),
}));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').View }));
jest.mock('@/launch/screen', () => ({
  BrokerScreen: ({ children, toolbar }: any) => (
    <>
      {toolbar}
      {children}
    </>
  ),
}));
jest.mock('@/components/analytics-ui', () => ({ ReportMetric: 'Metric', ReportSection: 'Section', ReportBar: 'Bar' }));
jest.mock('@/ui', () => ({
  ...Object.fromEntries(['Button', 'Chip', 'ErrorView', 'IconBtn', 'Input', 'Loader', 'Row', 'Segmented', 'Txt'].map((name) => [name, name])),
  Sheet: ({ open, children, footer }: any) =>
    open ? (
      <>
        {children}
        {footer}
      </>
    ) : null,
}));
const data = {
  scope: 'OWN',
  permissions: { leads: true, deals: false, inventory: false, team: false },
  totals: { leads: 4, won: 1, conversionRate: 25, medianFirstResponseMin: 0, avgFirstResponseMin: 5, assigned: 4, unassigned: 0 },
  bySource: [{ source: 'HOUSING', total: 4, won: 1, conversion: 25 }],
  byStage: [
    { stage: 'NEW', count: 3 },
    { stage: 'WON', count: 1 },
  ],
  daily: [],
  visits: [],
  followUps: [],
  agents: [],
  agentOptions: [],
  inventory: [],
  topListings: [],
};
let tree: any;
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'agent-1', role: 'BROKER_AGENT', organization: { id: 'firm-a' } };
  (useQuery as jest.Mock).mockReturnValue({ data, isRefetching: false, refetch: jest.fn() });
  (useInfiniteQuery as jest.Mock).mockReturnValue({ data: { pages: [{ items: [], total: 0 }] }, refetch: jest.fn() });
  act(() => {
    tree = create(<Analytics />);
  });
});
afterEach(() => act(() => tree?.unmount()));
it('does not render commission, invoice, inventory or team sections without the matching server permissions', () => {
  const metricLabels = tree.root.findAllByType('Metric').map((node: any) => node.props.label);
  expect(metricLabels).toContain('Median response');
  expect(metricLabels).not.toContain('Commission');
  const sections = tree.root.findAllByType('Section').map((node: any) => node.props.title);
  for (const title of ['Collections & outstanding', 'Inventory', 'Top listings', 'Agent performance']) expect(sections).not.toContain(title);
});
it('retains source, date and account scope for paginated record drilldowns', async () => {
  const source = tree.root.findAllByType('Bar').find((node: any) => node.props.detail === '1 Won · 25%');
  act(() => source.props.onPress());
  const options = (useInfiniteQuery as jest.Mock).mock.calls.at(-1)![0];
  expect(options.queryKey[1]).toBe(JSON.stringify(['agent-1', 'BROKER_AGENT', 'firm-a']));
  expect(options.queryKey[2]).toEqual(
    expect.objectContaining({ kind: 'leads', query: expect.objectContaining({ source: 'HOUSING', from: expect.any(String), to: expect.any(String) }) }),
  );
  await options.queryFn({ pageParam: 2 });
  expect(api).toHaveBeenCalledWith(expect.stringMatching(/\/broker\/analytics\/records\?.*source=HOUSING.*kind=leads.*page=2/), {
    ownerContext: { scope: 'firm-a', epoch: 1 },
  });
});
it('closes the old record selection and uses a new cache key on firm/account switching', () => {
  act(() =>
    tree.root
      .findAllByType('Metric')
      .find((node: any) => node.props.label === 'Leads')
      .props.onPress(),
  );
  expect((useInfiniteQuery as jest.Mock).mock.calls.at(-1)![0].enabled).toBe(true);
  mockUser = { id: 'agent-2', role: 'BROKER_AGENT', organization: { id: 'firm-b' } };
  act(() => tree.update(<Analytics />));
  expect((useQuery as jest.Mock).mock.calls.at(-1)![0].queryKey[1]).toBe(JSON.stringify(['agent-2', 'BROKER_AGENT', 'firm-b']));
  expect((useInfiniteQuery as jest.Mock).mock.calls.at(-1)![0].enabled).toBe(false);
});

it('shows financial reports navigation only to authorized firm report managers', () => {
  expect(tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Reports & GST')).toHaveLength(0);
  mockUser = { id: 'sub', role: 'SUB_BROKER_ADMIN', organization: { id: 'firm-a' }, delegatedPermissions: ['reports:view'] };
  act(() => tree.update(<Analytics />));
  expect(tree.root.findAllByType('IconBtn').filter((node: any) => node.props.accessibilityLabel === 'Reports & GST')).toHaveLength(1);
  mockUser = { ...mockUser, delegatedPermissions: ['leads:view'] };
  act(() => tree.update(<Analytics />));
  expect(tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Reports & GST')).toHaveLength(0);
});
it('does not navigate a restricted listing while retaining its counters', () => {
  (useQuery as jest.Mock).mockReturnValue({
    data: {
      ...data,
      permissions: { ...data.permissions, inventory: true },
      topListings: [{ id: 'listing', title: '#17', slug: '', detailsRestricted: true, views: 5, enquiryCount: 2, shortlistCount: 1 }],
    },
    refetch: jest.fn(),
  });
  act(() => tree.update(<Analytics />));
  const listing = tree.root.findAll((node: any) => node.props.accessibilityRole === 'text' && typeof node.props.onPress === 'function')[0];
  expect(listing.props.disabled).toBe(true);
  listing.props.onPress();
  expect(require('expo-router').router.push).not.toHaveBeenCalled();
});
