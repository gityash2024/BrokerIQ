import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { env } from '../../config/env';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { PropertyPhotoService } from '../../core/media/property-photo.service';
import { InventoryHalfMediaService } from './inventory-half-media.service';

const exec = promisify(execFile);
const maxVideo = 100 * 1024 * 1024;
const maxPhoto = 20 * 1024 * 1024;
const binary = (name: 'ffmpeg' | 'ffprobe') => {
  const configured = name === 'ffmpeg' ? env().PROPERTY_VIDEO_FFMPEG : env().PROPERTY_VIDEO_FFPROBE;
  const scoped = '/opt/brokeriq/runtime/property-video/bin/' + name;
  return configured ?? (existsSync(scoped) ? scoped : name);
};

/** Only the media returned by a freshly authorized public gallery may enter this service. */
@Injectable()
export class InventoryGalleryPreviewService {
  private active = 0;
  private cache = new Map<string, Buffer>();
  constructor(
    private readonly storage: LocalStorageService,
    private readonly photos: PropertyPhotoService,
    private readonly half: InventoryHalfMediaService,
  ) {}

  async image(gallery: { photos: string[]; videos: string[] }) {
    if (this.active >= 2) throw new NotFoundException('Property preview is preparing. Retry shortly.');
    this.active++;
    try {
      const photo = gallery.photos[0],
        source = photo ?? gallery.videos[0];
      if (!source) throw new NotFoundException('Property preview unavailable');
      const kind = photo ? 'image/' : 'video/';
      const media = await this.source(source, kind);
      if (!media.contentType.startsWith(kind) || media.body.length > (photo ? maxPhoto : maxVideo)) throw new NotFoundException('Property preview unavailable');
      const hash = createHash('sha256').update('gallery-preview-v1:').update(media.body).digest('hex');
      const cached = this.cache.get(hash);
      if (cached) return cached;
      const frame = photo ? media.body : await this.frame(media.body);
      const result = await sharp(frame, { limitInputPixels: 20_000_000 })
        .rotate()
        .resize(1200, 630, { fit: 'contain', background: '#f7f5ff' })
        .jpeg({ quality: 82 })
        .toBuffer();
      if (this.cache.size >= 24) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(hash, result);
      return result;
    } catch {
      // No source URL, raw media, stderr or fallback to an unapproved original crosses this boundary.
      throw new NotFoundException('Property preview unavailable');
    } finally {
      this.active--;
    }
  }
  private async source(value: string, kind: 'image/' | 'video/') {
    const url = new URL(value),
      origin = new URL(env().PUBLIC_API_URL).origin;
    if (url.username || url.password || url.hash) throw new Error('Invalid source');
    if (url.origin === origin) {
      const half = /^\/api\/media\/property-half\/(.+)$/.exec(url.pathname);
      if (half) return this.half.read(decodeURIComponent(half[1]));
      const photo = /^\/api\/media\/property-photo\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
      if (photo && kind === 'image/') return { body: await this.photos.read(photo[1], 1200), contentType: 'image/webp' };
      const key = /^\/api\/media\/f\/(listing\/[A-Za-z0-9_-]{1,64}\/\d{6}\/[A-Za-z0-9]{20})$/.exec(url.pathname)?.[1];
      if (key) return this.storage.read(key, undefined, kind === 'image/' ? maxPhoto : maxVideo);
    }
    if (url.protocol !== 'https:' || url.origin !== 'https://res.cloudinary.com' || !/^\/[\w-]+\/(?:image|video)\/upload\//.test(url.pathname))
      throw new Error('Unsupported source');
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith(kind)) throw new Error('Unsupported media');
    const limit = kind === 'image/' ? maxPhoto : maxVideo;
    if (Number(response.headers.get('content-length') ?? 0) > limit) throw new Error('Source too large');
    const reader = response.body.getReader(),
      chunks: Buffer[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > limit) throw new Error('Source too large');
        chunks.push(Buffer.from(part.value));
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    return { body: Buffer.concat(chunks), contentType: response.headers.get('content-type')! };
  }
  private async frame(source: Buffer) {
    const work = await mkdtemp(join(tmpdir(), 'brokeriq-gallery-preview-'));
    try {
      const input = join(work, 'source'),
        output = join(work, 'preview.jpg');
      await writeFile(input, source, { mode: 0o600 });
      const formats = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi'];
      const probe = await exec(
        binary('ffprobe'),
        ['-v', 'error', ...formats, '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', input],
        { timeout: 5000, maxBuffer: 65536 },
      );
      const info = JSON.parse(probe.stdout),
        stream = info.streams?.[0],
        duration = Number(info.format?.duration);
      if (!stream || stream.width > 4096 || stream.height > 4096 || !Number.isFinite(duration) || duration <= 0 || duration > 600)
        throw new Error('Unsupported video');
      await exec(
        binary('ffmpeg'),
        [
          '-nostdin',
          '-v',
          'error',
          ...formats,
          '-threads',
          '1',
          '-i',
          input,
          '-an',
          '-sn',
          '-dn',
          '-map',
          '0:v:0',
          '-frames:v',
          '1',
          '-filter_threads',
          '1',
          '-vf',
          'scale=1200:1200:force_original_aspect_ratio=decrease',
          '-threads',
          '1',
          '-q:v',
          '3',
          '-y',
          output,
        ],
        { timeout: 8000, maxBuffer: 65536 },
      );
      return await readFile(output);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
}
