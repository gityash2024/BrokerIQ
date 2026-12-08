import { useRef, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { PropertyMediaPreview, type PropertyMediaPreviewItem } from '@/components/property-media-preview';
import * as ImagePicker from '@/lib/image-picker';
import type { ImagePickerAsset } from 'expo-image-picker';
import { File } from 'expo-file-system';
import { propertyVideoContentType, type PropertyVideoStatus, type PropertyVideoUpload, type UnfinishedPropertyVideo } from '@brokeriq/shared';
import * as ImageManipulator from 'expo-image-manipulator';
import { Button, Txt } from '@/ui';
import { api, assertAccountContext, captureAccountContext, errorMessage, img, uploadUri } from '@/lib/api';

export async function preparePropertyPhoto(asset: ImagePickerAsset) {
  const result = await ImageManipulator.manipulateAsync(asset.uri, [{ resize: { width: Math.min(asset.width || 1800, 1800) } }], {
    compress: 0.85,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return result.uri;
}

export function NativePropertyMedia({
  photos,
  videos = [],
  onAdd,
  onAddExtracted,
  onRemove,
  onUploading,
  disabled = false,
  onlyPhotos = false,
  extractionOnly = false,
  camera = false,
  photoLabel = 'Property photos',
}: {
  photos: readonly string[];
  videos?: readonly string[];
  onAdd?: (kind: 'photoUrls' | 'videoUrls', url: string) => void | Promise<void>;
  onAddExtracted?: (urls: string[]) => Promise<void>;
  onRemove?: (kind: 'photoUrls' | 'videoUrls', index: number) => void;
  onUploading?: (busy: boolean) => void;
  disabled?: boolean;
  onlyPhotos?: boolean;
  extractionOnly?: boolean;
  camera?: boolean;
  photoLabel?: string;
}) {
  const running = useRef(false);
  const attachedFrames = useRef(new Set<string>());
  const [extraction, setExtraction] = useState<{ id: string; result: PropertyVideoStatus; selected: number[] }>();
  const [pending, setPending] = useState(false);
  const [unfinished, setUnfinished] = useState<UnfinishedPropertyVideo[] | null>(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<PropertyMediaPreviewItem | null>(null);
  const canExtract = Boolean(onAddExtracted || onAdd);

  async function add(video: boolean, useCamera = false) {
    if (!onAdd || running.current || disabled) return;
    const remaining = video ? 10 - videos.length : 50 - photos.length;
    if (remaining <= 0) return;
    const owner = captureAccountContext();
    running.current = true;
    setPending(true);
    onUploading?.(true);
    setError('');
    try {
      if (useCamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Allow camera access to take a property photo.');
      const result = useCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: video ? ['videos'] : ['images'],
            allowsMultipleSelection: !!onRemove,
            selectionLimit: remaining,
            ...(video ? { videoExportPreset: ImagePicker.VideoExportPreset.Passthrough } : {}),
          });
      if (result.canceled) return;
      if (result.assets.length > remaining) throw new Error('Too many files selected for this property.');
      for (const asset of result.assets) {
        const maxMB = video ? 100 : 20;
        if ((asset.fileSize ?? 0) > maxMB * 1024 * 1024) throw new Error(`Selected file exceeds the ${maxMB} MB limit.`);
        const path = video ? asset.uri : await preparePropertyPhoto(asset);
        const mime = video ? (asset.mimeType ?? (/\.mov$/i.test(asset.fileName ?? '') ? 'video/quicktime' : 'video/mp4')) : 'image/jpeg';
        if (video && !mime.startsWith('video/')) throw new Error('Choose a supported video file.');
        assertAccountContext(owner);
        const { url } = await uploadUri(path, 'listing', mime);
        assertAccountContext(owner);
        await onAdd(video ? 'videoUrls' : 'photoUrls', url);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(false);
      onUploading?.(false);
    }
  }

  async function extract() {
    if (!canExtract || running.current || disabled) return;
    const ownerContext = captureAccountContext();
    running.current = true;
    setPending(true);
    onUploading?.(true);
    setError('');
    let id: string | undefined;
    let uploadedSource = false;
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoExportPreset: ImagePicker.VideoExportPreset.Passthrough });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      const file = new File(asset.uri);
      const contentType = propertyVideoContentType(asset.mimeType, asset.fileName || file.name);
      if (!contentType || !file.size) throw new Error('Choose a nonempty MP4, MOV or WebM video.');
      const signed = await api<PropertyVideoUpload>('/media/property-video', { body: { contentType }, ownerContext });
      id = signed.id;
      if (file.size > signed.maxBytes) throw new Error('Choose a video up to 100 MB.');
      assertAccountContext(ownerContext);
      const uploaded = await file.createUploadTask(signed.uploadUrl, { httpMethod: 'PUT', headers: signed.headers }).uploadAsync();
      if (uploaded.status < 200 || uploaded.status >= 300) throw new Error('Video upload failed. Select it again.');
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
    if (!extraction || !canExtract || running.current || disabled) return;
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
        } else if (onAdd) {
          for (const url of generated) {
            assertAccountContext(ownerContext);
            if (attachedFrames.current.has(url) || photos.includes(url)) continue;
            await onAdd('photoUrls', url);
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
        const selectedFrames = result.state === 'SAVED' ? frames : frames.slice(0, 50 - photos.length);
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

  if (extractionOnly && photos.length >= 50 && !extraction && !error) return null;

  return (
    <View style={{ gap: 10 }}>
      {!extractionOnly && <Txt v="h3">{photoLabel}</Txt>}
      {!extractionOnly && camera && !!onAdd && photos.length < 50 && (
        <Button title="Take property photo" variant="secondary" disabled={disabled || pending} onPress={() => void add(false, true)} />
      )}
      {!extractionOnly && !!onAdd && photos.length < 50 && (
        <Button title={pending ? 'Uploading…' : 'Upload photos'} variant="secondary" disabled={disabled || pending} onPress={() => void add(false)} />
      )}
      {canExtract && !extraction && photos.length < 50 && (
        <Button
          title={pending ? 'Processing…' : 'Extract photos from video'}
          variant="secondary"
          disabled={disabled || pending}
          onPress={() => void extract()}
        />
      )}
      {canExtract && !extraction && (
        <Button title="Review unfinished extractions" variant="ghost" size="sm" disabled={disabled || pending} onPress={() => void reviewUnfinished()} />
      )}
      {unfinished && (
        <View style={{ gap: 8 }}>
          <Txt v="caption" color="muted">
            {unfinished.length ? 'Review photos before adding them to this property, or discard an unfinished extraction.' : 'No unfinished extractions.'}
          </Txt>
          {unfinished.map((row, index) => (
            <View key={row.id} style={{ gap: 6 }}>
              <Txt v="caption">
                Extraction {index + 1} · {row.state.replaceAll('_', ' ').toLowerCase()}
              </Txt>
              <Button title={`Review extraction ${index + 1}`} size="sm" disabled={pending} onPress={() => void recoverExtraction(row, false)} />
              <Button
                title={`Discard extraction ${index + 1}`}
                variant="secondary"
                size="sm"
                disabled={pending}
                onPress={() => void recoverExtraction(row, true)}
              />
            </View>
          ))}
        </View>
      )}
      {extraction && (
        <View style={{ gap: 8 }}>
          <Txt v="caption">
            {extraction.result.aiVerified ? 'AI reviewed these photos. Keep the ones you want.' : 'Review and select the photos you want to keep.'}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {extraction.result.frames.map((frame, index) => {
              const keep = extraction.selected.includes(index);
              return (
                <View key={index} style={{ gap: 4 }}>
                  <Image source={{ uri: frame }} accessibilityLabel={`Extracted photo ${index + 1}`} style={{ width: 100, height: 76, borderRadius: 10 }} />
                  <Button
                    size="sm"
                    variant={keep ? 'secondary' : 'ghost'}
                    title={keep ? `Remove photo ${index + 1}` : `Keep photo ${index + 1}`}
                    disabled={disabled || pending || extraction.result.state === 'SAVED'}
                    onPress={() =>
                      setExtraction(
                        (current) =>
                          current && { ...current, selected: keep ? current.selected.filter((item) => item !== index) : [...current.selected, index] },
                      )
                    }
                  />
                </View>
              );
            })}
          </View>
          <Button
            title="Add selected photos"
            disabled={disabled || pending || !extraction.selected.length || extraction.selected.length > 50 - photos.length + attachedFrames.current.size}
            onPress={() => void finishExtraction(true)}
          />
          <Button title="Discard" variant="ghost" disabled={disabled || pending} onPress={() => void finishExtraction(false)} />
        </View>
      )}
      {!extractionOnly && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {photos.map((url, i) => (
            <View key={`${url}-${i}`} style={{ gap: 4 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Preview property photo ${i + 1}`}
                onPress={() => setPreview({ url: img(url, 2000)!, label: `Property photo ${i + 1}` })}
              >
                <Image source={{ uri: img(url, 320) }} accessibilityLabel={`Property photo ${i + 1}`} style={{ width: 100, height: 76, borderRadius: 10 }} />
              </Pressable>
              {onRemove && (
                <Button size="sm" title={`Remove photo ${i + 1}`} variant="ghost" disabled={disabled || pending} onPress={() => onRemove('photoUrls', i)} />
              )}
            </View>
          ))}
        </View>
      )}
      {!extractionOnly && !onlyPhotos && (
        <>
          <Txt v="h3">Property videos</Txt>
          {!!onAdd && videos.length < 10 && (
            <Button title={pending ? 'Uploading…' : 'Upload videos'} variant="secondary" disabled={disabled || pending} onPress={() => void add(true)} />
          )}
          {videos.map((url, i) => (
            <View key={`${url}-${i}`} style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button
                size="sm"
                title={`Preview video ${i + 1}`}
                variant="secondary"
                onPress={() => setPreview({ url: img(url, 2000)!, video: true, label: `Property video ${i + 1}` })}
              />
              {onRemove && (
                <Button size="sm" title={`Remove video ${i + 1}`} variant="ghost" disabled={disabled || pending} onPress={() => onRemove('videoUrls', i)} />
              )}
            </View>
          ))}
        </>
      )}
      {!!error && (
        <View style={{ gap: 6 }} accessibilityRole="alert">
          <Txt color="danger">{error}</Txt>
        </View>
      )}
      <PropertyMediaPreview media={preview} onClose={() => setPreview(null)} />
    </View>
  );
}
