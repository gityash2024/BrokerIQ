import React from 'react';
import { Pressable, ScrollView, Text, StyleSheet } from 'react-native';
import { InboxMessageMedia, inboxMediaSource, inboxMessageBody } from '../inbox-message-media';
import { InboxQuickReplies, INBOX_QUICK_REPLIES } from '../inbox-quick-replies';
const { act, create } = require('react-test-renderer');

jest.mock('lucide-react-native', () => Object.fromEntries(['FileText', 'Music2', 'Play', 'RefreshCw', 'Download'].map((name) => [name, () => null])));
jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement('ExpoImage', props) }));
jest.mock('expo-audio', () => ({ useAudioPlayer: () => ({}), useAudioPlayerStatus: () => ({}) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: (callback: any) => require('react').useEffect(callback, [callback]) }));
jest.mock('@/lib/api', () => ({
  API_URL: 'https://api.brokeriq.test/api',
  authStore: { get: () => ({ accessToken: 'local-test-token' }) },
  captureAccountContext: () => ({ scope: 'org-a' }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'broker-a', role: 'BROKER_ADMIN', organization: { id: 'org-a' } } }) }));
jest.mock('@/lib/theme', () => ({ fonts: { body: 'Montserrat' }, useTheme: () => ({ c: { fg: '#191332', line: '#D6D0E8' } }) }));
jest.mock('@/ui', () => ({
  Sheet: (props: any) => (props.open ? require('react').createElement('Sheet', props, props.children) : null),
  Txt: (props: any) => require('react').createElement(require('react-native').Text, props, props.children),
  PressableScale: (props: any) => require('react').createElement(require('react-native').Pressable, props, props.children),
}));
let tree: any;
afterEach(() => act(() => tree?.unmount()));

it('keeps quick reply text visible and tappable in a shrinking keyboard layout', () => {
  const select = jest.fn();
  act(() => {
    tree = create(<InboxQuickReplies onSelect={select} />);
  });
  const rail = tree.root.findByType(ScrollView);
  expect(StyleSheet.flatten(rail.props.style)).toMatchObject({ flexShrink: 0, minHeight: 52 });
  expect(StyleSheet.flatten(rail.props.style).maxHeight).toBeUndefined();
  expect(rail.props.keyboardShouldPersistTaps).toBe('always');
  const replies = INBOX_QUICK_REPLIES.map((reply) => tree.root.findByProps({ accessibilityLabel: reply }));
  expect(replies).toHaveLength(INBOX_QUICK_REPLIES.length);
  for (const [index, reply] of replies.entries()) {
    expect(StyleSheet.flatten(reply.props.style)).toMatchObject({ minHeight: 44, flexShrink: 0 });
    const text = reply.findByType(Text);
    expect(text.props.children).toBe(INBOX_QUICK_REPLIES[index]);
    expect(StyleSheet.flatten(text.props.style).lineHeight).toBe(18);
    act(() => reply.props.onPress());
    expect(select).toHaveBeenLastCalledWith(INBOX_QUICK_REPLIES[index]);
  }
});
it('renders private images inline, keeps credentials in headers and enlarges on tap', () => {
  act(() => {
    tree = create(<InboxMessageMedia uri="/media/f/whatsappattachment/org/photo" type="IMAGE" outgoing={false} onOpen={jest.fn()} />);
  });
  const image = tree.root.findByType('ExpoImage');
  expect(image.props.source).toEqual({
    uri: 'https://api.brokeriq.test/api/media/f/whatsappattachment/org/photo',
    headers: { Authorization: 'Bearer local-test-token' },
  });
  expect(image.props.cachePolicy).toBe('none');
  expect(image.props.source.uri).not.toContain('token');
  act(() => tree.root.findByProps({ accessibilityLabel: 'View image attachment' }).props.onPress());
  expect(tree.root.findAllByType('ExpoImage')).toHaveLength(2);
});
it('offers retry and the existing attachment opener when a preview fails', () => {
  const open = jest.fn();
  act(() => {
    tree = create(<InboxMessageMedia uri="/media/f/chat/org/photo" type="IMAGE" outgoing={false} onOpen={open} />);
  });
  act(() => tree.root.findByType('ExpoImage').props.onError());
  expect(tree.root.findAllByType('ExpoImage')).toHaveLength(0);
  act(() => tree.root.findByProps({ accessibilityLabel: 'Open image attachment' }).props.onPress());
  expect(open).toHaveBeenCalledTimes(1);
  act(() => tree.root.findByProps({ accessibilityLabel: 'Retry image preview' }).props.onPress());
  expect(tree.root.findAllByType('ExpoImage')).toHaveLength(1);
});
it('never attaches bearer headers to provider URLs and opens documents in the chat before save/share', () => {
  expect(inboxMediaSource('https://provider.test/image.jpg', 'secret')).toEqual({ uri: 'https://provider.test/image.jpg' });
  expect(inboxMediaSource('/media/f/chat/org/photo')).toBeNull();
  expect(inboxMediaSource('javascript:alert(1)', 'secret')).toBeNull();
  const open = jest.fn();
  act(() => {
    tree = create(<InboxMessageMedia uri="https://provider.test/file.pdf" type="DOCUMENT" outgoing onOpen={open} />);
  });
  act(() => tree.root.findByProps({ accessibilityLabel: 'Document attachment' }).props.onPress());
  expect(open).not.toHaveBeenCalled();
  expect(tree.root.findAllByType('Sheet')).toHaveLength(1);
  act(() => tree.root.findByProps({ accessibilityLabel: 'Save or share attachment' }).props.onPress());
  expect(open).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByType('ExpoImage')).toHaveLength(0);
});
it('suppresses media placeholders while preserving actual captions and text-only messages', () => {
  expect(inboxMessageBody('[image]', 'IMAGE', true)).toBeNull();
  expect(inboxMessageBody(null, 'IMAGE', true)).toBeNull();
  expect(inboxMessageBody('Property photo', 'IMAGE', true)).toBe('Property photo');
  expect(inboxMessageBody('Hello', 'TEXT', false)).toBe('Hello');
});
