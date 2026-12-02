import React from 'react';
import { PanResponder } from 'react-native';
import { api } from '@/lib/api';
import { useNativeInboxFolders } from '@/lib/inbox-folders';
const { act, create } = require('react-test-renderer');
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'owner', role: 'BROKER_ADMIN', organization: { id: 'firm' } } }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(async () => ({ ok: true, moved: 1 })),
  captureAccountContext: () => ({ userId: 'owner', scope: 'owner:firm', epoch: 1 }),
  assertAccountContext: jest.fn(),
  errorMessage: String,
  qs: () => '',
}));
jest.mock('@/lib/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useQuery: (options: any) => ({
    data:
      options.queryKey[0] === 'private-inbox-folders'
        ? { folders: [{ id: 'folder', name: 'Work', color: '#059669', revision: 1, count: 0 }], allCount: 1, unfiledCount: 1 }
        : { chat: null },
  }),
}));
let state: ReturnType<typeof useNativeInboxFolders>, tree: any;
function Harness() {
  state = useNativeInboxFolders({ channel: 'WHATSAPP', conversationIds: ['chat'] });
  return null;
}
beforeEach(() => {
  jest.spyOn(PanResponder, 'create').mockImplementation((handlers: any) => ({ panHandlers: handlers }) as any);
  act(() => {
    tree = create(<Harness />);
  });
  state.registerDrop('folder', { measureInWindow: (callback: any) => callback(0, 10, 120, 36) } as any);
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
it('moves a held chat to the measured folder and releases the parent scroll lock', async () => {
  act(() => state.beginDrag('chat'));
  expect(state.dragging).toBe(true);
  act(() => (state.dragHandlers as any).onPanResponderGrant());
  act(() => (state.dragHandlers as any).onPanResponderMove({ nativeEvent: { pageX: 30, pageY: 20 } }));
  expect(state.hoveredFolder).toBe('folder');
  await act(async () => {
    (state.dragHandlers as any).onPanResponderRelease();
  });
  expect(api).toHaveBeenCalledWith(
    '/messaging/folders/move',
    expect.objectContaining({ body: expect.objectContaining({ conversationIds: ['chat'], folderId: 'folder' }) }),
  );
  expect(state.dragging).toBe(false);
  expect(state.selectedIds).toEqual([]);
});
it('cancels drag without moving a chat and allows selection to be cleared', () => {
  act(() => state.beginDrag('chat'));
  act(() => (state.dragHandlers as any).onPanResponderGrant());
  act(() => (state.dragHandlers as any).onPanResponderTerminate());
  expect(api).not.toHaveBeenCalled();
  expect(state.dragging).toBe(false);
  expect(state.selectedIds).toEqual(['chat']);
  act(() => state.clearSelection());
  expect(state.selectedIds).toEqual([]);
  expect(state.selecting).toBe(false);
});
