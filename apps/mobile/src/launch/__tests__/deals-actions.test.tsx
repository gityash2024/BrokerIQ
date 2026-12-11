jest.mock('@/components/deal-documents', () => ({ DealDocuments: 'DocumentsPanel' }));
import React from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import Deals from '../../../app/deals';
import { del, patch } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockUser: any, mockDeals: any[], tree: any;
let mockParams: { record?: string } = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), setParams: jest.fn() }, useLocalSearchParams: () => mockParams }));
jest.mock('lucide-react-native', () => {
  const entry = (require as unknown as { resolve: (id: string) => string })
    .resolve('lucide-react-native')
    .replace('/dist/esm/lucide-react-native.mjs', '/dist/cjs/lucide-react-native.js');
  return jest.requireActual(entry);
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  del: jest.fn(),
  patch: jest.fn(),
  accountScope: (user: any) => JSON.stringify([user.id, user.role, user.organization?.id]),
  captureAccountContext: () => ({ scope: 'test', epoch: 1 }),
}));
jest.mock('@/lib/hooks', () => ({ useApiMutation: (fn: any) => ({ mutate: fn, isPending: false }) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(() => ({ data: mockDeals, refetch: jest.fn(), isRefetching: false })) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#55f', success: '#080', muted: '#666' } }) }));
jest.mock('@/components/compact-action-rail', () => ({ CompactActionRail: (props: any) => require('react').createElement('Rail', props) }));
jest.mock('@/components/request-loader', () => ({ LoadingArtwork: () => null }));
jest.mock('@/launch/screen', () => ({
  BrokerScreen: (props: any) => require('react').createElement('Screen', null, props.toolbar, props.children),
  NativeCard: (props: any) => require('react').createElement('Card', props, props.children),
}));
jest.mock('@/components/list-jump', () => ({
  JumpFlatList: (props: any) =>
    require('react').createElement(
      'List',
      null,
      props.ListHeaderComponent,
      props.data.length
        ? props.data.map((item: any) => require('react').createElement(require('react').Fragment, { key: item.id }, props.renderItem({ item })))
        : props.ListEmptyComponent,
    ),
}));
jest.mock('@/ui', () =>
  Object.fromEntries(
    ['Badge', 'Button', 'Empty', 'ErrorView', 'IconBtn', 'Loader', 'Row', 'Sheet', 'Txt'].map((name) => [
      name,
      (props: any) => require('react').createElement(name, props, props.children),
    ]),
  ),
);
const button = (title: string) => {
  const actual = tree.root.findAllByType('Button').find((node: any) => node.props.title === title);
  if (actual) return actual;
  const action = tree.root
    .findAllByType('Rail')
    .flatMap((node: any) => (node.props.tabs ? [] : node.props.actions))
    .find((entry: any) => entry.label === title);
  return action ? { props: { onPress: action.onPress } } : undefined;
};
const icon = (label: string) => tree.root.findAllByType('IconBtn').find((node: any) => node.props.accessibilityLabel === label);
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { role: 'BROKER_ADMIN' };
  mockParams = {};
  mockDeals = [
    {
      id: 'deal-a',
      title: 'Agreed brokerage',
      dealValue: 100000,
      commissionAmount: 1000,
      commissionReceived: 100,
      status: 'CLOSED',
      lead: { id: 'lead-a', name: 'Client' },
    },
  ];
});
afterEach(() => act(() => tree?.unmount()));
it('keeps source lead, edit and linked invoice routes, plus the existing whole-commission action', () => {
  act(() => {
    tree = create(<Deals />);
  });
  act(() => button('Lead').props.onPress());
  expect(router.push).toHaveBeenLastCalledWith('/lead/lead-a');
  act(() => button('Edit').props.onPress());
  expect(router.push).toHaveBeenLastCalledWith('/deals/deal-a');
  act(() => button('Invoice').props.onPress());
  expect(router.push).toHaveBeenLastCalledWith('/invoices/new?deal=deal-a');
  act(() => icon('Add deal').props.onPress());
  expect(router.push).toHaveBeenLastCalledWith('/deals/new');
  act(() => icon('Invoices').props.onPress());
  expect(router.push).toHaveBeenLastCalledWith('/invoices');
  act(() => button('Receive all').props.onPress());
  expect(patch).toHaveBeenCalledWith('/deals/deal-a', { commissionReceived: 1000 });
});
it('does not expose edit, receive, create or cancel actions to a view-only delegated user', () => {
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['deals:view'] };
  act(() => {
    tree = create(<Deals />);
  });
  expect(icon('Add deal')).toBeUndefined();
  expect(button('Edit')).toBeUndefined();
  expect(button('Receive all')).toBeUndefined();
  expect(button('Cancel')).toBeUndefined();
  expect(button('Lead')).toBeDefined();
});
it('retains cancel confirmation and filters without deleting or modifying a record on selection', () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockDeals[0].status = 'OPEN';
  act(() => {
    tree = create(<Deals />);
  });
  act(() => button('Cancel').props.onPress());
  expect(del).not.toHaveBeenCalled();
  const choices = alert.mock.calls[0][2]!;
  act(() => choices.find((choice) => choice.text === 'Keep')?.onPress?.());
  expect(del).not.toHaveBeenCalled();
  act(() => choices.find((choice) => choice.text === 'Cancel deal')?.onPress?.());
  expect(del).toHaveBeenCalledWith('/deals/deal-a');
  jest.clearAllMocks();
  act(() =>
    tree.root
      .findAllByType('Rail')
      .find((node: any) => node.props.accessibilityLabel === 'Deal status')
      .props.actions.find((action: any) => action.key === 'closed')
      .onPress(),
  );
  expect(button('Edit')).toBeUndefined();
  expect(del).not.toHaveBeenCalled();
  alert.mockRestore();
});

it('opens read-only document history without creating or editing a record for a delegated viewer', () => {
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['deals:view'] };
  act(() => {
    tree = create(<Deals />);
  });
  act(() => button('Documents').props.onPress());
  expect(tree.root.findByType('DocumentsPanel').props).toMatchObject({ dealId: 'deal-a', canEdit: false });
  expect(patch).not.toHaveBeenCalled();
  expect(del).not.toHaveBeenCalled();
});

it('keeps all permitted card actions on one reachable action rail', () => {
  act(() => {
    tree = create(<Deals />);
  });
  const rails = tree.root.findAllByType('Rail').filter((node: any) => node.props.accessibilityLabel === 'Deal actions');
  expect(rails).toHaveLength(1);
  expect(rails[0].props.actions.map((action: any) => action.key)).toEqual(['documents', 'lead', 'edit', 'invoice', 'receive']);
});

it('opens an analytics-linked deal as read-only details without entering its editor or writing finance', () => {
  mockParams = { record: 'deal-a' };
  act(() => {
    tree = create(<Deals />);
  });
  const sheet = tree.root.findAllByType('Sheet').find((node: any) => node.props.title === 'Deal details');
  expect(sheet.props.open).toBe(true);
  expect(sheet.findAllByType('Txt').map((node: any) => node.props.children)).toContain('Agreed brokerage');
  expect(router.push).not.toHaveBeenCalled();
  expect(patch).not.toHaveBeenCalled();
  act(() => sheet.props.onClose());
  expect(router.setParams).toHaveBeenCalledWith({ record: undefined });
});
it('uses the current account scope for analytics-linked deal reads', async () => {
  mockUser = { id: 'agent-a', role: 'BROKER_AGENT', organization: { id: 'firm-a' } };
  act(() => {
    tree = create(<Deals />);
  });
  const options = (useQuery as jest.Mock).mock.calls.at(-1)![0];
  expect(options.queryKey).toEqual(['deals', JSON.stringify(['agent-a', 'BROKER_AGENT', 'firm-a']), 'all']);
});
