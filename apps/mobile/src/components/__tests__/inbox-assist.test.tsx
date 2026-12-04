jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
import React from 'react';
import { NativeInboxAssist } from '../inbox-assist';
const { act, create } = require('react-test-renderer');
const mockPost = jest.fn(),
  mockAssert = jest.fn(),
  mockOwner = { userId: 'a' },
  mockChange = jest.fn();
let mockResolve: (value: any) => void,
  mockAllowed = true;
jest.mock('@/lib/api', () => ({ post: (...a: any[]) => mockPost(...a), captureAccountContext: () => mockOwner, assertAccountContext: () => mockAssert() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'a', role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ modules: [] }) }));
jest.mock('@brokeriq/shared', () => ({ ...jest.requireActual('@brokeriq/shared'), moduleAllowed: () => mockAllowed, hasDelegatedAccess: () => mockAllowed }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { brand: '#5146e5', danger: '#c00' } }) }));
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  useAudioRecorder: () => mockRecorder,
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  requestRecordingPermissionsAsync: jest.fn(),
}));
const mockRecorder = { stop: jest.fn(), isRecording: false };
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('lucide-react-native', () => ({ Mic: () => null, Square: () => null, Sparkles: () => null, CalendarClock: () => null }));
jest.mock('@/ui', () => {
  const React = require('react');
  const C = (name: string) => (p: any) => React.createElement(name, p, p.children);
  return {
    Button: C('AssistButton'),
    IconBtn: C('AssistIcon'),
    Input: C('AssistInput'),
    Txt: C('AssistText'),
    Row: C('AssistRow'),
    ErrorView: C('AssistError'),
    Sheet: (p: any) => (p.open ? React.createElement('AssistSheet', p, p.children, p.footer) : null),
  };
});
let tree: any;
const props = { id: 'thread-a', text: 'Original draft', onChange: mockChange };
beforeEach(() => {
  jest.clearAllMocks();
  mockAllowed = true;
  mockPost.mockImplementation(
    () =>
      new Promise((resolve) => {
        mockResolve = resolve;
      }),
  );
});
afterEach(() => act(() => tree?.unmount()));
async function open() {
  await act(async () => {
    tree = create(<NativeInboxAssist {...props} />);
  });
  await act(async () => tree.root.findByProps({ title: 'Improve draft' }).props.onPress());
}
const response = { text: 'Improved draft', suggestion: null };
it('keeps AI output editable and applies only on explicit Use', async () => {
  await open();
  await act(async () => mockResolve(response));
  expect(mockChange).not.toHaveBeenCalled();
  expect(tree.root.findByType('AssistInput').props.value).toBe('Improved draft');
  act(() => tree.root.findByProps({ title: 'Use improved draft' }).props.onPress());
  expect(mockChange).toHaveBeenCalledWith('Improved draft');
  expect(mockPost).toHaveBeenCalledTimes(1);
});
it('preserves newer typing when a late AI response arrives', async () => {
  await open();
  await act(async () => tree.update(<NativeInboxAssist {...props} text="Newer typing" />));
  await act(async () => mockResolve(response));
  const apply = tree.root.findByProps({ title: 'Use improved draft' });
  expect(apply.props.disabled).toBe(true);
  act(() => apply.props.onPress());
  expect(mockChange).not.toHaveBeenCalled();
});
it('does not show a result after the preview has been cancelled', async () => {
  await open();
  act(() => tree.root.findByProps({ title: 'Close' }).props.onPress());
  await act(async () => mockResolve(response));
  expect(tree.root.findAllByType('AssistSheet')).toHaveLength(0);
  expect(mockChange).not.toHaveBeenCalled();
});
it('hides all draft tools when module permission is absent', async () => {
  mockAllowed = false;
  await act(async () => {
    tree = create(<NativeInboxAssist {...props} />);
  });
  expect(tree.root.findAllByType('AssistButton')).toHaveLength(0);
  expect(mockPost).not.toHaveBeenCalled();
});
it('checks account scope before making a provider request', async () => {
  mockAssert.mockImplementation(() => {
    throw Error('Account changed');
  });
  await open();
  expect(mockPost).not.toHaveBeenCalled();
  expect(tree.root.findByType('AssistError')).toBeDefined();
  mockAssert.mockReset();
});

it('does not turn an unsupported follow-up summary into a message draft', async () => {
  await act(async () => {
    tree = create(<NativeInboxAssist {...props} leadId="existing-lead" />);
  });
  await act(async () => tree.root.findByProps({ title: 'Smart follow-up' }).props.onPress());
  await act(async () => mockResolve({ text: 'No explicit next action.', suggestion: null }));
  expect(tree.root.findAllByProps({ title: 'Use improved draft' })).toHaveLength(0);
  expect(mockChange).not.toHaveBeenCalled();
});
