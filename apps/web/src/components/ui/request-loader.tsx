'use client';

import { useSyncExternalStore } from 'react';
import { requestActivity } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Small actions keep their own indicator; page loading uses content placeholders. */
export function InlineLoader({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <span role="progressbar" aria-label={label} className={cn('biq-loader-inline inline-flex size-5 shrink-0 items-center justify-center', className)}>
      <span aria-hidden="true" className="biq-spinner block size-full max-h-6 max-w-6 rounded-full border-2 border-current border-r-transparent opacity-80" />
    </span>
  );
}

export function RequestLoader() {
  const visible = useSyncExternalStore(requestActivity.subscribe, requestActivity.getVisibility, () => false);
  return visible ? (
    <div role="progressbar" aria-label="Loading updates" className="biq-request-track pointer-events-none fixed inset-x-0 top-0 z-[9999] h-0.5 overflow-hidden">
      <span aria-hidden="true" className="biq-request-progress block" />
    </div>
  ) : null;
}

export type SkeletonVariant = 'rows' | 'form' | 'metrics' | 'media';

export function SkeletonBlock({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('biq-skeleton-block block shrink-0 rounded', className)} />;
}

export function LoadingArtwork({
  className,
  label = 'Loading content',
  variant = 'rows',
}: { className?: string; label?: string; variant?: SkeletonVariant } = {}) {
  return (
    <div role="status" aria-busy="true" className={cn('biq-skeleton overflow-hidden', className || 'h-72 w-full')} data-variant={variant}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="biq-skeleton-content size-full">
        {variant === 'media' ? (
          <SkeletonBlock className="size-full rounded-lg" />
        ) : variant === 'metrics' ? (
          <div className="grid h-full grid-cols-2 gap-px md:grid-cols-4">
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="flex min-w-0 flex-col justify-center gap-3 p-4">
                <SkeletonBlock className="h-3 w-3/5" />
                <SkeletonBlock className="h-7 w-2/5" />
                <SkeletonBlock className="h-2.5 w-4/5" />
              </div>
            ))}
          </div>
        ) : variant === 'form' ? (
          <div className="flex h-full flex-col justify-around gap-5 p-4 sm:p-5">
            {[0, 1, 2].map((key) => (
              <div key={key} className="biq-skeleton-field space-y-2">
                <SkeletonBlock className="h-3 w-24" />
                <SkeletonBlock className="h-10 w-full rounded-lg" />
              </div>
            ))}
          </div>
        ) : (
          <div className="biq-skeleton-rows flex h-full flex-col justify-around px-4 sm:px-5">
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="biq-skeleton-row flex min-h-0 items-center gap-3 py-3">
                <SkeletonBlock className="size-10 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-2.5">
                  <SkeletonBlock className={key % 2 ? 'h-3 w-2/5' : 'h-3 w-3/5'} />
                  <SkeletonBlock className="h-2.5 w-4/5 max-w-80" />
                </div>
                <SkeletonBlock className="hidden h-3 w-16 sm:block" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
