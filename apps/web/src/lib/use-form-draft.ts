'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { captureAccountContext, assertAccountContext, errorMessage } from './api';
import { readPrivateDraft, comparePrivateDraft } from './private-drafts';
type FormDraft<T> = { version: 1; value: T; baseRevision: string | null; updatedAt: number };

/** Local recovery only: no authoritative financial mutation is queued or retried here. */
export function useFormDraft<T>(name: string, value: T, dirty: boolean, baseRevision: string | null, onRestore: (value: T) => void) {
  const context = captureAccountContext(),
    owner = useMemo(() => context, [context.scope, context.revision]);
  const runtime = useMemo(
    () => ({
      previous: null as FormDraft<T> | null,
      queue: Promise.resolve(),
      cleared: false,
      ready: false,
      recovery: false,
      error: false,
      active: true,
      latest: { value, dirty, baseRevision },
    }),
    [name, owner],
  );
  runtime.latest = { value, dirty, baseRevision };
  const [state, setState] = useState<{ runtime: typeof runtime; ready: boolean; draft: FormDraft<T> | null; error: string }>({
    runtime,
    ready: false,
    draft: null,
    error: '',
  });
  const current = state.runtime === runtime ? state : { runtime, ready: false, draft: null, error: '' };
  const restoreCallback = useRef(onRestore);
  restoreCallback.current = onRestore;
  function change(next: FormDraft<T> | null) {
    const task = runtime.queue
      .catch(() => undefined)
      .then(async () => {
        assertAccountContext(owner);
        if (!(await comparePrivateDraft(owner, `forms:${name}`, runtime.previous, next)))
          throw new Error('Draft changed in another editor. Your input is preserved.');
        runtime.previous = next;
      });
    runtime.queue = task.catch((error) => {
      runtime.error = true;
      if (runtime.active) setState((old) => ({ ...old, error: errorMessage(error) }));
    });
    return task;
  }
  function flush() {
    if (!runtime.cleared && runtime.ready && !runtime.recovery && !runtime.error && runtime.latest.dirty)
      return change({ version: 1, value: runtime.latest.value, baseRevision: runtime.latest.baseRevision, updatedAt: Date.now() });
    return Promise.resolve();
  }
  useEffect(() => {
    runtime.active = true;
    void readPrivateDraft<FormDraft<T>>(owner, `forms:${name}`)
      .then((row) => {
        if (row && (row.version !== 1 || !('value' in row))) throw new Error('A saved draft could not be read. Its original data is preserved.');
        runtime.previous = row;
        runtime.ready = true;
        runtime.recovery = !!row;
        if (runtime.active) setState({ runtime, ready: true, draft: row, error: '' });
        else if (!row) void flush().catch(() => undefined);
      })
      .catch((error) => {
        runtime.error = true;
        if (runtime.active) setState({ runtime, ready: true, draft: null, error: errorMessage(error) });
      });
    return () => {
      runtime.active = false;
      void flush().catch(() => undefined);
    };
  }, [name, owner, runtime]);
  useEffect(() => {
    if (!current.ready || current.draft || current.error || !dirty || runtime.cleared) return;
    const timer = setTimeout(() => {
      void flush().catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [value, dirty, baseRevision, current.ready, current.draft, current.error, runtime]);
  useEffect(() => {
    if (!dirty || runtime.cleared) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty, runtime]);
  const stale = !!current.draft && current.draft.baseRevision !== baseRevision;
  return {
    ready: current.ready,
    savedDraft: current.draft,
    error: current.error,
    stale,
    restore: () => {
      if (current.draft && !stale) {
        runtime.recovery = false;
        restoreCallback.current(current.draft.value);
        setState({ ...current, draft: null });
      }
    },
    discard: async () => {
      await change(null);
      runtime.recovery = false;
      setState({ ...current, draft: null });
    },
    clear: async () => {
      runtime.cleared = true;
      runtime.latest.dirty = false;
      await change(null);
      runtime.recovery = false;
      if (runtime.active) setState({ ...current, draft: null });
    },
  };
}
