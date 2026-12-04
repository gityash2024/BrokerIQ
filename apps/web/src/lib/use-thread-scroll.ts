'use client';
import { useCallback, useEffect, useRef } from 'react';

/** Move only the message pane. scrollIntoView also moves the surrounding page. */
export function useThreadScroll(thread: string, latestMessage?: string) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const previousThread = useRef(thread);
  const scrollToLatest = useCallback(() => {
    if (pinned.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, []);
  useEffect(() => {
    if (previousThread.current !== thread) {
      previousThread.current = thread;
      pinned.current = true;
    }
    scrollToLatest();
  }, [thread, latestMessage, scrollToLatest]);
  const onScroll = useCallback(() => {
    const pane = ref.current;
    if (pane) pinned.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 96;
  }, []);
  return { ref, onScroll, onLoadCapture: scrollToLatest };
}
