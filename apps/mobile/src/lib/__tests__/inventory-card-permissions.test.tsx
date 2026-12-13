jest.mock('@/components/property-grade-editor', () => ({ PropertyGradeEditor: () => null }));
import React from 'react';
import { PropertyCard } from '@/launch/property-card';
import { useAuth } from '@/lib/auth';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import type { LedgerItem } from '@brokeriq/shared';
const { act, create } = require('react-test-renderer');
jest.mock('expo-image', () => ({ Image: 'TestImage' }));
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('lucide-react-native', () => ({
  Building2: () => null,
  Phone: () => null,
  Share2: () => null,
  ChevronRight: () => null,
  BedDouble: () => null,
  Layers3: () => null,
  Ruler: () => null,
  CheckCircle2: () => null,
  User: () => null,
  Flame: () => null,
  AlertTriangle: () => null,
  MessageCircle: () => null,
  Clock: () => null,
  Sparkles: () => null,
}));
jest.mock('@/lib/api', () => ({ errorMessage: (e: Error) => e.message }));
jest.mock('@/lib/theme', () => ({
  useTheme: () => ({ c: { brand: '#4f46e5', fg: '#111111', muted: '#666666', subtle: '#999999', line: '#dddddd', surface: '#ffffff' } }),
}));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/launch/screen', () => ({ NativeCard: ({ children }: any) => children }));
jest.mock('@/ui', () => ({ Txt: require('react-native').Text }));

const item: LedgerItem = {
  id: 'owned-inventory',
  organizationId: 'inventory-firm',
  sourceType: 'MANUAL',
  sector: 'Sector 45',
  houseNo: '384',
  monthlyRent: 32000,
  availability: 'AVAILABLE',
  revision: 4,
  updatedAt: '2020-01-01T00:00:00Z',
  createdAt: '2020-01-01T00:00:00Z',
  contacts: [],
  photoUrls: [],
  purpose: 'RENT',
};
let tree: any;
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
function render(role: string, delegatedPermissions: string[] = [], property = item, compact = false) {
  (useAuth as jest.Mock).mockReturnValue({ user: { role, delegatedPermissions } });
  act(() => {
    tree = create(<PropertyCard item={property} compact={compact} />);
  });
  const label = tree.root.findAllByType('Text').find((node: any) => String(node.props.children).includes('Review availability'));
  let control = label?.parent;
  while (control && typeof control.props.onPress !== 'function') control = control.parent;
  return control;
}
it('shows the Agent cover even when the private gallery is empty', () => {
  const agentCoverPhotoUrl = 'https://brokeriq.example/cover.jpg';
  render('BROKER_AGENT', [], { ...item, agentCoverPhotoUrl, detailAccess: 'LOCKED', canEdit: false });
  expect(tree.root.findByType(Image).props.source).toEqual({ uri: agentCoverPhotoUrl });
});
it('shows the read-only availability action while keeping it disabled', () => {
  expect(render('SUB_BROKER_ADMIN', ['inventory:view']).props.disabled).toBe(true);
  expect(router.push).not.toHaveBeenCalled();
});
it.each(['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'])('opens a property review for %s before reconfirming availability', (role) => {
  const control = render(role, ['inventory:view', 'inventory:edit']);
  expect(control).toBeDefined();
  act(() => control.props.onPress());
  expect(router.push).toHaveBeenCalledWith({ pathname: '/inventory-edit', params: { id: 'owned-inventory', makeAvailable: '1' } });
});

it('keeps the compact ledger review action disabled without delegated edit permission', () => {
  const control = render('SUB_BROKER_ADMIN', ['inventory:view'], item, true);
  expect(control.props.disabled).toBe(true);
});
it('preserves the CRM share destination in compact ledger rows', () => {
  render('BROKER_ADMIN', [], item, true);
  const control = tree.root.findAll(
    (node: any) => node.props.accessibilityLabel === 'Share property in CRM Inbox' && typeof node.props.onPress === 'function',
  )[0];
  act(() => control.props.onPress());
  expect(router.push).toHaveBeenCalledWith('/inventory/owned-inventory?share=1');
});
it('keeps compact row selection separate from opening the property', () => {
  (useAuth as jest.Mock).mockReturnValue({ user: { role: 'BROKER_ADMIN' } });
  const onSelect = jest.fn();
  act(() => {
    tree = create(<PropertyCard item={item} compact selected={false} onSelect={onSelect} />);
  });
  const control = tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Property 384' && typeof node.props.onPress === 'function')[0];
  act(() => control.props.onPress());
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(router.push).not.toHaveBeenCalled();
});
