import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { INBOX_FOLDER_COLORS, type PersonalInboxFolder } from '@brokeriq/shared';
import { useTheme } from '@/lib/theme';
import { errorMessage } from '@/lib/api';
import type { NativeInboxFoldersState } from '@/lib/inbox-folders';
import { Button, Input, Row, Sheet, Txt } from '@/ui';

export function NativeInboxFolderBar({ state }: { state: NativeInboxFoldersState }) {
  const { c } = useTheme();
  const [manage, setManage] = useState(false),
    [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState<PersonalInboxFolder | null | undefined>(),
    [removing, setRemoving] = useState<PersonalInboxFolder | null>(null);
  const data = state.list.data;
  function chip(id: string, label: string, count: number, color?: string) {
    const key = id || 'ALL',
      active = state.activeFolder === id,
      hovered = state.hoveredFolder === key;
    return (
      <View key={key} ref={(node) => state.registerDrop(key, node)} onLayout={state.measureTargets} collapsable={false}>
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel={`${label}, ${count} chats`}
          accessibilityState={{ selected: active }}
          disabled={state.busy}
          onPress={() => state.setActiveFolder(id)}
          style={{
            flexDirection: 'row',
            gap: 5,
            alignItems: 'center',
            minHeight: 36,
            borderWidth: hovered ? 2 : 1,
            borderColor: hovered || active ? c.brand : c.line,
            backgroundColor: active || hovered ? c.surface2 : c.surface,
            paddingHorizontal: 11,
            borderRadius: 14,
          }}
        >
          {!!color && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />}
          <Txt v="caption" style={{ fontWeight: active ? '800' : '500' }}>
            {label} {count}
          </Txt>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ gap: 5 }}>
      <Row gap={6}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          onScroll={state.measureTargets}
          scrollEventThrottle={80}
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 6 }}
          keyboardShouldPersistTaps="handled"
        >
          {chip('', 'All chats', data?.allCount || 0)}
          {chip('UNFILED', 'Unfiled', data?.unfiledCount || 0)}
          {data?.folders.map((folder) => chip(folder.id, folder.name, folder.count, folder.color))}
          <Pressable
            accessibilityRole="button"
            onPress={() => setEditing(null)}
            style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: c.line, borderRadius: 14, paddingHorizontal: 12, justifyContent: 'center' }}
          >
            <Txt v="caption">+ Folder</Txt>
          </Pressable>
        </ScrollView>
        <Button
          size="sm"
          variant="ghost"
          title={state.selecting ? 'Cancel' : 'Select'}
          disabled={state.busy}
          onPress={() => (state.selecting ? state.clearSelection() : state.setSelecting(true))}
        />
        <Button size="sm" variant="ghost" title="⋯" accessibilityLabel="Manage personal Inbox folders" onPress={() => setManage(true)} />
      </Row>
      {state.selecting && (
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          <Txt v="caption">{state.selectedIds.length} selected</Txt>
          <Button size="sm" variant="ghost" title="Select loaded" disabled={state.busy} onPress={state.selectLoaded} />
          <Button size="sm" variant="secondary" title="Move selected" disabled={state.busy || !state.selectedIds.length} onPress={() => setMoving(true)} />
        </Row>
      )}
      {state.dragging && (
        <Txt v="caption" color="muted">
          Drag to a visible folder above, or release and use Move selected.
        </Txt>
      )}
      {!!state.list.error && (
        <>
          <Txt v="caption" color="danger">
            {errorMessage(state.list.error)}
          </Txt>
          <Button size="sm" variant="ghost" title="Retry folders" onPress={state.refresh} />
        </>
      )}
      <Sheet open={manage} onClose={() => setManage(false)} title="Your personal Inbox folders">
        <Txt v="caption" color="muted">
          Only your account uses these folders. All chats remain available. Removing a folder never deletes conversations.
        </Txt>
        <Button size="sm" title="Create folder" onPress={() => setEditing(null)} />
        {data?.folders.map((folder) => (
          <View key={folder.id} style={{ gap: 6, paddingVertical: 8 }}>
            <Txt v="bodyStrong">{folder.name}</Txt>
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              <Button size="sm" variant="secondary" title="Rename / colour" onPress={() => setEditing(folder)} />
              <Button size="sm" variant="ghost" title="Remove folder" onPress={() => setRemoving(folder)} />
            </Row>
          </View>
        ))}
      </Sheet>
      <Sheet open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing ? 'Edit personal folder' : 'Create personal folder'}>
        {editing !== undefined && <FolderEditor key={editing?.id || 'new'} state={state} folder={editing} onDone={() => setEditing(undefined)} />}
      </Sheet>
      <Sheet open={!!removing} onClose={() => setRemoving(null)} title="Remove personal folder?">
        <Txt>Remove “{removing?.name}”? Chats stay in All chats and become Unfiled for you. Other users are unaffected.</Txt>
        <Button
          title="Remove folder only"
          loading={state.busy}
          disabled={state.busy}
          onPress={async () => {
            if (removing && (await state.archive(removing))) setRemoving(null);
          }}
        />
      </Sheet>
      <Sheet open={moving} onClose={() => setMoving(false)} title={`Move ${state.selectedIds.length} chats`}>
        <Txt v="caption" color="muted">
          Choose one destination for your personal folder membership.
        </Txt>
        <Button
          title="Remove custom folder / Unfiled"
          variant="secondary"
          disabled={state.busy}
          onPress={async () => {
            if (await state.move(state.selectedIds, null)) setMoving(false);
          }}
        />
        {data?.folders.map((folder) => (
          <Button
            key={folder.id}
            title={folder.name}
            variant="secondary"
            disabled={state.busy}
            onPress={async () => {
              if (await state.move(state.selectedIds, folder.id)) setMoving(false);
            }}
          />
        ))}
      </Sheet>
    </View>
  );
}
function FolderEditor({ folder, state, onDone }: { folder: PersonalInboxFolder | null; state: NativeInboxFoldersState; onDone: () => void }) {
  const { c } = useTheme();
  const [name, setName] = useState(folder?.name || ''),
    [color, setColor] = useState(folder?.color || INBOX_FOLDER_COLORS[0]);
  async function save() {
    const result = folder ? await state.update(folder, name.trim(), color) : await state.create(name.trim(), color);
    if (result) onDone();
  }
  return (
    <View style={{ gap: 14 }}>
      <Input label="Folder name" value={name} onChangeText={setName} maxLength={40} editable={!state.busy} />
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        {INBOX_FOLDER_COLORS.map((value) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={`Folder colour ${value}`}
            accessibilityState={{ selected: color === value }}
            onPress={() => setColor(value)}
            style={{ width: 40, height: 40, borderRadius: 14, borderWidth: 4, borderColor: color === value ? c.fg : 'transparent', backgroundColor: value }}
          />
        ))}
      </Row>
      <Button title="Save personal folder" loading={state.busy} disabled={state.busy || !name.trim()} onPress={() => void save()} />
    </View>
  );
}
