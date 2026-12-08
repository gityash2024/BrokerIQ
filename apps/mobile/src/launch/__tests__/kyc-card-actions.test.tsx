import React from 'react';
import { Pressable } from 'react-native';
import { NativeKycWorkflowActions } from '../kyc-workflow';
import { KycHistory } from '../kyc-history';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
jest.mock('lucide-react-native', () => {
  const entry = (require as unknown as { resolve: (id: string) => string })
    .resolve('lucide-react-native')
    .replace('/dist/esm/lucide-react-native.mjs', '/dist/cjs/lucide-react-native.js');
  return jest.requireActual(entry);
});
const mockMember = { id: 'agent-a', name: 'Agent A', role: 'BROKER_AGENT', kycStatus: 'UNVERIFIED' };
let mockStatus: any, mockHistory: any;
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'reviewer', role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/theme', () => ({ fonts: { semibold: 'Inter_600SemiBold' }, useTheme: () => ({ c: { brand: '#55f', muted: '#888' } }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(async (path: string) => (path.endsWith('/preview') ? { id: 'preview', message: 'Preview', recipients: [] } : {})),
  errorMessage: String,
}));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: (options: any) => ({ data: options.queryKey[0] === 'native-kyc-card-status' ? mockStatus : mockStatus.schedule, refetch: jest.fn() }),
  useInfiniteQuery: () => ({ data: { pages: [mockHistory] }, refetch: jest.fn() }),
}));
jest.mock('@/ui', () => {
  const React = require('react');
  return Object.fromEntries(['Button', 'Input', 'Txt', 'Row', 'Sheet'].map((name) => [name, (props: any) => React.createElement(name, props, props.children)]));
});
jest.mock('../form', () => ({ ChoiceField: (props: any) => require('react').createElement('ChoiceField', props) }));
jest.mock('../kyc-media', () => ({ KycMedia: () => null }));
jest.mock('@/components/request-loader', () => ({ InlineLoader: () => null, LoadingArtwork: () => null }));
let tree: any;
const button = (title: string) =>
  tree.root.findAllByType('Button').find((node: any) => node.props.title === title) ??
  tree.root.findAll((node: any) => node.props.accessibilityLabel === title && typeof node.props.onPress === 'function')[0];
beforeEach(() => {
  mockHistory = { items: [], nextCursor: null };
  mockStatus = {
    reminderNeeded: true,
    lastReminder: null,
    schedule: { enabled: false, frequency: 'WEEKLY', channels: ['IN_APP'], nextRunAt: null, source: 'FIRM', canEdit: true },
  };
  jest.clearAllMocks();
});
afterEach(() => {
  act(() => tree?.unmount());
});
it('hides previous submission controls when there are no previous documents', () => {
  act(() => {
    tree = create(<KycHistory member="agent-a" />);
  });
  expect(tree.root.findAllByType('Button')).toHaveLength(0);
});
it('opens actions inside the selected agent card and previews only that agent', async () => {
  act(() => {
    tree = create(<NativeKycWorkflowActions members={[mockMember, { ...mockMember, id: 'other' }]} member={mockMember} />);
  });
  act(() => button('Send reminder').props.onPress());
  expect(tree.root.findAllByType('Sheet')).toHaveLength(0);
  await act(async () => {
    button('Preview reminders').props.onPress();
  });
  expect(api).toHaveBeenCalledWith(
    '/broker/team/agent-kyc/workflow/preview',
    expect.objectContaining({ body: expect.objectContaining({ memberIds: ['agent-a'] }) }),
  );
});
it('requires confirmation and saves the individual schedule without changing the firm endpoint', async () => {
  act(() => {
    tree = create(<NativeKycWorkflowActions members={[mockMember]} member={mockMember} />);
  });
  act(() => button('Automatic reminder').props.onPress());
  expect(button('Save reminder schedule').props.disabled).toBe(true);
  const confirm = tree.root.findAll(
    (node: any) => node.props.accessibilityLabel === 'I confirm this change applies to this agent only.' && node.props.onPress,
  )[0];
  act(() => confirm.props.onPress());
  await act(async () => button('Save reminder schedule').props.onPress());
  expect(api).toHaveBeenCalledWith('/broker/team/agent-kyc/workflow/schedule/agent-a', expect.objectContaining({ method: 'POST' }));
  expect((api as jest.Mock).mock.calls.some(([path]) => path === '/broker/team/agent-kyc/workflow/schedule')).toBe(false);
});
it('does not offer an ordinary reminder for completed KYC and retains document-request actions', () => {
  mockStatus.reminderNeeded = false;
  act(() => {
    tree = create(<NativeKycWorkflowActions members={[mockMember]} member={{ ...mockMember, kycStatus: 'VERIFIED' }} />);
  });
  expect(button('Send reminder')).toBeUndefined();
  expect(button('Request documents')).toBeDefined();
});
