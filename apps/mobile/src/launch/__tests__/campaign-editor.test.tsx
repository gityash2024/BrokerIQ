import React from 'react';
import { CampaignEditor } from '@/components/campaigns';
const { create, act } = require('react-test-renderer');
let mockParams: any = { id: 'draft' },
  mockUser: any = { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'firm' } };
const mockOwner = { userId: 'admin', scope: 'firm', epoch: 1 };
let mockDraftQuery: any = {},
  mockTemplates: any[] = [];
let mockMutations: any[] = [],
  mockFetch: (p: string, opts?: any) => Promise<any>;
const mockApi = jest.fn((p: string, opts?: any) => mockFetch(p, opts));
jest.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey, enabled }: any) => ({
    isError: false,
    isFetching: false,
    refetch: jest.fn(),
    dataUpdatedAt: Date.now() + 1000,
    data:
      enabled === false
        ? undefined
        : queryKey[0] === 'wa-templates'
          ? mockTemplates
          : queryKey[0] === 'campaign-preview'
            ? { total: 2, withEmail: 2, optedOut: 0, whatsappConnected: true }
            : [],
    ...(enabled !== false && queryKey[0] === 'campaign' && queryKey.includes('edit') ? mockDraftQuery : {}),
  }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({
  api: (path: string, opts?: unknown) => mockApi(path, opts),
  captureAccountContext: () => mockOwner,
  assertAccountContext: jest.fn(),
}));
jest.mock('@/lib/hooks', () => ({
  useDebounced: (v: any) => v,
  useApiMutation: (fn: any) => {
    mockMutations.push(fn);
    return { mutate: () => fn(), isPending: false };
  },
}));
jest.mock('@/lib/navigation', () => ({ goBack: jest.fn() }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd', brand: '#7135eb', surface: '#fff' } }) }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock('lucide-react-native', () => ({
  Ban: () => null,
  Megaphone: () => null,
  Plus: () => null,
  Send: () => null,
  Pause: () => null,
  Play: () => null,
  Pencil: () => null,
  Mail: () => null,
  MessageCircle: () => null,
  Users: () => null,
  ShieldCheck: () => null,
  Check: () => null,
  ArrowUpRight: () => null,
}));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').View }));
jest.mock('@/launch/screen', () => ({ BrokerScreen: require('react-native').View }));
jest.mock('@/lib/i18n', () => ({ tr: (s: string) => s }));
jest.mock('@/ui', () => {
  const { View, Text, TextInput, Pressable } = require('react-native');
  return {
    Row: View,
    Txt: Text,
    Card: View,
    Loader: View,
    ErrorView: View,
    Empty: View,
    Input: TextInput,
    IconBtn: Pressable,
    Segmented: View,
    Badge: ({ label }: any) => <Text>{label}</Text>,
    Sheet: ({ open, children }: any) => (open ? <View>{children}</View> : null),
    Chip: ({ label, ...p }: any) => (
      <Pressable {...p}>
        <Text>{label}</Text>
      </Pressable>
    ),
    Button: ({ title, ...p }: any) => (
      <Pressable {...p}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
const draft = (name: string, updatedAt: string) => ({
  id: 'draft',
  name,
  status: 'DRAFT',
  channel: 'EMAIL',
  segment: {},
  params: [],
  emailSubject: 'Subject',
  emailBody: 'Body',
  updatedAt,
  recipientLimit: 5,
  clientLinkId: null,
});
let tree: any;
beforeEach(() => {
  mockParams = { id: 'draft' };
  mockUser = { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'firm' } };
  mockMutations = [];
  mockTemplates = [];
  mockApi.mockClear();
  mockFetch = async () => ({ id: 'saved' });
  mockDraftQuery = {};
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
const button = (title: string) => tree.root.findAll((n: any) => n.props.title === title)[0];
const chip = (label: string) => tree.root.findAll((n: any) => n.props.label === label || n.props.accessibilityLabel === label)[0];
it('waits for a fresh draft instead of hydrating stale cached data, and keeps the loaded revision for saving', async () => {
  const old = draft('STALE CAMPAIGN', '2026-12-14T00:00:00.000Z'),
    fresh = draft('Current reviewed campaign', '2026-12-14T00:00:10.000Z');
  mockDraftQuery = { data: old, isFetching: true, dataUpdatedAt: Date.now() - 10000 };
  act(() => {
    tree = create(<CampaignEditor />);
  });
  expect(tree.root.findAll((n: any) => n.props.value === 'STALE CAMPAIGN')).toHaveLength(0);
  mockDraftQuery = { data: fresh, isFetching: false, dataUpdatedAt: Date.now() + 1000 };
  act(() => tree.update(<CampaignEditor />));
  expect(tree.root.findAll((n: any) => n.props.value === 'Current reviewed campaign').length).toBeGreaterThan(0);
  act(() => chip('3. Review').props.onPress());
  mockDraftQuery = { data: draft('Another editor changed it', '2026-12-14T00:00:20.000Z'), isFetching: false, dataUpdatedAt: Date.now() + 2000 };
  act(() => tree.update(<CampaignEditor />));
  await act(async () => button('Save draft').props.onPress());
  const save = mockApi.mock.calls.find((c: any[]) => c[1]?.method === 'PATCH');
  expect(save?.[1]).toMatchObject({
    ownerContext: mockOwner,
    body: { name: 'Current reviewed campaign', expectedUpdatedAt: fresh.updatedAt, recipientLimit: 5 },
  });
});
it('renders and submits every approved body-template parameter instead of hardcoding one name parameter', async () => {
  mockParams = {};
  mockTemplates = [{ name: 'two_fields', language: 'en', status: 'APPROVED', body: 'Hello {{1}}, see {{2}}' }];
  act(() => {
    tree = create(<CampaignEditor />);
  });
  act(() => tree.root.findAll((n: any) => n.props.label === 'नाम')[0].props.onChangeText('Template campaign'));
  act(() => chip('2. Message').props.onPress());
  act(() => chip('two_fields (en)').props.onPress());
  act(() => tree.root.findAll((n: any) => n.props.label === '{{1}}')[0].props.onChangeText('{name}'));
  act(() => tree.root.findAll((n: any) => n.props.label === '{{2}}')[0].props.onChangeText('Sector 46'));
  act(() => chip('3. Review').props.onPress());
  await act(async () => button('Save draft').props.onPress());
  const save = mockApi.mock.calls.find((c: any[]) => c[0] === '/broker/campaigns' && c[1]?.method === 'POST');
  expect(save?.[1].body).toMatchObject({ templateName: 'two_fields', params: ['{name}', 'Sector 46'] });
});
