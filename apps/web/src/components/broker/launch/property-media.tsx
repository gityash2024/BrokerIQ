'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Video, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { api, assertAccountContext, captureAccountContext, compressImage, errorMessage, uploadFile } from '@/lib/api';
import { img } from '@/lib/utils';
import {
  propertyVideoContentType,
  shareablePropertyPhotoUrls,
  type PropertyVideoStatus,
  type PropertyVideoUpload,
  type UnfinishedPropertyVideo,
} from '@brokeriq/shared';

export function PropertyMedia({
  urls,
  onAdd,
  onAddExtracted,
  onRemove,
  onUploading,
  video = false,
  disabled: disabledProp = false,
  readOnly = false,
  camera = false,
  agentCoverPhotoUrl,
  onSetAgentCoverPhoto,
  photoLabel = 'Property photos',
}: {
  urls: readonly string[];
  onAdd: (url: string) => void | Promise<void>;
  onAddExtracted?: (urls: string[]) => Promise<void>;
  onRemove?: (index: number) => void;
  onUploading?: (busy: boolean) => void;
  video?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  camera?: boolean;
  agentCoverPhotoUrl?: string | null;
  onSetAgentCoverPhoto?: (url: string | null) => Promise<void>;
  photoLabel?: string;
}) {
  const disabled = disabledProp || readOnly;
  const input = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const attachedFrames = useRef(new Set<string>());
  const [extraction, setExtraction] = useState<{ id: string; result: PropertyVideoStatus; selected: number[] }>();
  const [pending, setPending] = useState(false);
  const [unfinished, setUnfinished] = useState<UnfinishedPropertyVideo[] | null>(null);
  const [savingCover, setSavingCover] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; label: string; video?: boolean } | null>(null);
  const limit = video ? 10 : 50;
  const noun = video ? 'video' : 'photo';
  const label = video ? 'Property videos' : photoLabel;

  async function selectCover(url: string | null) {
    if (readOnly || !onSetAgentCoverPhoto || running.current) return;
    running.current = true;
    setSavingCover(true);
    setError('');
    try {
      await onSetAgentCoverPhoto(url);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setSavingCover(false);
    }
  }

  async function upload(files: File[]) {
    if (!files.length || running.current || disabled) return;
    if (files.length > limit - urls.length) {
      setError(`You can save up to ${limit} ${noun}s per property.`);
      return;
    }
    const owner = captureAccountContext();
    running.current = true;
    setPending(true);
    onUploading?.(true);
    setError('');
    try {
      for (const file of files) {
        if (!file.type.startsWith(video ? 'video/' : 'image/')) throw new Error(`Choose a ${noun} file.`);
        if (file.size > (video ? 100 : 20) * 1024 * 1024) throw new Error(`${file.name} exceeds the ${video ? 100 : 20} MB limit.`);
        const asset = video ? file : await compressImage(file);
        assertAccountContext(owner);
        const { url } = await uploadFile(asset, 'listing');
        assertAccountContext(owner);
        await onAdd(url);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      onUploading?.(false);
      setPending(false);
    }
  }

  async function extract(file?: File) {
    if (!file || running.current || disabled) return;
    const ownerContext = captureAccountContext();
    running.current = true;
    setPending(true);
    onUploading?.(true);
    setError('');
    let id: string | undefined;
    let uploadedSource = false;
    try {
      const contentType = propertyVideoContentType(file.type, file.name);
      if (!contentType || !file.size) throw new Error('Choose a nonempty MP4, MOV or WebM video.');
      const signed = await api<PropertyVideoUpload>('/media/property-video', { body: { contentType }, ownerContext });
      id = signed.id;
      if (file.size > signed.maxBytes) throw new Error('Choose a video up to 100 MB.');
      const response = await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: file });
      if (!response.ok) throw new Error('Video upload failed. Select it again.');
      uploadedSource = true;
      await api(`/media/property-video/${id}/start`, { method: 'POST', ownerContext });
      await pollExtraction(id, ownerContext);
    } catch (cause) {
      if (id && !uploadedSource) await api(`/media/property-video/${id}`, { method: 'DELETE', ownerContext }).catch(() => undefined);
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(false);
      onUploading?.(false);
    }
  }

  async function finishExtraction(save: boolean) {
    if (!extraction || running.current || disabled) return;
    const ownerContext = captureAccountContext();
    running.current = true;
    setPending(true);
    onUploading?.(true);
    setError('');
    try {
      if (save) {
        const { urls: generated } = await api<{ urls: string[] }>(`/media/property-video/${extraction.id}/save`, {
          body: { indices: extraction.selected },
          ownerContext,
        });
        if (onAddExtracted) {
          assertAccountContext(ownerContext);
          await onAddExtracted(generated);
          generated.forEach((url) => attachedFrames.current.add(url));
        } else {
          for (const url of generated) {
            assertAccountContext(ownerContext);
            if (attachedFrames.current.has(url) || urls.includes(url)) continue;
            await onAdd(url);
            attachedFrames.current.add(url);
          }
        }
        await api(`/media/property-video/${extraction.id}/complete`, { method: 'POST', ownerContext });
      } else {
        await api(`/media/property-video/${extraction.id}`, { method: 'DELETE', ownerContext });
      }
      setExtraction(undefined);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(false);
      onUploading?.(false);
    }
  }

  async function pollExtraction(id: string, ownerContext: ReturnType<typeof captureAccountContext>) {
    for (let attempt = 0; attempt < 75; attempt++) {
      const result = await api<PropertyVideoStatus>(`/media/property-video/${id}`, { ownerContext });
      if (result.state === 'READY' || result.state === 'SAVED') {
        attachedFrames.current.clear();
        const frames = result.state === 'SAVED' ? (result.urls ?? []) : result.frames;
        if (!frames.length) throw new Error('No photos are available in this extraction. Discard it and choose another video.');
        const selectedFrames = result.state === 'SAVED' ? frames : frames.slice(0, limit - urls.length);
        setExtraction({ id, result: { ...result, frames }, selected: selectedFrames.map((_, index) => index) });
        setUnfinished(null);
        return;
      }
      if (result.state === 'FAILED') throw new Error('No usable photos were found. Try another video.');
      if (result.state === 'CANCELLED' || result.state === 'COMPLETED') throw new Error('This extraction has already been closed.');
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    throw new Error('Extraction is taking longer than expected. Use Review unfinished extractions to resume it.');
  }

  async function reviewUnfinished() {
    if (running.current || disabled) return;
    const ownerContext = captureAccountContext();
    running.current = true;
    setPending(true);
    setError('');
    try {
      setUnfinished(await api<UnfinishedPropertyVideo[]>('/media/property-video', { ownerContext }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  async function recoverExtraction(row: UnfinishedPropertyVideo, discard: boolean) {
    if (running.current || disabled) return;
    const ownerContext = captureAccountContext();
    running.current = true;
    setPending(true);
    onUploading?.(true);
    setError('');
    try {
      if (discard) {
        await api(`/media/property-video/${row.id}`, { method: 'DELETE', ownerContext });
        setUnfinished((rows) => rows?.filter(({ id }) => id !== row.id) ?? null);
      } else {
        if (row.state === 'AWAITING_UPLOAD' || row.state === 'PROCESSING') await api(`/media/property-video/${row.id}/start`, { method: 'POST', ownerContext });
        await pollExtraction(row.id, ownerContext);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(false);
      onUploading?.(false);
    }
  }

  return (
    <section aria-label={label} className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{label}</h3>
        {!readOnly && urls.length < limit && (
          <>
            {camera && !video && (
              <>
                <Button type="button" variant="secondary" size="sm" disabled={disabled || pending} onClick={() => cameraInput.current?.click()}>
                  Take property photo
                </Button>
                <input
                  ref={cameraInput}
                  aria-label="Take property photo"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(event) => {
                    void upload(Array.from(event.currentTarget.files ?? []));
                    event.currentTarget.value = '';
                  }}
                />
              </>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled || savingCover}
              title={disabled ? 'Upload access is unavailable for this property or account' : undefined}
              loading={pending}
              onClick={() => input.current?.click()}
            >
              {video ? <Video className="size-4" /> : <ImagePlus className="size-4" />}
              {pending ? 'Uploading…' : `Upload ${noun}s`}
            </Button>
            {!video && !disabled && !extraction && (
              <>
                <Button type="button" variant="secondary" size="sm" disabled={pending || savingCover} onClick={() => videoInput.current?.click()}>
                  Extract photos from video
                </Button>
                <input
                  ref={videoInput}
                  aria-label="Select a video for property photos"
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm"
                  hidden
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    void extract(file);
                  }}
                />
              </>
            )}
            <input
              ref={input}
              aria-label={`Select ${noun} files`}
              type="file"
              accept={video ? 'video/*' : 'image/*'}
              hidden
              multiple={!!onRemove}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                void upload(files);
              }}
            />
          </>
        )}
      </div>
      {!video && !disabled && !extraction && (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => void reviewUnfinished()}>
          Review unfinished extractions
        </Button>
      )}
      {unfinished && (
        <div className="space-y-2" aria-label="Unfinished extractions">
          <p className="text-sm text-muted">
            {unfinished.length ? 'Review photos before adding them to this property, or discard an unfinished extraction.' : 'No unfinished extractions.'}
          </p>
          {unfinished.map((row, index) => (
            <div key={row.id} className="flex flex-wrap items-center gap-2">
              <span className="text-sm">
                Extraction {index + 1} · {row.state.replaceAll('_', ' ').toLowerCase()}
              </span>
              <Button type="button" size="sm" disabled={pending} onClick={() => void recoverExtraction(row, false)}>
                Review extraction {index + 1}
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => void recoverExtraction(row, true)}>
                Discard extraction {index + 1}
              </Button>
            </div>
          ))}
        </div>
      )}
      {extraction && (
        <div className="space-y-2" aria-label="Review extracted property photos">
          <p className="text-sm text-muted">
            {extraction.result.aiVerified ? 'AI reviewed these photos. Keep the ones you want.' : 'Review and select the photos you want to keep.'}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {extraction.result.frames.map((frame, index) => (
              <label key={index} className="flex cursor-pointer items-center gap-2 rounded-xl border border-line p-2">
                <input
                  type="checkbox"
                  aria-label={`Keep photo ${index + 1}`}
                  checked={extraction.selected.includes(index)}
                  disabled={pending || disabled || extraction.result.state === 'SAVED'}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setExtraction(
                      (current) =>
                        current && { ...current, selected: checked ? [...current.selected, index] : current.selected.filter((item) => item !== index) },
                    );
                  }}
                />
                <img src={frame} alt={`Extracted photo ${index + 1}`} className="aspect-[4/3] min-w-0 flex-1 rounded-lg object-cover" />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={disabled || pending || !extraction.selected.length || extraction.selected.length > limit - urls.length + attachedFrames.current.size}
              onClick={() => void finishExtraction(true)}
            >
              Add selected photos
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled={disabled || pending} onClick={() => void finishExtraction(false)}>
              Discard
            </Button>
          </div>
        </div>
      )}
      {!!urls.length && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {urls.map((url, index) => (
            <div key={`${url}-${index}`} className="relative overflow-hidden rounded-xl border border-line bg-surface-2">
              {video ? (
                <>
                  <video src={url} controls preload="metadata" className="aspect-video w-full" />
                  <button
                    type="button"
                    className="block p-2 text-xs text-brand-600"
                    onClick={() => setPreview({ url, label: `Property video ${index + 1}`, video: true })}
                  >
                    Open video {index + 1}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="block w-full"
                  aria-label={`Preview property photo ${index + 1}`}
                  onClick={() => setPreview({ url, label: `Property photo ${index + 1}` })}
                >
                  <img src={img(url, 480)} loading="lazy" alt={`Property photo ${index + 1}`} className="aspect-[4/3] w-full object-cover" />
                </button>
              )}
              {!video && agentCoverPhotoUrl === url && <p className="px-2 pt-2 text-xs font-semibold">Agent cover photo</p>}
              {!readOnly && !video && onSetAgentCoverPhoto && shareablePropertyPhotoUrls([url]).length > 0 && (
                <div className="flex flex-wrap items-center gap-1 p-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending || savingCover}
                    aria-label={agentCoverPhotoUrl === url ? 'Remove agent cover photo' : `Set photo ${index + 1} as agent cover`}
                    onClick={() => void selectCover(agentCoverPhotoUrl === url ? null : url)}
                  >
                    {agentCoverPhotoUrl === url ? 'Remove cover' : 'Set as agent cover'}
                  </Button>
                </div>
              )}
              {onRemove && !disabled && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="secondary"
                  aria-label={`Remove ${noun} ${index + 1}`}
                  disabled={pending}
                  onClick={() => onRemove(index)}
                  className="absolute right-1 top-1 shadow"
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="space-y-2 text-sm text-rose-600">
          <p>{error}</p>
        </div>
      )}
      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)} title={preview?.label} size="xl">
        {preview &&
          (preview.video ? (
            <video key={preview.url} src={preview.url} controls playsInline preload="metadata" className="max-h-[70dvh] w-full rounded-xl bg-black" />
          ) : (
            <img src={img(preview.url)} alt={preview.label} className="mx-auto max-h-[70dvh] w-full object-contain" />
          ))}
      </Dialog>
    </section>
  );
}
