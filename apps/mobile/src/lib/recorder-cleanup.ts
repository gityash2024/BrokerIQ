/** Expo can release its native recorder before a component's effect cleanup runs. */
export function stopRecorderSafely(recorder: { readonly isRecording: boolean; stop: () => Promise<unknown> }) {
  try {
    if (recorder.isRecording) void recorder.stop().catch(() => undefined);
  } catch {
    // A released native shared object has already completed its lifecycle.
  }
}
