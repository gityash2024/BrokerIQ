'use client';
import { useState } from 'react';
import { INBOX_FOLDER_COLORS, type PersonalInboxFolder } from '@brokeriq/shared';
import { type InboxFoldersState } from '@/lib/inbox-folders';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FolderCog, FolderPlus, ListChecks, MoveRight, X } from 'lucide-react';

export function InboxFolderBar({ state }: { state: InboxFoldersState }) {
  const [manage, setManage] = useState(false),
    [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState<PersonalInboxFolder | null | undefined>(),
    [removing, setRemoving] = useState<PersonalInboxFolder | null>(null);
  const data = state.list.data;
  function chip(id: string, name: string, count: number, color?: string) {
    return (
      <button
        key={id || 'all'}
        type="button"
        role="tab"
        aria-selected={state.activeFolder === id}
        disabled={state.busy}
        onClick={() => state.setActiveFolder(id)}
        {...state.dropProps(id === 'UNFILED' || !id ? null : id)}
        title="Drop chats here to move them in your personal Inbox"
        className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${state.activeFolder === id ? 'border-brand-500 bg-brand-500/10 text-brand-700' : 'border-line bg-surface text-muted hover:border-brand-200 hover:text-fg'}`}
      >
        <span>
          {color && <span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: color }} />}
          {name}
        </span>
        <span className="tabular-nums">{count}</span>
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="Personal Inbox folders" className="flex gap-1.5 overflow-x-auto pb-1">
        {chip('', 'All chats', data?.allCount || 0)}
        {chip('UNFILED', 'Unfiled', data?.unfiledCount || 0)}
        {data?.folders.map((folder) => chip(folder.id, folder.name, folder.count, folder.color))}
        <button
          type="button"
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-line px-3 text-xs font-semibold text-brand-700 hover:border-brand-300 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/10"
          onClick={() => setEditing(null)}
        >
          <FolderPlus className="size-4" aria-hidden="true" /> New folder
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          disabled={state.busy}
          aria-pressed={state.selecting}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 font-semibold text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50"
          onClick={() => {
            state.setSelecting(!state.selecting);
            if (state.selecting) state.clearSelection();
          }}
        >
          {state.selecting ? <X className="size-4" aria-hidden="true" /> : <ListChecks className="size-4" aria-hidden="true" />}
          {state.selecting ? 'Cancel selection' : 'Select chats'}
        </button>
        <button
          type="button"
          disabled={state.busy}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 font-semibold text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50"
          onClick={() => setManage(true)}
        >
          <FolderCog className="size-4" aria-hidden="true" /> Manage folders
        </button>
        {state.selecting && (
          <>
            <span>{state.selectedIds.length} selected</span>
            <button
              type="button"
              disabled={state.busy}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 font-semibold text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50"
              onClick={state.selectLoaded}
            >
              <ListChecks className="size-4" aria-hidden="true" /> Select loaded chats
            </button>
            <Button size="sm" variant="secondary" disabled={state.busy || !state.selectedIds.length} onClick={() => setMoving(true)}>
              <MoveRight className="size-4" aria-hidden="true" /> Move selected
            </Button>
          </>
        )}
      </div>
      {state.list.error && (
        <p role="alert" className="text-xs text-muted">
          {errorMessage(state.list.error)}{' '}
          <button type="button" className="underline" onClick={state.refresh}>
            Retry folders
          </button>
        </p>
      )}
      <Dialog open={manage} onOpenChange={setManage} title="Your personal Inbox folders">
        <div className="space-y-3">
          <p className="text-xs text-muted">These folders belong only to your account. Chats remain in All chats. Removing a folder never deletes its chats.</p>
          <Button type="button" size="sm" onClick={() => setEditing(null)}>
            Create folder
          </Button>
          {data?.folders.map((folder) => (
            <div key={folder.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
              <span className="min-w-0 break-words text-sm">{folder.name}</span>
              <div className="flex gap-2">
                <Button type="button" size="xs" variant="secondary" onClick={() => setEditing(folder)}>
                  Rename / colour
                </Button>
                <Button type="button" size="xs" variant="ghost" onClick={() => setRemoving(folder)}>
                  Remove folder
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Dialog>
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => !open && setEditing(undefined)}
        title={editing ? 'Edit personal folder' : 'Create personal folder'}
      >
        {editing !== undefined && <FolderEditor key={editing?.id || 'new'} folder={editing} state={state} onDone={() => setEditing(undefined)} />}
      </Dialog>
      <Dialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)} title="Remove personal folder?">
        <p className="mb-4 text-sm">Remove “{removing?.name}”? Its chats stay in All chats and become Unfiled for your account. Other users are unaffected.</p>
        <Button
          type="button"
          loading={state.busy}
          disabled={state.busy}
          onClick={async () => {
            if (removing && (await state.archive(removing))) setRemoving(null);
          }}
        >
          Remove folder only
        </Button>
      </Dialog>
      <Dialog open={moving} onOpenChange={setMoving} title={`Move ${state.selectedIds.length} chats`}>
        <div className="space-y-2">
          <p className="text-xs text-muted">Choose one destination. This changes only your personal folder membership.</p>
          <Button
            type="button"
            variant="secondary"
            disabled={state.busy}
            onClick={async () => {
              if (await state.move(state.selectedIds, null)) setMoving(false);
            }}
          >
            Remove custom folder / Unfiled
          </Button>
          {data?.folders.map((folder) => (
            <Button
              key={folder.id}
              type="button"
              variant="secondary"
              disabled={state.busy}
              onClick={async () => {
                if (await state.move(state.selectedIds, folder.id)) setMoving(false);
              }}
            >
              {folder.name}
            </Button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}
function FolderEditor({ folder, state, onDone }: { folder: PersonalInboxFolder | null; state: InboxFoldersState; onDone: () => void }) {
  const [name, setName] = useState(folder?.name || ''),
    [color, setColor] = useState(folder?.color || INBOX_FOLDER_COLORS[0]);
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const result = folder ? await state.update(folder, name.trim(), color) : await state.create(name.trim(), color);
        if (result) onDone();
      }}
    >
      <label className="block text-sm">
        Folder name
        <input
          required
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-surface p-3"
        />
      </label>
      <div className="flex gap-2" role="group" aria-label="Folder colour">
        {INBOX_FOLDER_COLORS.map((value) => (
          <button
            type="button"
            key={value}
            aria-label={`Folder colour ${value}`}
            aria-pressed={color === value}
            onClick={() => setColor(value)}
            className={`size-10 rounded-full border-4 ${color === value ? 'border-fg' : 'border-transparent'}`}
            style={{ backgroundColor: value }}
          />
        ))}
      </div>
      <Button type="submit" loading={state.busy} disabled={state.busy || !name.trim()}>
        Save personal folder
      </Button>
    </form>
  );
}
