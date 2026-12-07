'use client';

import { useEffect, useState } from 'react';
import { FileText, Paperclip, RotateCcw } from 'lucide-react';
import { privateMediaPath } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { apiBlob, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { API_URL } from '@/lib/utils';
import { LoadingArtwork } from '@/components/ui/request-loader';

/** Private attachment bytes stay in a scoped, revocable browser object URL. */
export function InboxMessageMedia({ src, type, onOpen }: { src: string; type: string; onOpen: () => void }) {
  const { user } = useAuth();
  const scope = `${user?.id}:${user?.role}:${user?.organization?.id}`;
  const path = privateMediaPath(src, API_URL);
  const privatePath = path && /^\/media\/f\/(chat|whatsappattachment)\//.test(path) ? path : null;
  const playable = ['IMAGE', 'AUDIO', 'VIDEO'].includes(type);
  const direct = !privatePath && /^https:\/\//.test(src) ? src : null;
  const [result, setResult] = useState<{ src: string; scope: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setResult(null);
    setError('');
    if (!privatePath || !playable) return;
    const owner = captureAccountContext();
    let active = true;
    let objectUrl = '';
    apiBlob(privatePath)
      .then((blob) => {
        assertAccountContext(owner);
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResult({ src, scope, url: objectUrl });
      })
      .catch((reason) => active && setError(errorMessage(reason)));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [privatePath, playable, src, scope, attempt]);

  const url = privatePath ? (result?.src === src && result.scope === scope ? result.url : null) : direct;
  if (!playable) {
    return (
      <button type="button" onClick={onOpen} className="flex min-h-10 max-w-full items-center gap-2 rounded-lg border border-current/20 px-3 py-2 text-left text-sm">
        <FileText className="size-5 shrink-0" />
        <span>Open document</span>
      </button>
    );
  }
  if (error || (!privatePath && !direct)) {
    return (
      <div className="space-y-1 text-xs">
        <p role="status">Attachment unavailable</p>
        <div className="flex items-center gap-3">
          {privatePath && <button type="button" className="inline-flex min-h-9 items-center gap-1 underline" onClick={() => setAttempt((value) => value + 1)}><RotateCcw className="size-3.5" /> Retry attachment</button>}
          <button type="button" className="inline-flex min-h-9 items-center gap-1 underline" onClick={onOpen}><Paperclip className="size-3.5" /> Open attachment</button>
        </div>
      </div>
    );
  }
  if (!url) return <LoadingArtwork variant="media" label="Loading attachment" className="h-40 w-56 max-w-full rounded-lg" />;
  if (type === 'IMAGE') {
    return (
      <button type="button" onClick={onOpen} aria-label="Open image attachment" className="block max-w-full overflow-hidden rounded-lg">
        <img src={url} alt="Image attachment" className="max-h-72 w-64 max-w-full object-contain" onError={() => setError('Image could not be displayed')} />
      </button>
    );
  }
  if (type === 'AUDIO') return <audio src={url} controls preload="metadata" aria-label="Audio attachment" className="w-56 max-w-full" onError={() => setError('Audio could not be played')} />;
  return <video src={url} controls preload="metadata" aria-label="Video attachment" className="max-h-72 w-64 max-w-full rounded-lg" onError={() => setError('Video could not be played')} />;
}
