import React from 'react';
import { useFormDraft } from '../use-form-draft';
const { act, create } = require('react-test-renderer');
let mockScope = { userId: 'agent-a', scope: 'firm-a', epoch: 1 };
const mockRows = new Map<string, any>();
let mockReadError = false,
  tree: any,
  current: ReturnType<typeof useFormDraft<{ notes: string }>>;
const mockReads = jest.fn(async (owner: any, name: string) => {
  if (mockReadError) throw new Error('Storage unavailable');
  return mockRows.get(owner.scope + name) ?? null;
});
const mockCompare = jest.fn(async (owner: any, name: string, expected: any, next: any) => {
  const key = owner.scope + name;
  if (JSON.stringify(mockRows.get(key) ?? null) !== JSON.stringify(expected)) return false;
  mockRows.set(key, next);
  return true;
});
jest.mock('../api', () => ({
  captureAccountContext: () => ({ ...mockScope }),
  assertAccountContext: (owner: any) => {
    if (owner.scope !== mockScope.scope || owner.epoch !== mockScope.epoch) throw new Error('Account permissions changed. Reopen this screen.');
  },
  errorMessage: (e: any) => e.message,
}));
jest.mock('../form-draft-store', () => ({
  readFormDraft: (...args: any[]) => mockReads(...(args as [any, string])),
  compareFormDraft: (...args: any[]) => mockCompare(...(args as [any, string, any, any])),
}));
const restore = jest.fn();
function Form({ notes = '', revision = 'r1', dirty = false, name = 'deal:a' }: { notes?: string; revision?: string; dirty?: boolean; name?: string }) {
  current = useFormDraft(name, { notes }, dirty, revision, restore);
  return null;
}
async function render(props = {}) {
  await act(async () => {
    if (tree) tree.update(<Form {...props} />);
    else tree = create(<Form {...props} />);
  });
}
async function tick() {
  await act(async () => {
    jest.advanceTimersByTime(300);
    await Promise.resolve();
  });
}
beforeEach(() => {
  jest.useFakeTimers();
  mockRows.clear();
  mockReadError = false;
  mockScope = { userId: 'agent-a', scope: 'firm-a', epoch: 1 };
  jest.clearAllMocks();
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.useRealTimers();
});
it('persists only dirty local values and restores explicitly without submitting a financial action', async () => {
  await render();
  await tick();
  expect(mockCompare).not.toHaveBeenCalled();
  await render({ notes: 'Preserve this', dirty: true });
  await tick();
  expect(mockRows.get('firm-adeal:a').value).toEqual({ notes: 'Preserve this' });
  await act(async () => tree.unmount());
  tree = null;
  await render();
  expect(current.savedDraft?.value.notes).toBe('Preserve this');
  expect(restore).not.toHaveBeenCalled();
  act(() => current.restore());
  expect(restore).toHaveBeenCalledWith({ notes: 'Preserve this' });
});
it('keeps an existing recovery draft intact until Restore or Discard is chosen', async () => {
  const row = { version: 1, value: { notes: 'Earlier notes' }, baseRevision: 'r1', updatedAt: 1 };
  mockRows.set('firm-adeal:a', row);
  await render({ notes: 'New typing', dirty: true });
  await tick();
  expect(mockCompare).not.toHaveBeenCalled();
  expect(mockRows.get('firm-adeal:a')).toEqual(row);
  await act(async () => current.discard());
  expect(current.savedDraft).toBeNull();
  expect(mockRows.get('firm-adeal:a')).toBeNull();
});
it('blocks restoring a stale revision and preserves it for explicit review', async () => {
  const row = { version: 1, value: { notes: 'Earlier notes' }, baseRevision: 'r0', updatedAt: 1 };
  mockRows.set('firm-adeal:a', row);
  await render();
  expect(current.stale).toBe(true);
  act(() => current.restore());
  expect(restore).not.toHaveBeenCalled();
  expect(mockRows.get('firm-adeal:a')).toEqual(row);
});
it('does not overwrite private data when storage cannot be read', async () => {
  mockReadError = true;
  await render({ notes: 'Local input', dirty: true });
  await tick();
  expect(current.error).toBe('Storage unavailable');
  expect(mockCompare).not.toHaveBeenCalled();
});
it('does not replace another editor draft after a compare-and-swap conflict', async () => {
  await render();
  const other = { version: 1, value: { notes: 'Other editor' }, baseRevision: 'r1', updatedAt: 2 };
  mockRows.set('firm-adeal:a', other);
  await render({ notes: 'This editor', dirty: true });
  await tick();
  expect(current.error).toContain('another editor');
  expect(mockRows.get('firm-adeal:a')).toEqual(other);
});
it('flushes current input on leaving before the debounce timer', async () => {
  await render({ notes: 'Fast back', dirty: true });
  await act(async () => tree.unmount());
  tree = null;
  expect(mockRows.get('firm-adeal:a')?.value.notes).toBe('Fast back');
});
it('clears only its own draft after server success and cannot recreate it during unmount', async () => {
  await render({ notes: 'Saved', dirty: true });
  await tick();
  await act(async () => current.clear());
  await act(async () => tree.unmount());
  tree = null;
  expect(mockRows.get('firm-adeal:a')).toBeNull();
});
it('fences account switches and keeps subsequent drafts in their own workspace', async () => {
  await render({ notes: 'Firm A', dirty: true });
  await tick();
  mockScope = { userId: 'agent-b', scope: 'firm-b', epoch: 2 };
  await render({ notes: 'Firm B', dirty: true });
  await tick();
  expect(mockRows.get('firm-adeal:a').value.notes).toBe('Firm A');
  expect(mockRows.get('firm-bdeal:a').value.notes).toBe('Firm B');
});
it('flushes the old record under its original key when one mounted editor changes record', async () => {
  await render({ notes: 'Record A', dirty: true });
  await render({ notes: 'Record B', dirty: true, name: 'deal:b' });
  await tick();
  expect(mockRows.get('firm-adeal:a').value.notes).toBe('Record A');
  expect(mockRows.get('firm-adeal:b').value.notes).toBe('Record B');
});

it('waits for storage ownership before flushing an editor closed during the initial read', async () => {
  let resolveRead!: (value: any) => void;
  mockReads.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      }),
  );
  await render({ notes: 'Closed while loading', dirty: true });
  await act(async () => tree.unmount());
  tree = null;
  await act(async () => {
    resolveRead(null);
  });
  expect(mockRows.get('firm-adeal:a').value.notes).toBe('Closed while loading');
});
