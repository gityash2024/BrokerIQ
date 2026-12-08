import React from 'react';
import { BrokerFirmInvitations } from '../broker-firm-invites';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_target, name) => name }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#60f', muted: '#777', surface2: '#eee' } }) }));
jest.mock('@/lib/i18n', () => ({ tr: (s: string) => s, useT: () => (s: string) => s }));
jest.mock('@/lib/hooks', () => ({ showError: jest.fn() }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/use-form-draft', () => ({ useFormDraft: jest.fn() }));
jest.mock('@/components/form-draft-notice', () => ({ FormDraftNotice: 'DraftNotice' }));
jest.mock('@/launch/screen', () => ({ NativeCard: 'NativeCard' }));
jest.mock('@/lib/api', () => ({ api: jest.fn(), captureAccountContext: () => ({ scope: 'isolated', epoch: 1 }), assertAccountContext: jest.fn() }));
jest.mock('@/ui', () => ({
  ...Object.fromEntries(['Button', 'Chip', 'Empty', 'ErrorView', 'IconBtn', 'Input', 'Row', 'Txt'].map((n) => [n, n])),
  Sheet: ({ children, footer, open }: any) =>
    open ? (
      <>
        {children}
        {footer}
      </>
    ) : null,
}));
let tree: any;
const item: any = {
  id: 'invite-a',
  email: 'invitation@e2e.test',
  code: 'CODE',
  link: 'https://example.test/signup',
  status: 'ACTIVE',
  note: null,
  maxUses: 1,
  uses: 0,
  expiresAt: null,
  joined: [],
  delivery: { status: 'NOT_SENT' },
};
const props = {
  data: { items: [item], summary: { joined: 0 } },
  onEdit: jest.fn(),
  onChanged: jest.fn().mockResolvedValue(undefined),
  canEdit: true,
  canSend: true,
  canRevoke: true,
} as any;
const action = (label: string) => tree.root.findAllByType('IconBtn').find((n: any) => n.props.accessibilityLabel === label);
const button = (title: string) => tree.root.findAllByType('Button').find((n: any) => n.props.title === title);
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
function mount(value = item, permissions = {}) {
  act(() => {
    tree = create(<BrokerFirmInvitations {...props} {...permissions} data={{ ...props.data, items: [value] }} />);
  });
}
it('preserves edit/copy/share actions and requires confirmation before revoke', async () => {
  mount();
  act(() => action('Edit invitation').props.onPress());
  expect(props.onEdit).toHaveBeenCalledWith(item);
  act(() => action('Revoke invitation').props.onPress());
  expect(api).not.toHaveBeenCalled();
  (api as jest.Mock).mockResolvedValue({ ok: true });
  await act(async () => button('Revoke').props.onPress());
  expect(api).toHaveBeenCalledWith('/broker/invites/invite-a', expect.objectContaining({ method: 'DELETE' }));
});
it('never sends mail while merely opening the email review', () => {
  mount();
  act(() => action('Send invitation email').props.onPress());
  expect(api).not.toHaveBeenCalled();
  expect(button('Send email')).toBeTruthy();
});
it('hides unauthorized edit/send/revoke while retaining safe copy/share', () => {
  mount(item, { canEdit: false, canSend: false, canRevoke: false });
  expect(action('Edit invitation')).toBeUndefined();
  expect(action('Send invitation email')).toBeUndefined();
  expect(action('Revoke invitation')).toBeUndefined();
  expect(action('Copy invitation link')).toBeTruthy();
  expect(action('Share invitation link')).toBeTruthy();
});
it('uncertain email requires review instead of blind resend', () => {
  mount({ ...item, delivery: { id: 'attempt', status: 'UNCERTAIN' } });
  expect(action('Send invitation email')).toBeUndefined();
  expect(action('Review email status')).toBeTruthy();
  act(() => action('Review email status').props.onPress());
  expect(button('Record review').props.disabled).toBe(true);
  expect(api).not.toHaveBeenCalled();
});
