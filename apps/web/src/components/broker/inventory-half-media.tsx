'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { hasDelegatedAccess, languageOf, privateMediaPath, type LedgerItem } from '@brokeriq/shared';
import { Images } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { ApiErrorState } from '@/components/ui/api-error';
import { api, apiBlob, ApiError, assertAccountContext, captureAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { API_URL } from '@/lib/utils';

type Media = { url: string; kind: 'PHOTO' | 'VIDEO'; approved: boolean; previewUrl: string | null; reviewToken: string | null; previewError?: string };
type Options = { revision: number; privacyRevision: number; media: Media[] };
const mediaKey = (media: Media) => `${media.kind}:${media.url}`;
function previewPath(media: Media, inventoryId: string) {
  if (!media.previewUrl || !media.reviewToken) return null;
  const path = privateMediaPath(media.previewUrl, API_URL);
  return path === `/inventory/${encodeURIComponent(inventoryId)}/half-media/preview/${encodeURIComponent(media.reviewToken)}` ? path : null;
}
const reviewLabel =
  'I reviewed every selected photo and the entire video, including all frames and audio, for owner phone/WhatsApp, house/unit number, exact address, names and other identifying information. None reveals these details.';

/** The keyed review session cannot retain another account or property's selections. */
export function InventoryHalfMedia({ item, compact = false }: { item: LedgerItem; compact?: boolean }) {
  const { user } = useAuth();
  if (!user || !['BROKER_ADMIN', 'SUPER_ADMIN'].includes(user.role) || !hasDelegatedAccess(user, 'inventory', 'view', 'approve_details')) return null;
  return (
    <HalfMediaReview
      key={`${user.id}:${user.role}:${user.organization?.id ?? ''}:${JSON.stringify(user.rolePermissions ?? [])}:${item.id}`}
      item={item}
      compact={compact}
      userId={user.id}
      workspaceId={user.organization?.id}
    />
  );
}

function HalfMediaReview({ item, userId, workspaceId, compact }: { item: LedgerItem; userId: string; workspaceId?: string; compact?: boolean }) {
  const client = useQueryClient();
  const { t, lang } = useI18n();
  const owner = useMemo(() => captureAccountContext(), []);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [previewed, setPreviewed] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [stale, setStale] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const query = useQuery({
    queryKey: ['inventory-half-media', item.id, userId, workspaceId ?? 'platform', item.revision],
    queryFn: () => api<Options>(`/inventory/${item.id}/half-media`, { ownerContext: owner }),
    enabled: open,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const clear = () => {
    setSelected([]);
    setPreviewed([]);
    setConfirmed(false);
    setRevoking(false);
  };
  // Revisions invalidate the whole review, including when a fresh background result arrives.
  useEffect(() => {
    clear();
  }, [query.dataUpdatedAt, query.data?.revision, query.data?.privacyRevision]);
  const refresh = async () => {
    clear();
    mutation.reset();
    await query.refetch();
  };
  const mutation = useMutation({
    mutationFn: async () => {
      assertAccountContext(owner);
      if (!query.data || query.isFetching || query.error || !confirmed || (!revoking && !selected.length))
        throw new Error('Review the current media before saving.');
      const media = revoking
        ? []
        : query.data.media
            .filter((row) => selected.includes(mediaKey(row)) && previewed.includes(mediaKey(row)) && previewPath(row, item.id))
            .map(({ url, kind, reviewToken }) => ({ url, kind, reviewToken }));
      if (!revoking && media.length !== selected.length) throw new Error('Preview every selected item before saving.');
      return api<{ approvedCount: number }>(`/inventory/${item.id}/half-media`, {
        method: 'POST',
        ownerContext: owner,
        body: { expectedRevision: query.data.revision, privacyReviewed: true, media },
      });
    },
    onSuccess: async (result) => {
      assertAccountContext(owner);
      clear();
      setOpen(false);
      setSaved(true);
      setSavedCount(result.approvedCount);
      await Promise.all(
        ['inventory-half-media', 'ledger-item', 'ledger', 'inventory-folder-items', 'visit-inventory-picker'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        clear();
        setStale(true);
        await query.refetch();
      }
    },
  });
  const approved = query.data?.media.filter((row) => row.approved).length ?? 0;
  const ready = !!query.data && !query.isFetching && !query.error && confirmed && (revoking ? approved > 0 : selected.length > 0);
  function begin() {
    assertAccountContext(owner);
    clear();
    mutation.reset();
    setStale(false);
    setSaved(false);
    setOpen(true);
    void query.refetch();
  }
  return (
    <section dir={lang ? languageOf(lang).dir : undefined} className="space-y-2" aria-label="Half-access media">
      <Button
        type="button"
        variant="secondary"
        className={`min-h-11 justify-start ${compact ? 'w-full' : ''}`}
        style={{ minHeight: 44 }}
        aria-label="Review Half-access media"
        onClick={begin}
      >
        <Images className="size-4 shrink-0" aria-hidden />
        {compact ? t('Review media') : 'Review Half-access media'}
      </Button>
      <p className="text-sm text-muted" role="status">
        {saved
          ? `Half-access media updated. ${savedCount} photos/videos currently approved for Half access.`
          : query.isLoading
            ? 'Loading approved media…'
            : query.error
              ? 'Approved media count unavailable.'
              : query.data
                ? `${approved} photos/videos currently approved for Half access.`
                : 'Open review to check approved media.'}
      </p>
      <Dialog
        dir={lang ? languageOf(lang).dir : undefined}
        open={open}
        onOpenChange={(next) => {
          if (!mutation.isPending) {
            setOpen(next);
            if (!next) clear();
          }
        }}
        title="Review Half-access media"
        size="lg"
        description="Half-access agents see only the photos and videos you explicitly approve."
        footer={
          <>
            <Button type="button" className="min-h-11" variant="secondary" disabled={mutation.isPending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className="min-h-11"
              variant={revoking ? 'danger' : 'primary'}
              loading={mutation.isPending}
              disabled={!ready}
              onClick={() => mutation.mutate()}
            >
              {revoking ? 'Confirm revoke all media' : `Approve ${selected.length} selected`}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Preview each item before selecting it. Your chosen set replaces all current approvals; unselected items will be hidden from Half-access agents.
            Originals are kept and file metadata is removed from shared copies.
          </p>
          <p className="text-sm text-muted">
            Changes to media, sources, contact details or identifying property information require a new review. A price-only edit keeps the approval.
          </p>
          <p className="text-sm text-muted">
            Approval uses the exact privacy-preview copy you inspect. Previews expire after 10 minutes; refresh and review again if a preview expires or
            changes.
          </p>
          {stale && (
            <p role="alert" className="rounded-lg border border-line bg-surface-2 p-3 text-sm">
              The property changed. Previous selections were cleared. Load current media, then preview, choose and confirm again before saving.
            </p>
          )}
          {query.error && <ApiErrorState error={query.error} onRetry={() => void refresh()} />}
          {mutation.error && !(mutation.error instanceof ApiError && mutation.error.status === 409) && (
            <ApiErrorState
              error={mutation.error}
              onRetry={() => {
                mutation.reset();
                setConfirmed(false);
              }}
            />
          )}
          {query.isFetching && (
            <p role="status" className="text-sm text-muted">
              Loading current media…
            </p>
          )}
          {!query.isFetching && !query.error && query.data && (
            <>
              <p className="text-sm font-semibold" data-no-i18n>
                {t(`${approved} currently approved · ${selected.length} chosen`)}
              </p>
              {query.data.media.length === 0 && (
                <p className="text-sm text-muted">This property has no photos or videos to review. Add actual property media first.</p>
              )}
              {!revoking && (
                <div className="space-y-4">
                  {query.data.media.map((media, index) => {
                    const key = mediaKey(media);
                    return (
                      <div key={`${query.dataUpdatedAt}:${key}`} className="space-y-2 border-b border-line pb-4">
                        <MediaPreview
                          media={media}
                          inventoryId={item.id}
                          index={index}
                          onRefresh={() => void refresh()}
                          onUnavailable={() => {
                            setPreviewed((current) => current.filter((value) => value !== key));
                            setSelected((current) => current.filter((value) => value !== key));
                            setConfirmed(false);
                          }}
                          onReady={() => setPreviewed((current) => (current.includes(key) ? current : [...current, key]))}
                        />
                        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1 size-5 shrink-0 accent-brand-600"
                            checked={selected.includes(key)}
                            disabled={mutation.isPending || !previewPath(media, item.id) || !previewed.includes(key)}
                            onChange={() => {
                              setSelected((current) => (current.includes(key) ? current.filter((value) => value !== key) : [...current, key]));
                              setConfirmed(false);
                            }}
                          />
                          <span data-no-i18n>
                            {t(media.kind === 'PHOTO' ? `Select photo ${index + 1}` : `Select video ${index + 1}`)}
                            {media.approved ? ' · ' + t('currently approved') : ''}
                            {!previewed.includes(key) ? ' · ' + t('preview first') : ''}
                          </span>
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
              {approved > 0 && (
                <Button
                  type="button"
                  className="min-h-11"
                  variant="secondary"
                  disabled={mutation.isPending}
                  onClick={() => {
                    setRevoking(!revoking);
                    setSelected([]);
                    setConfirmed(false);
                  }}
                >
                  {revoking ? 'Back to media selection' : 'Revoke all Half-access media'}
                </Button>
              )}
              {(selected.length > 0 || revoking) && (
                <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-surface-2 p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 size-5 shrink-0 accent-brand-600"
                    checked={confirmed}
                    disabled={mutation.isPending}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                  <span>
                    {revoking ? 'I confirm that all photos/videos will be hidden from Half-access agents. Original files will be kept.' : reviewLabel}
                  </span>
                </label>
              )}
            </>
          )}
        </div>
      </Dialog>
    </section>
  );
}

function MediaPreview({
  media,
  inventoryId,
  index,
  onReady,
  onUnavailable,
  onRefresh,
}: {
  media: Media;
  inventoryId: string;
  index: number;
  onReady: () => void;
  onUnavailable: () => void;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<unknown>(null);
  const path = previewPath(media, inventoryId);
  useEffect(() => {
    if (!open || !path) return;
    let active = true;
    let objectUrl = '';
    setError(null);
    setUrl('');
    void apiBlob(path)
      .then((blob) => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch((reason) => {
        if (active) {
          setError(reason);
          onUnavailable();
        }
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, path]);
  if (!path)
    return (
      <div className="space-y-2">
        <p role="status" className="text-sm text-muted">
          {media.previewError || 'Privacy preview is unavailable. Refresh media before reviewing this item.'}
        </p>
        <Button type="button" variant="secondary" className="min-h-11" onClick={onRefresh}>
          Refresh media
        </Button>
      </div>
    );
  return (
    <div className="space-y-2">
      <Button type="button" variant="secondary" className="min-h-11" onClick={() => setOpen(!open)} aria-expanded={open} data-no-i18n>
        {t(
          open
            ? media.kind === 'PHOTO'
              ? `Close preview photo ${index + 1}`
              : `Close preview video ${index + 1}`
            : media.kind === 'PHOTO'
              ? `Preview photo ${index + 1}`
              : `Preview video ${index + 1}`,
        )}
      </Button>
      {open && (
        <>
          {error ? (
            <ApiErrorState error={error} onRetry={onRefresh} />
          ) : !url ? (
            <p role="status" className="text-sm text-muted">
              Loading preview…
            </p>
          ) : media.kind === 'PHOTO' ? (
            <img
              src={url}
              alt={`Property photo ${index + 1} for privacy review`}
              className="max-h-[65dvh] w-full rounded-lg object-contain"
              onLoad={onReady}
              onError={() => {
                setError(new Error('Privacy preview could not be displayed. Refresh media and review again.'));
                onUnavailable();
              }}
            />
          ) : (
            <video
              src={url}
              controls
              playsInline
              preload="metadata"
              className="max-h-[65dvh] w-full rounded-lg"
              aria-label={`Property video ${index + 1} for privacy review`}
              onLoadedData={onReady}
              onError={() => {
                setError(new Error('Privacy preview could not be played. Refresh media and review again.'));
                onUnavailable();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
