jest.mock('@/components/native-backdrop', () => ({ NativeBackdrop: () => null }));
import React from 'react';
import { router } from 'expo-router';
import LeadDetail from '../../../app/lead/[id]';
import { LeadContactActions } from '@/components/lead-contact-actions';
import { openLeadInbox } from '@/lib/inbox-composer';
import { defaultModulePolicies, LEAD_STAGE_LABELS, type LeadStage } from '@brokeriq/shared';

const { act, create } = require('react-test-renderer');
const mockPolicies = defaultModulePolicies();
let mockLead: any;
let mockUser: any;
const mockMutate = jest.fn();
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 'lead-id' }) }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: mockLead, refetch: jest.fn() }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser, isBrokerAdmin: mockUser.role === 'BROKER_ADMIN' }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ modules: mockPolicies }), useFlag: () => false }));
jest.mock('@/lib/hooks', () => ({ useApiMutation: () => ({ mutate: mockMutate, isPending: false }), showError: jest.fn() }));
jest.mock('@/lib/api', () => ({ api: jest.fn(), post: jest.fn(), patch: jest.fn(), del: jest.fn() }));
jest.mock('@/lib/inbox-composer', () => ({ openLeadInbox: jest.fn() }));
jest.mock('@/lib/push', () => ({ reconcileLocalReminders: jest.fn() }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { bg: '#fff', fg: '#000', brand: '#44f' } }) }));
jest.mock('@/launch/drafts', () => ({ submitTask: jest.fn() }));
jest.mock('@/components/crm', () => ({
  SourceBadge: () => null,
  TempBadge: () => null,
  StageBadge: () => null,
  useAssignees: () => ({ data: { members: [] } }),
}));
jest.mock('@/components/visit-properties', () => ({
  VisitItinerary: () => null,
  VisitShortlist: ({ canEdit }: { canEdit: boolean }) =>
    require('react').createElement(require('react-native').View, { accessibilityLabel: canEdit ? 'Editable shortlist' : 'Read-only shortlist' }),
}));
jest.mock('@/components/date-time-field', () => ({ DateTimeField: () => null }));
jest.mock('@/components/notification-bell', () => ({ NotificationBell: () => null }));
jest.mock('@/components/listing', () => ({ ListingRow: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: require('react-native').View },
  FadeIn: {},
  FadeInDown: { delay: () => ({}) },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('@/ui', () => {
  const { View, Text, Pressable, TextInput } = require('react-native');
  return {
    Txt: Text,
    Row: View,
    Card: View,
    Avatar: () => null,
    Badge: () => null,
    Chip: () => null,
    ErrorView: () => null,
    Loader: () => null,
    Input: TextInput,
    IconBtn: Pressable,
    PressableScale: Pressable,
    Segmented: () => null,
    Sheet: ({ open, children, title }: any) => (open ? <View accessibilityLabel={title}>{children}</View> : null),
    Button: ({ title, children, ...props }: any) => (
      <Pressable {...props} accessibilityLabel={title || props.accessibilityLabel}>
        <Text>{title}</Text>
        {children}
      </Pressable>
    ),
  };
});

let tree: any;
const allButtons = (root = tree.root) => root.findAll((node: any) => typeof node.props.onPress === 'function' && typeof node.type !== 'string');
const button = (name: string) => allButtons().find((node: any) => node.props.accessibilityLabel === name);
const stageButton = (name: string) =>
  allButtons(tree.root.findByProps({ accessibilityLabel: 'Lead stage' })).find((node: any) => node.props.accessibilityLabel === name);
const openStage = () => act(() => button(`Stage · ${LEAD_STAGE_LABELS[mockLead.stage as LeadStage]}`).props.onPress());
const render = () =>
  act(() => {
    tree = create(<LeadDetail />);
  });
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'broker-id', role: 'BROKER_ADMIN', organization: { id: 'org-id' } };
  mockLead = { id: 'lead-id', name: 'Lead', phone: '+919999999999', stage: 'CONTACTED', visits: [], followUps: [], activities: [] };
});
afterEach(() => act(() => tree?.unmount()));

it('opens the native stage sheet, retains stage action order and opens follow-up and the correct photo page without changing stage', () => {
  render();
  openStage();
  const labels = [
    ...new Set(
      allButtons(tree.root.findByProps({ accessibilityLabel: 'Lead stage' }))
        .map((node: any) => node.props.accessibilityLabel)
        .filter(Boolean),
    ),
  ];
  expect(labels.slice(labels.indexOf('Contacted'), labels.indexOf('Site visit') + 1)).toEqual([
    'Contacted',
    'Follow-up',
    'Schedule follow-up',
    'Interested',
    'Not interested',
    'Photos shared',
    'Share photos',
    'Site visit',
  ]);
  expect(button('Shortlisted')).toBeDefined();
  act(() => button('Share photos').props.onPress());
  expect(router.push).toHaveBeenCalledWith({ pathname: '/lead-share-photos', params: { id: 'lead-id' } });
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Lead stage' })).toHaveLength(0);
  openStage();
  act(() => stageButton('Follow-up').props.onPress());
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Lead stage' })).toHaveLength(0);
  expect(tree.root.findAll((node: any) => node.props.title === 'Follow-up schedule करें' && node.props.open === true)).toHaveLength(1);
  expect(mockMutate).not.toHaveBeenCalled();
});

it('keeps Share photos and Shortlisted visible before and after a completed visit', () => {
  mockLead.visits = [{ status: 'SCHEDULED' }];
  render();
  openStage();
  expect(button('Shortlisted')).toBeDefined();
  mockLead = { ...mockLead, visits: [{ status: 'COMPLETED' }] };
  act(() => tree.update(<LeadDetail />));
  expect(button('Share photos')).toBeDefined();
  act(() => button('Shortlisted').props.onPress());
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Editable shortlist' }).length).toBeGreaterThan(0);
  expect(mockMutate).not.toHaveBeenCalled();
});

it('retains legacy Shortlisted selection and applies delegated create and inbox permissions', () => {
  mockLead.stage = 'SHORTLISTED';
  render();
  openStage();
  expect(button('Shortlisted')).toBeDefined();
  act(() => tree.unmount());
  mockLead.stage = 'CONTACTED';
  mockUser = { ...mockUser, role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['leads:view', 'leads:edit'] };
  render();
  openStage();
  expect(button('Share photos')).toBeDefined();
  const restrictedStages = tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Follow-up' && node.props.accessibilityState?.disabled === true);
  expect(restrictedStages.length).toBeGreaterThan(0);
  expect(restrictedStages.every((node: any) => node.props.onPress === undefined)).toBe(true);
  expect(tree.root.findAll((node: any) => node.props.title === 'Share photos').every((node: any) => node.props.access === false)).toBe(true);
  expect(mockMutate).not.toHaveBeenCalled();
});

it.each([
  ['WhatsApp', undefined],
  ['SMS', 'SMS'],
  ['Email', 'EMAIL'],
] as const)('dismisses the parent actions sheet before opening %s', (label, channel) => {
  const close = jest.fn();
  act(() => {
    tree = create(<LeadContactActions lead={{ ...mockLead, email: 'lead@example.test' }} onOpen={close} />);
  });
  act(() => tree.root.findByProps({ label }).props.onPress());
  expect(close).toHaveBeenCalledTimes(1);
  expect(openLeadInbox).toHaveBeenCalledWith(...(channel ? ['lead-id', undefined, channel] : ['lead-id']));
  expect(close.mock.invocationCallOrder[0]).toBeLessThan((openLeadInbox as jest.Mock).mock.invocationCallOrder[0]);
  expect(mockMutate).not.toHaveBeenCalled();
});
