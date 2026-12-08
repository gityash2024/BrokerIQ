'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, FileText, RotateCcw } from 'lucide-react';
import { privateMediaPath } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { apiBlob, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { API_URL } from '@/lib/utils';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { InboxPdfPreview } from './inbox-pdf-preview';
import { InboxDocumentTextPreview } from './inbox-document-text-preview';
import { downloadInboxOriginal } from '@/lib/inbox-media-download';

// Some older WhatsApp downloads have a generic MIME. Inspect only known binary signatures;
// never turn HTML/SVG or arbitrary uploaded content into an executable browser document.
async function attachmentBlob(blob: Blob, messageType: string) {
  const mime = blob.type.split(';')[0].toLowerCase();
  const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  const ascii = (start: number, end: number) => String.fromCharCode(...head.slice(start, end));
  let detected = mime;
  if (ascii(0, 5) === '%PDF-') detected = 'application/pdf';
  else if (ascii(0, 4) === 'OggS') detected = 'audio/ogg';
  else if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') detected = 'audio/wav';
  else if (ascii(4, 8) === 'ftyp') detected = messageType === 'AUDIO' ? 'audio/mp4' : 'video/mp4';
  else if (ascii(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))
    detected = mime === 'audio/aac' || (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) ? 'audio/aac' : 'audio/mpeg';
  return detected === mime ? blob : new Blob([blob], { type: detected });
}

function pauseOtherAttachments(current: HTMLMediaElement) {
  current
    .closest('[data-wa-thread]')
    ?.querySelectorAll<HTMLMediaElement>('audio, video')
    .forEach((media) => {
      if (media !== current) media.pause();
    });
}

/** Private attachment bytes stay in a scoped, revocable browser object URL. */
export function InboxMessageMedia({ src, type, onOpen }: { src: string; type: string; onOpen: () => void }) {
  const { user } = useAuth();
  const scope = `${user?.id}:${user?.role}:${user?.organization?.id}`;
  const path = privateMediaPath(src, API_URL);
  const privatePath = path && /^\/media\/f\/(chat|whatsappattachment|scan)\//.test(path) ? path : null;
  const mediaType = type.toUpperCase();
  const playable = ['IMAGE', 'STICKER', 'AUDIO', 'VIDEO'].includes(mediaType);
  const direct = !privatePath && /^https:\/\//.test(src) ? src : null;
  const [result, setResult] = useState<{ src: string; scope: string; url: string; mime: string; text: string | null } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [playbackFallback, setPlaybackFallback] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const downloadOwner = useMemo(() => captureAccountContext(), [src, scope]);
  async function saveOriginal() {
    if (!privatePath || saving) return;
    try {
      assertAccountContext(downloadOwner);
      setSaving(true);
      setDownloadError('');
      await downloadInboxOriginal(privatePath, downloadOwner);
    } catch (reason) {
      try {
        assertAccountContext(downloadOwner);
        setDownloadError(errorMessage(reason));
      } catch {
        /* Old account callbacks must not update the new screen. */
      }
    } finally {
      try {
        assertAccountContext(downloadOwner);
        setSaving(false);
      } catch {
        /* The source owner changed. */
      }
    }
  }
  useEffect(() => {
    setSaving(false);
    setDownloadError('');
  }, [src, scope]);
  useEffect(() => setPlaybackFallback(false), [src, scope]);
  function retryAttachment() {
    setDownloadError('');
    setPlaybackFallback(false);
    setAttempt((value) => value + 1);
  }
  function playbackError() {
    if (privatePath && !playbackFallback) setPlaybackFallback(true);
    else setError('Media could not be played');
  }

  useEffect(() => {
    setResult(null);
    setError('');
    setExpanded(false);
    if (!privatePath && (playable || !direct)) return;
    const owner = captureAccountContext();
    let active = true;
    let objectUrl = '';
    const loadPath = privatePath && playbackFallback ? privatePath + (privatePath.includes('?') ? '&' : '?') + 'render=playback' : privatePath;
    const load = loadPath
      ? apiBlob(loadPath)
      : fetch(direct!, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }).then((response) => {
          if (!response.ok) throw new Error('Attachment could not be loaded');
          return response.blob();
        });
    load
      .then(async (bytes) => {
        const blob = await attachmentBlob(bytes, mediaType);
        const mime = blob.type.split(';')[0].toLowerCase();
        const text = /^(text\/(plain|csv)|application\/json)$/.test(mime) ? await blob.slice(0, 512 * 1024).text() : null;
        assertAccountContext(owner);
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResult({ src, scope, url: objectUrl, mime, text });
      })
      .catch((reason) => active && setError(errorMessage(reason)));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [privatePath, playable, direct, mediaType, src, scope, attempt, playbackFallback]);

  const loaded = result?.src === src && result.scope === scope ? result : null;
  const url = privatePath || !playable ? loaded?.url : direct;
  if (error || (!privatePath && !direct)) {
    return (
      <div className="space-y-1 text-xs">
        <p role="status">{loaded ? 'This attachment could not be played in this browser.' : 'Attachment unavailable'}</p>
        {(privatePath || direct) && (
          <button type="button" className="inline-flex min-h-10 items-center gap-1 underline" onClick={retryAttachment}>
            <RotateCcw className="size-3.5" /> Retry attachment
          </button>
        )}
        {privatePath ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveOriginal()}
            className="ml-3 inline-flex min-h-10 items-center gap-1 underline disabled:opacity-50"
          >
            <Download className="size-3.5" /> {saving ? 'Saving attachment…' : 'Download original'}
          </button>
        ) : (
          loaded && (
            <a href={loaded.url} download="whatsapp-attachment" className="ml-3 inline-flex min-h-10 items-center gap-1 underline">
              <Download className="size-3.5" /> Download attachment
            </a>
          )
        )}
        {downloadError && <p role="status">{downloadError}</p>}
      </div>
    );
  }
  if (!url)
    return (
      <LoadingArtwork variant="media" label="Loading attachment" className={playable ? 'h-40 w-56 max-w-full rounded-lg' : 'h-12 w-56 max-w-full rounded-lg'} />
    );
  if (!playable) {
    return (
      <div className="max-w-full space-y-2">
        <div className="flex min-h-10 max-w-full items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className="flex min-h-10 max-w-full items-center gap-2 rounded-lg border border-current/20 px-3 py-2 text-left text-sm"
          >
            <FileText className="size-5 shrink-0" />
            <span>{expanded ? 'Close document' : 'Open document'}</span>
          </button>
          <a
            href={url}
            download="whatsapp-attachment"
            aria-label="Download document"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-current/20"
          >
            <Download className="size-4" />
          </a>
        </div>
        {expanded &&
          (loaded?.mime === 'application/pdf' ? (
            privatePath ? (
              <InboxPdfPreview key={`${scope}:${src}`} path={privatePath} scope={scope} />
            ) : (
              <iframe src={url} title="PDF attachment" className="h-80 w-64 max-w-full rounded-lg border border-current/20 bg-white" />
            )
          ) : privatePath && loaded?.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ? (
            <InboxDocumentTextPreview key={`${scope}:${src}`} path={privatePath} scope={scope} />
          ) : loaded?.text !== null && loaded?.text !== undefined ? (
            <pre className="max-h-80 w-64 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-lg border border-current/20 p-3 font-sans text-sm">
              {loaded.text}
            </pre>
          ) : (
            <p className="max-w-64 text-xs">This file type has no in-chat preview. Use Download document to save the original file.</p>
          ))}
      </div>
    );
  }
  if (mediaType === 'IMAGE' || mediaType === 'STICKER') {
    return (
      <button type="button" onClick={onOpen} aria-label="Open image attachment" className="block max-w-full overflow-hidden rounded-lg">
        <img src={url} alt="Image attachment" className="max-h-72 w-64 max-w-full object-contain" onError={() => setError('Image could not be displayed')} />
      </button>
    );
  }
  if (mediaType === 'AUDIO')
    return (
      <audio
        src={url}
        controls
        preload="metadata"
        aria-label="Audio attachment"
        className="w-56 max-w-full"
        onPlay={(event) => pauseOtherAttachments(event.currentTarget)}
        onError={playbackError}
      />
    );
  return (
    <video
      src={url}
      controls
      playsInline
      preload="metadata"
      aria-label="Video attachment"
      className="max-h-72 w-64 max-w-full rounded-lg"
      onPlay={(event) => pauseOtherAttachments(event.currentTarget)}
      onError={playbackError}
    />
  );
}
