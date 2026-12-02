'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, type InboxFolderScope, type PersonalInboxFolder, type PersonalInboxFolders } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext, errorMessage } from './api';
import { qs } from './utils';
import { useAuth } from './auth';
import { toast } from 'sonner';
export const INBOX_CHAT_DRAG_TYPE = 'application/x-brokeriq-private-chats';

export function useInboxFolders({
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
  }, [owner.scope, owner.revision]);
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
  function rowDragProps(id: string) {
    return {
      draggable: !busy,
      onDragStart: (event: React.DragEvent) => {
        const ids = selectedIds.includes(id) ? selectedIds : [id];
        event.dataTransfer.setData(INBOX_CHAT_DRAG_TYPE, JSON.stringify(ids));
        event.dataTransfer.effectAllowed = 'move';
      },
    };
  }
  function dropProps(folderId: string | null) {
    return {
      onDragOver: (event: React.DragEvent) => {
        if (event.dataTransfer.types.includes(INBOX_CHAT_DRAG_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }
      },
      onDrop: (event: React.DragEvent) => {
        event.preventDefault();
        try {
          const ids = JSON.parse(event.dataTransfer.getData(INBOX_CHAT_DRAG_TYPE));
          if (Array.isArray(ids) && ids.length && ids.length <= 1000 && ids.every((id) => typeof id === 'string')) void move(ids, folderId);
        } catch {
          toast.error('Choose chats from your current Inbox.');
        }
      },
    };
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
    rowDragProps,
    dropProps,
    label,
    refresh,
    accountKey: owner.scope + owner.revision,
    setConversationIds,
    clearSelection: () => {
      setSelectedIds([]);
      setSelecting(false);
    },
  };
}
export type InboxFoldersState = ReturnType<typeof useInboxFolders>;
