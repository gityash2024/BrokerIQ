import { defaultModulePolicies, type AuthUser } from '@brokeriq/shared';
import { nativeAssistantEnabled, nativeAssistantUsesMenu } from '../assistant-launcher';

const modules = { ...defaultModulePolicies(), assistant: { state: 'ACTIVE' as const, roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'USER'] as const } };
const admin = { id: 'actor', role: 'BROKER_ADMIN' } as AuthUser;

it('keeps editing fields clear and retains the floating entry on workspace browse screens', () => {
  for (const path of [
    '/inventory-edit',
    '/requirement-edit',
    '/team-invite',
    '/owner-property-edit',
    '/team-member/member/permissions',
    '/inventory',
    '/leads',
    '/kyc',
    '/deals',
    '/deals/new',
    '/deals/deal-id',
    '/invoices',
    '/invoices/new',
  ])
    expect(nativeAssistantUsesMenu(path)).toBe(true);
  for (const path of ['/dashboard', '/inventory/property-id']) expect(nativeAssistantUsesMenu(path)).toBe(false);
});
it('preserves loading, module and member permission restrictions for both entry points', () => {
  expect(nativeAssistantEnabled(admin, { loaded: false, modules: modules as any }, '/inventory-edit')).toBe(false);
  expect(
    nativeAssistantEnabled(admin, { loaded: true, modules: { ...modules, assistant: { state: 'HIDDEN', roles: ['BROKER_ADMIN'] } } as any }, '/inventory-edit'),
  ).toBe(false);
  expect(nativeAssistantEnabled({ ...admin, role: 'BROKER_AGENT', rolePermissions: [] }, { loaded: true, modules: modules as any }, '/inventory-edit')).toBe(
    false,
  );
  expect(nativeAssistantEnabled(admin, { loaded: true, modules: modules as any }, '/inventory-edit')).toBe(true);
});
it('keeps the existing hidden and signed-out contexts unavailable', () => {
  for (const path of ['/login', '/post-property', '/scanner', '/chat/thread', '/wa/thread'])
    expect(nativeAssistantEnabled(admin, { loaded: true, modules: modules as any }, path)).toBe(false);
  expect(nativeAssistantEnabled(null, { loaded: true, modules: modules as any }, '/inventory-edit')).toBe(false);
});
