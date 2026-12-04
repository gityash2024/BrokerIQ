import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { Mic, Sparkles, Square, CalendarClock } from 'lucide-react-native';
import { appendDictation, hasDelegatedAccess, moduleAllowed, type InboxAssistResult } from '@brokeriq/shared';
import { post, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useTheme } from '@/lib/theme';
import { stopRecorderSafely } from '@/lib/recorder-cleanup';
import { Button, ErrorView, IconBtn, Input, Row, Sheet, Txt } from '@/ui';

export function NativeInboxAssist({
  id,
  text,
  onChange,
  disabled,
  leadId,
}: {
  id: string;
  text: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  leadId?: string;
}) {
  const { user } = useAuth();
  const config = useConfig();
  const { c } = useTheme();
  const allowed =
    !!user &&
    moduleAllowed(config.modules, 'assistant', user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role) &&
    hasDelegatedAccess(user, 'assistant', 'view');
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [recording, setRecording] = useState(false),
    [preview, setPreview] = useState(''),
    [error, setError] = useState<unknown>(null),
    [result, setResult] = useState<InboxAssistResult | null>(null),
    [style, setStyle] = useState('clear');
  const [followup, setFollowup] = useState(false);
  const owner = useRef(captureAccountContext()).current,
    generation = useRef(0),
    base = useRef(''),
    current = useRef({ id, text });
  current.current = { id, text };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      generation.current++;
      if (timer.current) clearTimeout(timer.current);
      stopRecorderSafely(recorder);
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    },
    [id, recorder],
  );
  function close() {
    generation.current++;
    setBusy(false);
    setOpen(false);
  }
  async function generate(action: 'rewrite' | 'followup') {
    const ticket = ++generation.current;
    setFollowup(action === 'followup');
    base.current = text;
    setError(null);
    setResult(null);
    setPreview('');
    setOpen(true);
    setBusy(true);
    try {
      assertAccountContext(owner);
      const r = await post<InboxAssistResult>('/assistant/inbox-draft', { conversationId: id, draft: text, action, style });
      assertAccountContext(owner);
      if (ticket !== generation.current || current.current.id !== id) return;
      setResult(r);
      setPreview(r.suggestion?.note ?? r.text);
    } catch (e) {
      if (ticket === generation.current) setError(e);
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }
  async function mic() {
    if (recording) {
      const ticket = generation.current;
      setRecording(false);
      if (timer.current) clearTimeout(timer.current);
      setOpen(true);
      setBusy(true);
      try {
        await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false });
        if (!recorder.uri) throw Error('No recording available.');
        const audio = await FileSystem.readAsStringAsync(recorder.uri, { encoding: FileSystem.EncodingType.Base64 });
        if (audio.length > 11_000_000) throw Error('Use a recording shorter than one minute.');
        assertAccountContext(owner);
        if (ticket !== generation.current || current.current.id !== id) return;
        const r = await post<{ text: string }>('/assistant/transcribe', { audio, mime: 'audio/m4a' });
        assertAccountContext(owner);
        if (ticket === generation.current && current.current.id === id) setPreview(r.text);
      } catch (e) {
        if (ticket === generation.current) setError(e);
      } finally {
        if (ticket === generation.current) setBusy(false);
      }
      return;
    }
    const ticket = ++generation.current;
    setFollowup(false);
    base.current = text;
    setResult(null);
    setPreview('');
    setError(null);
    try {
      assertAccountContext(owner);
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw Error('Microphone permission is required. Enable it in phone settings.');
      if (ticket !== generation.current) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (ticket !== generation.current) {
        stopRecorderSafely(recorder);
        return;
      }
      recorder.record();
      setRecording(true);
      timer.current = setTimeout(() => {
        stopRecorderSafely(recorder);
        setRecording(false);
        setError(Error('One-minute recording limit reached. Record a shorter message.'));
        setOpen(true);
        void setAudioModeAsync({ allowsRecording: false });
      }, 60000);
    } catch (e) {
      setError(e);
      setOpen(true);
    }
  }
  if (!allowed) return null;
  const changed = current.current.text !== base.current;
  return (
    <>
      <Row style={{ paddingHorizontal: 10, paddingVertical: 2, gap: 4, flexWrap: 'wrap' }}>
        <IconBtn accessibilityLabel={recording ? 'Stop voice dictation' : 'Voice to text'} disabled={disabled || busy} onPress={() => void mic()}>
          {recording ? <Square size={18} color={c.danger} /> : <Mic size={18} color={c.brand} />}
        </IconBtn>
        <Button
          size="sm"
          variant="ghost"
          title="Improve draft"
          disabled={disabled || busy || recording || !text.trim()}
          onPress={() => void generate('rewrite')}
        />
        {!!leadId && <Button size="sm" variant="ghost" title="Smart follow-up" disabled={busy || recording} onPress={() => void generate('followup')} />}
        {recording && (
          <Txt v="caption" color="muted">
            Recording · tap Stop to transcribe
          </Txt>
        )}
      </Row>
      <Sheet
        open={open}
        onClose={close}
        title={followup ? 'Review follow-up' : 'Review draft'}
        footer={<Button title="Close" variant="secondary" onPress={close} />}
      >
        <Txt v="caption" color="muted">
          Nothing is sent or saved automatically. Review facts and timing first.
        </Txt>
        {error ? (
          <ErrorView error={error} />
        ) : busy ? (
          <Txt accessibilityRole="alert">Preparing your editable preview…</Txt>
        ) : (
          <View style={{ gap: 12 }}>
            {!followup && (
              <Row wrap>
                {['clear', 'professional', 'short', 'hindi', 'english'].map((v) => (
                  <Button key={v} title={v} size="sm" variant={style === v ? 'primary' : 'secondary'} onPress={() => setStyle(v)} />
                ))}
                <Button title="Rewrite with this style" size="sm" disabled={!text.trim()} onPress={() => void generate('rewrite')} />
              </Row>
            )}
            {followup && !result?.suggestion && result && (
              <Txt>{result.text} No supported next action was found. Review the lead before choosing a follow-up.</Txt>
            )}
            {result?.suggestion && (
              <>
                <Txt>{result.text}</Txt>
                <Txt v="caption" color="muted">
                  {result.suggestion.kind} · Evidence: {result.suggestion.evidence}
                </Txt>
                {result.suggestion.dueAt && (
                  <Txt v="caption">Suggested time: {new Date(result.suggestion.dueAt).toLocaleString('en-IN')}. Confirm in form.</Txt>
                )}
              </>
            )}
            <Input label={result?.suggestion ? 'Suggested note' : 'Editable preview'} value={preview} onChangeText={setPreview} multiline maxLength={20000} />
            {result?.suggestion && leadId ? (
              <>
                <Button title="Copy suggested note" variant="secondary" onPress={() => void Clipboard.setStringAsync(preview)} />
                <Button
                  title={result.suggestion.kind === 'VISIT' ? 'Open visit review form' : 'Open lead tasks'}
                  onPress={() => {
                    const path =
                      result.suggestion?.kind === 'VISIT'
                        ? '/schedule-visit?id=' + encodeURIComponent(leadId)
                        : '/lead/' + encodeURIComponent(leadId) + '?tab=tasks';
                    close();
                    router.push(path as never);
                  }}
                />
              </>
            ) : followup ? null : (
              <Button
                title={result ? 'Use improved draft' : 'Add transcript to draft'}
                disabled={changed || !preview.trim()}
                onPress={() => {
                  assertAccountContext(owner);
                  if (current.current.id !== id || current.current.text !== base.current) return;
                  onChange(result ? preview : appendDictation(base.current, preview));
                  close();
                }}
              />
            )}
            {changed && !result?.suggestion && (
              <Txt v="caption" color="muted">
                Your draft changed. Copy this preview manually; your newer text is preserved.
              </Txt>
            )}
          </View>
        )}
      </Sheet>
    </>
  );
}
