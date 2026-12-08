import React from 'react';
import { AppState } from 'react-native';
import { InboxAttachmentPlayer, inboxPlaybackTime, prepareInboxPlayback } from '../inbox-attachment-players';
const { act, create } = require('react-test-renderer');

let mockToken = 'token-before-refresh';
let mockStatus: any;
const mockApi = jest.fn(),
  mockAssert = jest.fn();
const mockAudio = { replace: jest.fn(), play: jest.fn(), pause: jest.fn(), seekTo: jest.fn().mockResolvedValue(undefined) };
const mockVideo = {
  replaceAsync: jest.fn().mockResolvedValue(undefined),
  play: jest.fn(),
  pause: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
jest.mock('@/lib/api', () => ({
  API_URL: 'https://api.brokeriq.test/api',
  api: (...args: any[]) => mockApi(...args),
  authStore: { get: () => ({ accessToken: mockToken }) },
  captureAccountContext: () => ({ scope: 'org-a', userId: 'broker-a', epoch: 1 }),
  assertAccountContext: (...args: any[]) => mockAssert(...args),
  errorMessage: (reason: any) => reason.message,
}));
jest.mock('expo-audio', () => ({ useAudioPlayer: () => mockAudio, useAudioPlayerStatus: () => mockStatus }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockVideo, VideoView: (props: any) => require('react').createElement('NativeVideo', props) }));
jest.mock('expo-router', () => ({ useFocusEffect: (callback: any) => require('react').useEffect(callback, [callback]) }));
jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement('PreviewImage', props) }));
jest.mock('lucide-react-native', () =>
  Object.fromEntries(
    ['ChevronLeft', 'ChevronRight', 'FileText', 'Pause', 'Play', 'RefreshCw', 'RotateCcw', 'RotateCw', 'Download'].map((name) => [name, () => null]),
  ),
);
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { fg: '#191332', line: '#D6D0E8' } }) }));
jest.mock('@/ui', () => ({
  Sheet: (props: any) => (props.open ? require('react').createElement('Sheet', props, props.children) : null),
  Txt: (props: any) => require('react').createElement(require('react-native').Text, props, props.children),
}));
let tree: any;
beforeEach(() => {
  jest.clearAllMocks();
  mockToken = 'token-before-refresh';
  mockStatus = { playing: false, isLoaded: true, currentTime: 3, duration: 20, error: null, isBuffering: false };
  mockApi.mockResolvedValue({ contentType: 'audio/ogg', bytes: 100 });
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});
async function press(label: string) {
  await act(async () => {
    await tree.root.findByProps({ accessibilityLabel: label }).props.onPress();
  });
}
const privateUri = '/media/f/scan/org-a/202612/opaque';
function render(type: string, onOpen = jest.fn()) {
  act(() => {
    tree = create(<InboxAttachmentPlayer uri={privateUri} type={type} outgoing={false} onOpen={onOpen} />);
  });
  return onOpen;
}

it('refreshes access through authenticated metadata and passes the latest token only in the native header', async () => {
  mockApi.mockImplementation(async () => {
    mockToken = 'token-after-refresh';
    return { contentType: 'audio/ogg', bytes: 100 };
  });
  const source = await prepareInboxPlayback(privateUri);
  expect(mockApi).toHaveBeenCalledWith(privateUri + '?render=info', { ownerContext: { scope: 'org-a', userId: 'broker-a', epoch: 1 } });
  expect(source).toEqual({ uri: 'https://api.brokeriq.test/api' + privateUri, headers: { Authorization: 'Bearer token-after-refresh' } });
  expect(source.uri).not.toContain('token');
  expect(mockAssert).toHaveBeenCalled();
  mockApi.mockClear();
  await expect(prepareInboxPlayback('https://provider.test/voice.ogg')).resolves.toEqual({ uri: 'https://provider.test/voice.ogg' });
  await expect(prepareInboxPlayback('https://other.test/api/media/f/scan/org-a/202612/voice')).resolves.toEqual({
    uri: 'https://other.test/api/media/f/scan/org-a/202612/voice',
  });
  expect(mockApi).not.toHaveBeenCalled();
  await expect(prepareInboxPlayback('javascript:alert(1)')).rejects.toThrow('not supported');
});
it('retains authenticated playback for outgoing WhatsApp and existing chat attachments', async () => {
  for (const bucket of ['whatsappattachment', 'chat']) {
    const uri = `/media/f/${bucket}/org-a/202612/outgoing-voice`;
    await expect(prepareInboxPlayback(uri)).resolves.toEqual({
      uri: 'https://api.brokeriq.test/api' + uri,
      headers: { Authorization: 'Bearer token-before-refresh' },
    });
    expect(mockApi).toHaveBeenCalledWith(uri + '?render=info', expect.anything());
    await expect(prepareInboxPlayback(uri, true)).resolves.toEqual({
      uri: 'https://api.brokeriq.test/api' + uri + '?render=playback',
      headers: { Authorization: 'Bearer token-before-refresh' },
    });
  }
});
it('plays voice notes inline, provides seek/pause and stops on leaving the chat', async () => {
  const open = render('AUDIO');
  await press('Play audio attachment');
  expect(mockAudio.replace).toHaveBeenCalledWith(expect.objectContaining({ headers: { Authorization: 'Bearer token-before-refresh' } }));
  expect(mockAudio.play).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
  await press('Audio forward 10 seconds');
  expect(mockAudio.seekTo).toHaveBeenLastCalledWith(13);
  mockStatus.playing = true;
  act(() => tree.update(<InboxAttachmentPlayer uri={privateUri} type="AUDIO" outgoing={false} onOpen={open} />));
  await press('Pause audio attachment');
  expect(mockAudio.pause).toHaveBeenCalled();
  act(() => tree.unmount());
  tree = null;
  expect(mockAudio.pause.mock.calls.length).toBeGreaterThanOrEqual(2);
});
it('retains retry without opening a browser when authentication fails', async () => {
  mockApi.mockRejectedValueOnce(new Error('Connection interrupted'));
  const open = render('AUDIO');
  await press('Play audio attachment');
  expect(mockAudio.play).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  await press('Retry audio attachment');
  expect(mockAudio.play).toHaveBeenCalledTimes(1);
});
it('retries a native codec error through authenticated compatibility playback', async () => {
  mockStatus.error = 'Decoder does not support this format';
  const open = render('AUDIO');
  await press('Retry audio attachment');
  expect(mockAudio.replace).toHaveBeenCalledWith({
    uri: 'https://api.brokeriq.test/api' + privateUri + '?render=playback',
    headers: { Authorization: 'Bearer token-before-refresh' },
  });
  expect(open).not.toHaveBeenCalled();
});
it('does not start pending audio after unmount', async () => {
  let resolve: any;
  mockApi.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  render('AUDIO');
  let pending: any;
  act(() => {
    pending = tree.root.findByProps({ accessibilityLabel: 'Play audio attachment' }).props.onPress();
  });
  act(() => tree.unmount());
  tree = null;
  await act(async () => {
    resolve({ contentType: 'audio/ogg', bytes: 100 });
    await pending;
  });
  expect(mockAudio.play).not.toHaveBeenCalled();
});
it('renders an authenticated native inline video with play/seek/fullscreen controls', async () => {
  const open = render('VIDEO');
  await press('Play video attachment');
  expect(mockVideo.replaceAsync).toHaveBeenCalledWith({
    uri: 'https://api.brokeriq.test/api' + privateUri,
    headers: { Authorization: 'Bearer token-before-refresh' },
    useCaching: false,
  });
  const video = tree.root.findByType('NativeVideo');
  expect(video.props.nativeControls).toBe(true);
  expect(video.props.fullscreenOptions).toEqual({ enable: true });
  expect(mockVideo.play).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
});
it('renders PDF pages inside the existing sheet, supports paging and keeps save/share', async () => {
  mockApi.mockImplementation(async (path: string) =>
    path.includes('render=info')
      ? { contentType: 'application/pdf', bytes: 700 }
      : { contentType: 'image/png', data: 'cGFnZQ==', page: path.includes('page=2') ? 2 : 1, pages: 2 },
  );
  const open = render('DOCUMENT');
  await press('Document attachment');
  expect(tree.root.findByType('PreviewImage').props.source.uri).toBe('data:image/png;base64,cGFnZQ==');
  await press('Next document page');
  expect(mockApi).toHaveBeenCalledWith(privateUri + '?render=page&page=2', expect.anything());
  expect(open).not.toHaveBeenCalled();
  await press('Save or share attachment');
  expect(open).toHaveBeenCalledTimes(1);
  act(() => tree.root.findByType('Sheet').props.onClose());
  expect(tree.root.findAllByType('PreviewImage')).toHaveLength(0);
});
it('keeps text content literal instead of executing it as HTML', async () => {
  mockApi.mockImplementation(async (path: string) =>
    path.includes('render=info')
      ? { contentType: 'text/plain', bytes: 8 }
      : { bytes: Uint8Array.from([60, 115, 99, 114, 105, 112, 116, 62]), contentType: 'text/plain' },
  );
  render('DOCUMENT');
  await press('Document attachment');
  expect(tree.root.findAllByProps({ children: '<script>' }).length).toBeGreaterThan(0);
});
it('previews private Word documents as literal text inside the chat and retains the original save action', async () => {
  mockApi.mockImplementation(async (path: string) =>
    path.includes('render=info')
      ? { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: 900 }
      : { text: '<script>Literal Word content</script>' },
  );
  const open = render('DOCUMENT');
  await press('Document attachment');
  expect(mockApi).toHaveBeenCalledWith(privateUri + '?render=text', expect.anything());
  expect(tree.root.findAllByProps({ children: '<script>Literal Word content</script>' }).length).toBeGreaterThan(0);
  expect(open).not.toHaveBeenCalled();
  await press('Save or share attachment');
  expect(open).toHaveBeenCalledTimes(1);
});
it('formats unloaded and invalid playback times safely', () => {
  expect(inboxPlaybackTime(NaN)).toBe('0:00');
  expect(inboxPlaybackTime(-4)).toBe('0:00');
  expect(inboxPlaybackTime(74.8)).toBe('1:14');
});
