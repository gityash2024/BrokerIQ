'use client';

import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { LoadingArtwork } from '@/components/ui/request-loader';

type DocumentText = { text: string; truncated?: boolean };

/** Word documents are displayed as escaped text; the unchanged file remains downloadable. */
export function InboxDocumentTextPreview({ path, scope }: { path: string; scope: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ scope: string; path: string; value: DocumentText } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const owner = captureAccountContext();
    setResult(null);
    setError('');
    api<DocumentText>(path + (path.includes('?') ? '&' : '?') + 'render=text')
      .then((value) => {
        assertAccountContext(owner);
        if (typeof value.text !== 'string') throw new Error('Document text could not be displayed');
        if (active) setResult({ scope, path, value });
      })
      .catch((reason) => active && setError(errorMessage(reason)));
    return () => {
      active = false;
    };
  }, [path, scope, attempt]);
  const value = result?.scope === scope && result.path === path ? result.value : null;
  return (
    <div className="w-64 max-w-full space-y-2">
      <p className="text-xs font-semibold">Document text preview</p>
      {error ? (
        <div className="text-xs">
          <p role="status">Document text preview unavailable</p>
          <button type="button" onClick={() => setAttempt((current) => current + 1)} className="inline-flex min-h-11 items-center gap-1 underline">
            <RotateCcw className="size-3.5" /> Retry document preview
          </button>
        </div>
      ) : value ? (
        <pre
          aria-label="Document text preview"
          className="max-h-80 w-full overflow-auto whitespace-pre-wrap break-words rounded-lg border border-current/20 p-3 font-sans text-sm"
        >
          {value.text || 'This document has no readable text.'}
        </pre>
      ) : (
        <LoadingArtwork variant="media" label="Loading document text" className="h-40 w-full rounded-lg" />
      )}
      {value?.truncated && <p className="text-xs">Preview shortened. Download the original for the complete document.</p>}
    </div>
  );
}
