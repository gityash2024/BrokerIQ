'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Expand, RotateCcw } from 'lucide-react';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { LoadingArtwork } from '@/components/ui/request-loader';

type PdfPage = { contentType: string; data: string; page: number; pages: number };

/** Raster pages work inside mobile browsers too; private PDF bytes never enter an external viewer. */
export function InboxPdfPreview({ path, scope }: { path: string; scope: string }) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ scope: string; path: string; value: PdfPage } | null>(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    let active = true;
    const owner = captureAccountContext();
    setResult(null);
    setError('');
    api<PdfPage>(path + (path.includes('?') ? '&' : '?') + `render=page&page=${page}`)
      .then((value) => {
        assertAccountContext(owner);
        if (value.contentType !== 'image/png') throw new Error('Document preview could not be displayed');
        if (active) setResult({ scope, path, value });
      })
      .catch((reason) => active && setError(errorMessage(reason)));
    return () => {
      active = false;
    };
  }, [path, scope, page, attempt]);
  const value = result?.scope === scope && result.path === path && result.value.page === page ? result.value : null;
  const image = value ? `data:image/png;base64,${value.data}` : null;
  const controls = (
    <div className="flex items-center justify-between gap-2 text-xs">
      <button
        type="button"
        aria-label="Previous PDF page"
        disabled={page <= 1 || !value}
        onClick={() => setPage((current) => current - 1)}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-current/20 disabled:opacity-40"
      >
        <ChevronLeft className="size-4" />
      </button>
      <span role="status">
        PDF page {page}
        {value ? ` of ${value.pages}` : ''}
      </span>
      <button
        type="button"
        aria-label="Next PDF page"
        disabled={!value || page >= value.pages}
        onClick={() => setPage((current) => current + 1)}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-current/20 disabled:opacity-40"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
  return (
    <div className="w-64 max-w-full space-y-2">
      {error ? (
        <div className="text-xs">
          <p role="status">Document preview unavailable</p>
          <button type="button" onClick={() => setAttempt((current) => current + 1)} className="inline-flex min-h-11 items-center gap-1 underline">
            <RotateCcw className="size-3.5" /> Retry document preview
          </button>
        </div>
      ) : image ? (
        <button
          type="button"
          aria-label="Enlarge PDF attachment"
          onClick={() => setZoom(true)}
          className="relative block w-full overflow-hidden rounded-lg border border-current/20 bg-white"
        >
          <img src={image} alt={`PDF attachment page ${page}`} className="max-h-80 w-full object-contain" />
          <Expand className="absolute right-2 top-2 size-5 rounded bg-white text-slate-900" />
        </button>
      ) : (
        <LoadingArtwork variant="media" label="Loading document preview" className="h-72 w-full rounded-lg" />
      )}
      {controls}
      <Dialog open={zoom} onOpenChange={setZoom} title="Document attachment" size="lg">
        {image ? (
          <img src={image} alt={`PDF attachment full-size page ${page}`} className="max-h-[65dvh] w-full object-contain" />
        ) : (
          <LoadingArtwork variant="media" label="Loading document preview" className="h-72 w-full rounded-lg" />
        )}
        {controls}
      </Dialog>
    </div>
  );
}
