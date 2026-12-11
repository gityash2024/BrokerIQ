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
import { Alert } from 'react-native';
import Invoices from '../../../app/invoices';
import { api, patch } from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
const { act, create } = require('react-test-renderer');
let mockUser: any, tree: any;
let mockParams: { record?: string } = {};
let mockRestricted = false,
  mockNotes: string | null = null;
jest.mock('expo-router', () => ({ router: { push: jest.fn(), setParams: jest.fn() }, useLocalSearchParams: () => mockParams }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_target, name) => name }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser, isBrokerAdmin: mockUser.role === 'BROKER_ADMIN' }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  post: jest.fn(),
  patch: jest.fn().mockResolvedValue({}),
  API_URL: 'http://isolated.test/api',
  accountScope: (user: any) => JSON.stringify([user.id, user.role, user.organization?.id]),
  captureAccountContext: () => ({ scope: 'test', epoch: 1 }),
}));
jest.mock('@/lib/hooks', () => ({ showError: jest.fn(), useApiMutation: (fn: any) => ({ mutate: fn, isPending: false }) }));
jest.mock('@/lib/toast', () => ({ toast: { info: jest.fn(), success: jest.fn() } }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#60f', success: '#080', danger: '#f00' } }) }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: 'Scroll' }));
jest.mock('@/components/compact-action-rail', () => ({ CompactActionRail: 'ActionRail' }));
jest.mock('@/components/invoice-payments', () => ({ InvoicePayments: 'PaymentsPanel' }));
jest.mock('@/launch/screen', () => ({ BrokerScreen: (p: any) => require('react').createElement('Screen', null, p.toolbar, p.children) }));
jest.mock('@/ui', () =>
  Object.fromEntries(
    ['Badge', 'Button', 'Card', 'Chip', 'Empty', 'Header', 'IconBtn', 'Input', 'Loader', 'Row', 'Screen', 'Segmented', 'Sheet', 'Txt'].map((name) => [
      name,
      name,
    ]),
  ),
);
jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn((options: any) =>
    options.queryKey[0] === 'invoice-focus'
      ? { data: options.enabled ? { id: mockParams.record, number: 'INV-LINKED', status: 'SENT', privacyRestricted: mockRestricted } : undefined }
      : { data: { upiId: 'firm@bank' } },
  ),
  useInfiniteQuery: () => ({
    data: {
      pages: [
        {
          items: [
            {
              id: 'invoice-a',
              number: 'INV-A',
              total: 1000,
              status: 'SENT',
              clientName: 'Authorized client',
              privacyRestricted: mockRestricted,
              notes: mockNotes,
            },
          ],
        },
      ],
    },
  }),
}));
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
  mockRestricted = false;
  mockNotes = null;
  mockParams = {};
});
function mount(user = { role: 'BROKER_ADMIN' }) {
  mockUser = user;
  act(() => {
    tree = create(<Invoices />);
  });
}
const actions = () => tree.root.findByType('ActionRail').props.actions;
it('keeps payment, send, legacy paid, link, PDF, edit and cancel in the compact row', () => {
  mount();
  expect(actions().map((a: any) => a.key)).toEqual(['payments', 'send', 'paid', 'link', 'pdf', 'edit', 'cancel']);
  act(() =>
    actions()
      .find((a: any) => a.key === 'payments')
      .onPress(),
  );
  expect(tree.root.findByType('PaymentsPanel').props.invoice.id).toBe('invoice-a');
  expect(patch).not.toHaveBeenCalled();
});
it('retains legacy Paid but requires a new explicit confirmation before writing', async () => {
  mount({ role: 'BROKER_AGENT' });
  act(() =>
    actions()
      .find((a: any) => a.key === 'paid')
      .onPress(),
  );
  expect(patch).not.toHaveBeenCalled();
  const confirm = tree.root.findAllByType('Button').find((n: any) => n.props.title === 'Confirm paid');
  await act(async () => {
    await confirm.props.onPress();
  });
  expect(patch).toHaveBeenCalledWith('/broker/invoices/invoice-a', { status: 'PAID', paidMode: 'UPI', paidRef: null });
});
it('retains separate delegated edit/delete grants and confirmed cancellation', () => {
  const dialog = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mount({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['deals:view', 'deals:delete'] } as any);
  expect(actions().map((a: any) => a.key)).toEqual(['payments', 'send', 'link', 'pdf', 'cancel']);
  act(() =>
    actions()
      .find((a: any) => a.key === 'cancel')
      .onPress(),
  );
  expect(patch).not.toHaveBeenCalled();
  expect(dialog).toHaveBeenCalledWith(
    'Cancel invoice INV-A?',
    expect.any(String),
    expect.arrayContaining([expect.objectContaining({ style: 'destructive' })]),
    undefined,
  );
  dialog.mockRestore();
});

it('preserves edited due date and notes until close is explicitly confirmed', () => {
  const dialog = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mount();
  act(() =>
    actions()
      .find((a: any) => a.key === 'edit')
      .onPress(),
  );
  const notes = tree.root.findAllByType('Input').find((n: any) => n.props.label === 'Notes');
  act(() => notes.props.onChangeText('Preserve this review note'));
  const sheet = tree.root.findAllByType('Sheet').find((n: any) => n.props.title === 'Edit invoice INV-A');
  act(() => sheet.props.onClose());
  expect(patch).not.toHaveBeenCalled();
  expect(dialog).toHaveBeenCalledWith(
    'Keep this local draft and close?',
    expect.any(String),
    expect.arrayContaining([expect.objectContaining({ text: 'Keep editing' })]),
    undefined,
  );
  const keep = dialog.mock.calls[0][2]?.find((choice: any) => choice.text === 'Keep editing');
  act(() => keep?.onPress?.());
  expect(tree.root.findAllByType('Input').find((n: any) => n.props.label === 'Notes').props.value).toBe('Preserve this review note');
  dialog.mockRestore();
});

it('retains amount/reporting actions while Half locks public sharing and export', () => {
  mockRestricted = true;
  mount({ role: 'BROKER_AGENT' });
  for (const key of ['send', 'link', 'pdf']) expect(actions().find((action: any) => action.key === key).disabled).toBe(true);
  expect(actions().find((action: any) => action.key === 'payments').disabled).not.toBe(true);
  expect(actions().find((action: any) => action.key === 'paid')).toBeDefined();
});
it('hides notes on an open Full-to-Half metadata editor without erasing original server notes', async () => {
  mockNotes = 'Private owner +919100000042 / house813';
  mount({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['deals:view', 'deals:edit'] } as any);
  act(() =>
    actions()
      .find((action: any) => action.key === 'edit')
      .onPress(),
  );
  expect(tree.root.findAllByType('Input').find((node: any) => node.props.label === 'Notes').props.value).toBe(mockNotes);
  mockRestricted = true;
  mockNotes = null;
  act(() => tree.update(<Invoices />));
  const notes = tree.root.findAllByType('Input').find((node: any) => node.props.label === 'Notes');
  expect(notes.props.value).toBe('');
  expect(notes.props.editable).toBe(false);
  const editSheet = tree.root.findAllByType('Sheet').find((node: any) => node.props.title === 'Edit invoice INV-A');
  await act(async () =>
    editSheet
      .findAllByType('Button')
      .find((node: any) => node.props.title === 'Save')
      .props.onPress(),
  );
  expect(patch).toHaveBeenLastCalledWith('/broker/invoices/invoice-a', { dueDate: null });
});

it.each(['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'])('keeps read-only %s financial controls aligned with server grants', (role) => {
  mount({ role, rolePermissions: ['deals:view'], delegatedPermissions: ['deals:view'] } as any);
  expect(actions().find((action: any) => action.key === 'paid')).toBeUndefined();
  expect(actions().find((action: any) => action.key === 'send').disabled).toBe(true);
  expect(actions().find((action: any) => action.key === 'payments').disabled).not.toBe(true);
  expect(patch).not.toHaveBeenCalled();
});
it.each([
  { grants: ['deals:view', 'deals:edit'], canPay: true, canSend: false },
  { grants: ['deals:view', 'deals:send'], canPay: false, canSend: true },
])('keeps explicit Agent finance and send grants independent: $grants', ({ grants, canPay, canSend }) => {
  mount({ role: 'BROKER_AGENT', rolePermissions: grants } as any);
  expect(!!actions().find((action: any) => action.key === 'paid')).toBe(canPay);
  expect(!actions().find((action: any) => action.key === 'send').disabled).toBe(canSend);
  expect(patch).not.toHaveBeenCalled();
});

it('opens an exact analytics-linked invoice beyond the loaded list with the current server privacy projection', async () => {
  mockParams = { record: 'invoice-beyond-page-1' };
  mockRestricted = true;
  mount({ role: 'BROKER_AGENT' });
  const focus = (useQuery as jest.Mock).mock.calls.find(([options]: any) => options.queryKey[0] === 'invoice-focus')![0];
  expect(focus.enabled).toBe(true);
  await focus.queryFn();
  expect(api).toHaveBeenCalledWith('/broker/invoices/invoice-beyond-page-1', { ownerContext: { scope: 'test', epoch: 1 } });
  expect(tree.root.findByType('PaymentsPanel').props.invoice).toMatchObject({ id: 'invoice-beyond-page-1', privacyRestricted: true });
  expect(patch).not.toHaveBeenCalled();
});
