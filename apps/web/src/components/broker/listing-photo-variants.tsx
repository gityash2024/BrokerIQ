'use client';

import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download, Images, RotateCw } from 'lucide-react';
import { PHOTO_EDIT_MAX_BYTES, PHOTO_EDIT_MAX_FILES, photoEditOptionsSchema, type PhotoBranding, type PhotoEditOptions } from '@brokeriq/shared';
import { post } from '@/lib/hooks';
import { errorMessage } from '@/lib/api';
import { Button } from '../ui/button';
import { Field, Select } from '../ui/field';
import { Switch } from '../ui/misc';

type Variant = { name: string; base64: string; bytes: number };
const ROTATIONS = [0, 90, 180, 270] as const;
const read = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export function ListingPhotoVariants({ branding }: { branding: PhotoBranding }) {
  const [files, setFiles] = useState<File[]>([]);
  const [options, setOptions] = useState(() => photoEditOptionsSchema.parse({}));
  const [error, setError] = useState('');
  const [results, setResults] = useState<Variant[]>([]);
  const previews = useSelectedPhotoUrls(files);
  const render = useMutation({
    mutationFn: async () => {
      const entries = await Promise.all(files.map(async (file) => ({ name: file.name.slice(0, 180), base64: await read(file) })));
      return post<{ files: Variant[] }>('/broker/branding/variants', { files: entries, branding, options });
    },
    onMutate: () => setError(''),
    onSuccess: (data) => setResults(data.files),
    onError: (failure) => setError(errorMessage(failure)),
  });
  const adjust = (patch: Partial<PhotoEditOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    setResults([]);
  };
  return (
    <section className="card space-y-4 p-4 sm:p-5 lg:col-span-2">
      <div className="flex items-center gap-2">
        <Images className="size-5 text-brand-600" />
        <h2 className="font-display font-semibold">Edit photo copies</h2>
      </div>
      <p className="text-sm text-muted">Select up to {PHOTO_EDIT_MAX_FILES} photos and apply the same adjustments to each.</p>
      <Field label="Property photos">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
          multiple
          disabled={render.isPending}
          className="block w-full rounded-xl border border-line p-2 text-sm"
          onChange={(event) => {
            const next = Array.from(event.target.files ?? []);
            if (next.length > PHOTO_EDIT_MAX_FILES || next.reduce((sum, file) => sum + file.size, 0) > PHOTO_EDIT_MAX_BYTES) {
              event.target.value = '';
              setFiles([]);
              setResults([]);
              setError('Choose up to five photos with a combined size of 12 MB.');
              return;
            }
            setFiles(next);
            setResults([]);
            setError('');
          }}
        />
      </Field>
      {!!previews.length && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {previews.map((url, index) => (
            <figure key={url} className="overflow-hidden rounded-xl border border-line">
              <img src={url} alt={files[index]?.name ?? 'Selected photo'} className="aspect-[4/3] w-full object-cover" />
              <figcaption className="truncate p-2 text-xs text-muted">{files[index]?.name}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Crop ratio">
          <Select value={options.crop} onChange={(event) => adjust({ crop: event.target.value as PhotoEditOptions['crop'] })} disabled={render.isPending}>
            <option value="original">Original</option>
            <option value="square">Square</option>
            <option value="landscape">Landscape</option>
            <option value="portrait">Portrait</option>
          </Select>
        </Field>
        <Field label="Rotation">
          <Button
            variant="secondary"
            disabled={render.isPending}
            onClick={() => adjust({ rotation: ROTATIONS[(ROTATIONS.indexOf(options.rotation) + 1) % 4] })}
          >
            <RotateCw className="size-4" /> {options.rotation}°
          </Button>
        </Field>
        <Field label={'Brightness ' + Math.round(options.brightness * 100) + '%'}>
          <input
            className="h-10 w-full accent-brand-600"
            type="range"
            min={0.75}
            max={1.25}
            step={0.05}
            value={options.brightness}
            disabled={render.isPending}
            onChange={(event) => adjust({ brightness: Number(event.target.value) })}
          />
        </Field>
        <Field label={'Image quality ' + options.quality + '%'}>
          <input
            className="h-10 w-full accent-brand-600"
            type="range"
            min={55}
            max={95}
            step={1}
            value={options.quality}
            disabled={render.isPending}
            onChange={(event) => adjust({ quality: Number(event.target.value) })}
          />
        </Field>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <Switch checked={options.includeContact} disabled={render.isPending} onCheckedChange={(includeContact) => adjust({ includeContact })} /> Include public
        firm phone
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button disabled={!files.length} loading={render.isPending} onClick={() => render.mutate()}>
        Preview edited copies
      </Button>
      {!!results.length && (
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
          {results.map((file, index) => {
            const url = 'data:image/jpeg;base64,' + file.base64;
            return (
              <figure key={file.name + index} className="overflow-hidden rounded-xl border border-line">
                <img src={url} alt={file.name} className="aspect-[4/3] w-full bg-surface-2 object-contain" />
                <figcaption className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <span className="min-w-0 truncate text-xs text-muted">{Math.ceil(file.bytes / 1024)} KB</span>
                  <a href={url} download={file.name} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-brand-600">
                    <Download className="size-4" /> Download
                  </a>
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </section>
  );
}

function useSelectedPhotoUrls(files: File[]) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const next = files.map((file) => URL.createObjectURL(file));
    setUrls(next);
    return () => next.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);
  return urls;
}
