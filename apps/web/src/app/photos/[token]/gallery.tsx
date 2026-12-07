'use client';

import { isPropertyGalleryToken } from '@brokeriq/shared';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { ApiErrorState } from '@/components/ui/api-error';
import { LoadingArtwork } from '@/components/ui/request-loader';

export function PhotoGallery({ token }: { token: string }) {
  const [selected, setSelected] = useState(0);
  const gallery = useQuery({
    queryKey: ['public-photo-gallery', token],
    queryFn: () => api<{ caption: string; photos: string[]; videos?: string[] }>(`/public/photo-galleries/${token}`),
    enabled: isPropertyGalleryToken(token),
    staleTime: 0,
    gcTime: token?.startsWith('h.') ? 0 : 5 * 60 * 1000,
    refetchInterval: token?.startsWith('h.') ? 15000 : false,
  });
  if (!isPropertyGalleryToken(token)) return <p className="p-8">Photo gallery not found.</p>;
  if (gallery.error)
    return (
      <div className="p-8">
        <ApiErrorState error={gallery.error} onRetry={() => gallery.refetch()} />
      </div>
    );
  if (!gallery.data) return <LoadingArtwork className="h-40" label="Loading property photos…" />;
  const photos = gallery.data.photos;
  const videos = gallery.data.videos ?? [];
  const index = Math.min(selected, photos.length - 1);
  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">{videos.length ? 'Property photos & videos' : 'Property photos'}</h1>
        <Button variant="secondary" href={`brokeriq://photos/${token}`}>
          Open in BrokerIQ app
        </Button>
      </header>
      {!!photos.length && (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm" aria-label="Property photo gallery">
          <div
            className="relative grid min-h-72 place-items-center bg-surface-2"
            onTouchStart={(event) => {
              const start = event.touches[0]?.clientX;
              event.currentTarget.dataset.swipeStart = String(start);
            }}
            onTouchEnd={(event) => {
              const start = Number(event.currentTarget.dataset.swipeStart);
              const distance = event.changedTouches[0].clientX - start;
              if (Math.abs(distance) > 50) setSelected(Math.max(0, Math.min(photos.length - 1, index + (distance < 0 ? 1 : -1))));
            }}
          >
            <img
              src={photos[index]}
              alt={`Property photo ${index + 1} of ${photos.length}`}
              className="h-[58vh] min-h-72 w-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="flex items-center justify-between gap-3 p-3">
            <Button variant="secondary" disabled={index === 0} onClick={() => setSelected(index - 1)} aria-label="Previous photo">
              <ArrowLeft className="size-5" />
            </Button>
            <p role="status" className="text-sm">
              {index + 1} / {photos.length}
            </p>
            <Button variant="secondary" disabled={index === photos.length - 1} onClick={() => setSelected(index + 1)} aria-label="Next photo">
              <ArrowRight className="size-5" />
            </Button>
          </div>
        </section>
      )}
      <div className="flex gap-2 overflow-x-auto py-1" aria-label="Photo thumbnails">
        {photos.map((url, position) => (
          <button
            key={url}
            onClick={() => setSelected(position)}
            aria-label={`View photo ${position + 1}`}
            aria-pressed={position === index}
            className={`size-20 shrink-0 overflow-hidden rounded-xl border-2 ${position === index ? 'border-brand-600' : 'border-transparent'}`}
          >
            <img src={url} alt="" loading="lazy" className="size-full object-cover" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
      {!!videos.length && (
        <section aria-label="Property videos" className="space-y-4">
          <h2 className="text-lg font-semibold">Property videos</h2>
          {videos.map((url, position) => (
            <div key={url} className="overflow-hidden rounded-2xl border border-line bg-surface p-3">
              <p className="mb-2 text-sm">
                Video {position + 1} of {videos.length}
              </p>
              <video
                src={url}
                controls
                playsInline
                preload="metadata"
                aria-label={`Property video ${position + 1}`}
                className="max-h-[65vh] w-full rounded-xl bg-black"
              >
                Your browser cannot play this video. <a href={url}>Open video</a>
              </video>
              <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-primary">
                Open video separately
              </a>
            </div>
          ))}
        </section>
      )}
      <p className="whitespace-pre-line rounded-2xl border border-line bg-surface p-5 leading-relaxed">{gallery.data.caption}</p>
    </main>
  );
}
