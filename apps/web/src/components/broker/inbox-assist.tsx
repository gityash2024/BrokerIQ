'use client';
import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Mic, Sparkles, Square } from 'lucide-react';
import { appendDictation, hasDelegatedAccess, moduleAllowed, type InboxAssistResult } from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { ApiErrorState } from '@/components/ui/api-error';
import { Field, Input, Select, Textarea } from '@/components/ui/field';

/** Every result is a preview, isolated to this account + conversation + draft snapshot. */
export function InboxAssist({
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
  const permitted =
    !!user &&
    moduleAllowed(config.modules, 'assistant', user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role) &&
    hasDelegatedAccess(user, 'assistant', 'view');
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState(''),
    [error, setError] = useState<unknown>(null),
    [style, setStyle] = useState('clear');
  const [followup, setFollowup] = useState(false);
  const [result, setResult] = useState<InboxAssistResult | null>(null),
    [due, setDue] = useState('');
  const base = useRef(''),
    generation = useRef(0),
    recorder = useRef<MediaRecorder | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const owner = useRef(captureAccountContext()).current;
  const current = useRef({ id, text });
  current.current = { id, text };
  function stop() {
    const r = recorder.current;
    if (r && r.state !== 'inactive') r.stop();
  }
  useEffect(
    () => () => {
      generation.current++;
      if (timer.current) clearTimeout(timer.current);
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        if (r.state !== 'inactive') r.stop();
        r.stream.getTracks().forEach((t) => t.stop());
      }
    },
    [id],
  );
  async function generate(action: 'rewrite' | 'followup') {
    const ticket = ++generation.current,
      target = id;
    setFollowup(action === 'followup');
    base.current = text;
    setError(null);
    setResult(null);
    setPreview('');
    setOpen(true);
    setBusy(true);
    try {
      const r = await api<InboxAssistResult>('/assistant/inbox-draft', { body: { conversationId: id, draft: text, action, style }, ownerContext: owner });
      assertAccountContext(owner);
      if (ticket !== generation.current || current.current.id !== target) return;
      setResult(r);
      setPreview(r.suggestion?.note ?? r.text);
      setDue(r.suggestion?.dueAt ? new Date(r.suggestion.dueAt).toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T') : '');
    } catch (e) {
      if (ticket === generation.current) setError(e);
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }
  async function toggleMic() {
    if (recording) return stop();
    const ticket = ++generation.current,
      target = id;
    setFollowup(false);
    base.current = text;
    setError(null);
    setResult(null);
    setPreview('');
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
        throw new Error('Voice recording is unavailable in this browser. Use HTTPS and microphone access.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (ticket !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      let r: MediaRecorder;
      try {
        r = new MediaRecorder(stream);
      } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        throw e;
      }
      const chunks: Blob[] = [];
      recorder.current = r;
      setRecording(true);
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timer.current) clearTimeout(timer.current);
        if (ticket !== generation.current) return;
        setRecording(false);
        setOpen(true);
        setBusy(true);
        try {
          const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
          if (blob.size > 8_000_000 || blob.size < 200) throw new Error('Record a short message, up to one minute.');
          const audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = reject;
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.readAsDataURL(blob);
          });
          const response = await api<{ text: string }>('/assistant/transcribe', { body: { audio, mime: blob.type }, ownerContext: owner });
          assertAccountContext(owner);
          if (ticket === generation.current && current.current.id === target) setPreview(response.text);
        } catch (e) {
          if (ticket === generation.current) setError(e);
        } finally {
          if (ticket === generation.current) setBusy(false);
        }
      };
      try {
        r.start();
      } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        throw e;
      }
      timer.current = setTimeout(stop, 60000);
    } catch (e) {
      setError(e);
      setOpen(true);
    }
  }
  const changed = current.current.text !== base.current;
  if (!permitted) return null;
  return (
    <>
      <div className="inbox-assist-tools flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={disabled || busy}
          onClick={() => void toggleMic()}
          aria-label={recording ? 'Stop voice dictation' : 'Voice to text'}
        >
          {recording ? <Square className="size-4 text-rose-600" /> : <Mic className="size-4" />}
          {recording ? 'Stop recording' : 'Dictate'}
        </Button>
        <Button type="button" size="xs" variant="ghost" disabled={disabled || busy || recording || !text.trim()} onClick={() => void generate('rewrite')}>
          <Sparkles className="size-4" /> Improve draft
        </Button>
        {!!leadId && (
          <Button type="button" size="xs" variant="ghost" disabled={busy || recording} onClick={() => void generate('followup')}>
            <CalendarClock className="size-4" /> Smart follow-up
          </Button>
        )}
      </div>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v) generation.current++;
          setOpen(v);
          setBusy(false);
        }}
        title={followup ? 'Review follow-up suggestion' : 'Review message draft'}
        description="Nothing is sent or saved automatically. Check names, facts and timing before using this suggestion."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                generation.current++;
                setBusy(false);
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            {result?.suggestion && leadId ? (
              <Button
                href={
                  result.suggestion.kind === 'VISIT'
                    ? `/broker/visits/new?lead=${encodeURIComponent(leadId)}`
                    : `/broker/leads/${encodeURIComponent(leadId)}?tab=tasks`
                }
              >
                Open {result.suggestion.kind === 'VISIT' ? 'visit' : 'lead task'} form
              </Button>
            ) : followup ? null : (
              <Button
                disabled={busy || !preview.trim() || changed}
                onClick={() => {
                  assertAccountContext(owner);
                  if (current.current.id !== id || current.current.text !== base.current) return;
                  onChange(result ? preview : appendDictation(base.current, preview));
                  setOpen(false);
                }}
              >
                {result ? 'Use improved draft' : 'Add to draft'}
              </Button>
            )}
          </>
        }
      >
        {error ? (
          <ApiErrorState error={error} />
        ) : busy ? (
          <p role="status" className="py-6 text-sm text-muted">
            Preparing your editable preview…
          </p>
        ) : (
          <div className="space-y-4">
            {!followup && (
              <Field label="Writing style">
                <Select value={style} onChange={(e) => setStyle(e.target.value)}>
                  {['clear', 'professional', 'short', 'hindi', 'english'].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </Select>
                <Button size="sm" variant="secondary" disabled={!text.trim()} onClick={() => void generate('rewrite')}>
                  Rewrite with this style
                </Button>
              </Field>
            )}
            {followup && !result?.suggestion && result && (
              <p role="status" className="text-sm">
                {result.text}
                <br />
                No supported next action was found. Choose a follow-up from the lead after reviewing the conversation.
              </p>
            )}
            {result?.suggestion && (
              <>
                <p className="rounded-lg bg-surface-2 p-3 text-sm">{result.text}</p>
                <p className="text-xs text-muted">
                  Suggested action: {result.suggestion.kind}. Evidence: “{result.suggestion.evidence}”
                </p>
                {due && <p className="text-sm">Suggested time: {due.replace('T', ' ')}. Confirm it in the form.</p>}
              </>
            )}
            <Field label={result?.suggestion ? 'Suggested note — copy into the review form' : 'Editable preview'}>
              <Textarea value={preview} onChange={(e) => setPreview(e.target.value)} rows={5} />
            </Field>
            {result?.suggestion && (
              <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(preview).catch((e) => setError(e))}>
                Copy suggested note
              </Button>
            )}
            {changed && !result?.suggestion && (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                Your draft changed while this was prepared. Copy the preview manually; your newer draft is preserved.
              </p>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
