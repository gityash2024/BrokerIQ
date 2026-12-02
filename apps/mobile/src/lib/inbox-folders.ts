import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, inboxFolderDropTarget, type InboxFolderScope, type PersonalInboxFolder, type PersonalInboxFolders } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage, qs } from './api';
import { useAuth } from './auth';
import { toast } from './toast';
import { PanResponder, View } from 'react-native';

function useInboxFoldersData({
  scope = 'BROKER',
  channel,
  conversationIds: suppliedIds,
}: {
  scope?: InboxFolderScope;
  channel: string;
  conversationIds?: string[];
}) {
  const { user } = useAuth(),
    qc = useQueryClient();
  const [visibleIds, setConversationIds] = useState<string[]>([]);
  const conversationIds = suppliedIds ?? visibleIds;
  const owner = useMemo(captureAccountContext, [user?.id, user?.role, user?.organization?.id]);
  const [activeFolder, setActiveFolder] = useState(''),
    [selectedIds, setSelectedIds] = useState<string[]>([]),
    [selecting, setSelecting] = useState(false),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    base = scope === 'PERSONAL' ? '/chat/folders' : '/messaging/folders';
  const key = [user?.id, user?.organization?.id, user?.role, scope, channel];
  const enabled = !!user && (scope === 'PERSONAL' || hasDelegatedAccess(user, 'inbox', 'view'));
  const list = useQuery({
    queryKey: ['private-inbox-folders', ...key],
    queryFn: () => api<PersonalInboxFolders>(base + qs({ scope, channel }), { ownerContext: owner }),
    enabled,
    refetchInterval: 20_000,
  });
  const idsKey = [...new Set([...conversationIds, ...selectedIds])].sort().join(',');
  const assignments = useQuery({
    queryKey: ['private-inbox-assignments', ...key, idsKey],
    enabled: enabled && !!idsKey,
    queryFn: async () => {
      const ids = idsKey.split(','),
        result: Record<string, string | null> = {};
      for (let offset = 0; offset < ids.length; offset += 1000)
        Object.assign(
          result,
          (
            await api<{ assignments: Record<string, string | null> }>(base + '/assignments', {
              method: 'POST',
              body: { scope, conversationIds: ids.slice(offset, offset + 1000) },
              ownerContext: owner,
            })
          ).assignments,
        );
      return result;
    },
  });
  useEffect(() => {
    setActiveFolder('');
    setSelectedIds([]);
    setSelecting(false);
  }, [owner.scope, owner.epoch]);
  useEffect(() => {
    setSelectedIds([]);
    setSelecting(false);
  }, [channel, activeFolder]);
  useEffect(() => {
    if (list.data && activeFolder && activeFolder !== 'UNFILED' && !list.data.folders.some((folder) => folder.id === activeFolder)) setActiveFolder('');
  }, [list.data, activeFolder]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['private-inbox-folders'] });
    void qc.invalidateQueries({ queryKey: ['private-inbox-assignments'] });
  };
  const changed = () => {
    refresh();
    void qc.invalidateQueries({ queryKey: ['conversations'] });
    void qc.invalidateQueries({ queryKey: ['chat-threads'] });
  };
  async function mutate<T>(run: () => Promise<T>): Promise<T | undefined> {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      assertAccountContext(owner);
      const result = await run();
      assertAccountContext(owner);
      changed();
      return result;
    } catch (error) {
      toast.error(errorMessage(error));
      refresh();
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function create(name: string, color: string) {
    return mutate(() => api<PersonalInboxFolder>(base, { method: 'POST', body: { name, color }, ownerContext: owner }));
  }
  async function update(folder: PersonalInboxFolder, name: string, color: string) {
    return mutate(() =>
      api<PersonalInboxFolder>(base + '/' + folder.id, { method: 'PATCH', body: { name, color, revision: folder.revision }, ownerContext: owner }),
    );
  }
  async function archive(folder: PersonalInboxFolder) {
    const result = await mutate(() =>
      api<{ ok: boolean }>(base + '/' + folder.id, { method: 'DELETE', body: { revision: folder.revision }, ownerContext: owner }),
    );
    if (result && activeFolder === folder.id) setActiveFolder('');
    return result;
  }
  async function move(ids: string[], folderId: string | null) {
    if (!ids.length) return false;
    if (ids.length > 1000) {
      toast.error('Move up to 1,000 chats at a time.');
      return false;
    }
    const known = assignments.data || {};
    const expectedFolders = Object.fromEntries(ids.filter((id) => Object.prototype.hasOwnProperty.call(known, id)).map((id) => [id, known[id]]));
    const result = await mutate(() =>
      api<{ ok: boolean; moved: number }>(base + '/move', {
        method: 'POST',
        body: { scope, conversationIds: ids, folderId, expectedFolders },
        ownerContext: owner,
      }),
    );
    if (!result) return false;
    setSelectedIds([]);
    setSelecting(false);
    toast.success(`${result.moved} chat${result.moved === 1 ? '' : 's'} organised in your personal Inbox.`);
    return true;
  }
  function toggle(id: string) {
    if (busy) return;
    setSelectedIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : current.length < 1000 ? [...current, id] : current));
  }
  function selectLoaded() {
    const ids = [...new Set([...selectedIds, ...conversationIds])];
    if (ids.length > 1000) {
      toast.error('Select up to 1,000 chats per move.');
      return;
    }
    setSelecting(true);
    setSelectedIds(ids);
  }
  function label(id: string) {
    return list.data?.folders.find((folder) => folder.id === assignments.data?.[id]);
  }
  return {
    list,
    assignments,
    activeFolder,
    setActiveFolder,
    selectedIds,
    selecting,
    setSelecting,
    busy,
    create,
    update,
    archive,
    move,
    toggle,
    selectLoaded,
    label,
    refresh,
    accountKey: owner.scope + owner.epoch,
    setConversationIds,
    selectIds: setSelectedIds,
    clearSelection: () => {
      setSelectedIds([]);
      setSelecting(false);
    },
  };
}

export function useNativeInboxFolders(options: Parameters<typeof useInboxFoldersData>[0]) {
  const state = useInboxFoldersData(options),
    latest = useRef(state);
  latest.current = state;
  const measureGeneration = useRef(0);
  const nodes = useRef(new Map<string, View>()),
    rects = useRef<Record<string, { x: number; y: number; width: number; height: number }>>({});
  const drag = useRef<{ anchor: string; ids: string[] } | null>(null),
    hovered = useRef<string | null>(null),
    panActive = useRef(false);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [dragging, setDragging] = useState(false),
    [hoveredFolder, setHoveredFolder] = useState<string | null>(null);
  function measureTargets() {
    const generation = ++measureGeneration.current;
    nodes.current.forEach((node, key) =>
      node.measureInWindow((x, y, width, height) => {
        if (generation === measureGeneration.current) rects.current[key] = { x, y, width, height };
      }),
    );
  }
  function cancelDrag() {
    drag.current = null;
    hovered.current = null;
    panActive.current = false;
    setDragging(false);
    setHoveredFolder(null);
  }
  const cancel = useRef(cancelDrag);
  cancel.current = cancelDrag;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, gesture) => !!drag.current && Math.abs(gesture.dx) + Math.abs(gesture.dy) > 6,
      onShouldBlockNativeResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        panActive.current = true;
      },
      onPanResponderMove: (event) => {
        const key = inboxFolderDropTarget(rects.current, event.nativeEvent.pageX, event.nativeEvent.pageY);
        if (key !== hovered.current) {
          hovered.current = key;
          setHoveredFolder(key);
        }
      },
      onPanResponderRelease: () => {
        const target = hovered.current,
          ids = drag.current?.ids;
        cancel.current();
        if (target && ids) void latest.current.move(ids, target === 'ALL' || target === 'UNFILED' ? null : target);
      },
      onPanResponderTerminate: () => cancel.current(),
    }),
  ).current;
  useEffect(() => {
    cancel.current();
  }, [options.channel, state.activeFolder, state.accountKey]);
  useEffect(
    () => () => {
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      drag.current = null;
      panActive.current = false;
    },
    [],
  );
  function beginDrag(id: string) {
    if (state.busy) return;
    const ids = [...new Set([...state.selectedIds, id])];
    if (ids.length > 1000) {
      toast.error('Select up to 1,000 chats per move.');
      return;
    }
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
    measureTargets();
    state.selectIds(ids);
    state.setSelecting(true);
    drag.current = { anchor: id, ids };
    hovered.current = null;
    setHoveredFolder(null);
    setDragging(true);
  }
  function endPress() {
    if (releaseTimer.current) clearTimeout(releaseTimer.current);
    releaseTimer.current = setTimeout(() => {
      if (!panActive.current) cancel.current();
    }, 0);
  }
  return {
    ...state,
    clearSelection: () => {
      cancelDrag();
      state.clearSelection();
    },
    dragging,
    hoveredFolder,
    beginDrag,
    endPress,
    dragHandlers: pan.panHandlers,
    measureTargets,
    registerDrop: (key: string, node: View | null) => {
      if (node) nodes.current.set(key, node);
      else {
        nodes.current.delete(key);
        delete rects.current[key];
      }
    },
  };
}
export type NativeInboxFoldersState = ReturnType<typeof useNativeInboxFolders>;
