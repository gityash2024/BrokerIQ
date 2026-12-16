import { BadRequestException, Injectable, Logger, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import sharp from 'sharp';
import { normalizeIndianPhone, PHOTO_EDIT_MAX_BYTES, photoBrandingSchema, type PhotoBranding, type PhotoEditOptions } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { FeaturesService } from '../../core/features/features.service';

const CACHE_MS = 60_000;
const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);

/**
 * Firm branding for listing photos (free, done on our own server with sharp):
 * auto-enhance (levels, colour, sharpness) and a text watermark with the firm's name.
 * Applied once at upload time, so every copy of the photo — site, share kit, portals — carries it.
 */
@Injectable()
export class PhotoBrandingService {
  private batches = 0;
  private readonly logger = new Logger(PhotoBrandingService.name);
  private cache = new Map<string, { at: number; value: (PhotoBranding & { firm: string }) | null }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeaturesService,
  ) {}

  invalidate(orgId: string) {
    this.cache.delete(orgId);
  }

  private async settingsFor(orgId: string) {
    const hit = this.cache.get(orgId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, photoBranding: true } });
    const parsed = org?.photoBranding ? photoBrandingSchema.safeParse(org.photoBranding) : null;
    const value = org && parsed?.success && (parsed.data.watermark || parsed.data.enhance) ? { ...parsed.data, firm: org.name } : null;
    this.cache.set(orgId, { at: Date.now(), value });
    return value;
  }

  /** Returns the branded image for listing photo uploads, or the original bytes when nothing applies. */
  async apply(key: string, contentType: string, data: Buffer): Promise<Buffer> {
    const [kind, owner] = key.split('/');
    if (kind !== 'listing' || !/^image\/(jpe?g|png|webp|heic|heif|avif)$/i.test(contentType)) return data;
    if (!(await this.features.isEnabled('photo_branding'))) return data;
    const cfg = await this.settingsFor(owner);
    if (!cfg) return data;
    try {
      // The property rendition adds the two labels once the photo is attached.
      return cfg.enhance ? await this.render(data, { ...cfg, watermark: false }) : data;
    } catch (e) {
      this.logger.warn(`branding skipped for ${key}: ${(e as Error).message}`);
      return data;
    }
  }

  async editBatch(orgId: string, files: { name: string; base64: string }[], settings: PhotoBranding, options: PhotoEditOptions) {
    if (this.batches >= 3) throw new ServiceUnavailableException('Photo processing is busy. Retry shortly.');
    this.batches++;
    try {
      const org = await this.prisma.organization.findUniqueOrThrow({
        where: { id: orgId },
        select: { name: true, phone: true, whatsapp: true },
      });
      const contact = options.includeContact ? normalizeIndianPhone(org.whatsapp ?? org.phone) : null;
      if (options.includeContact && !contact) throw new BadRequestException('Add a public firm phone before including contact details');
      const decoded = files.map((file) => ({ name: file.name, bytes: Buffer.from(file.base64, 'base64') }));
      if (decoded.reduce((total, file) => total + file.bytes.length, 0) > PHOTO_EDIT_MAX_BYTES) {
        throw new PayloadTooLargeException('Choose a photo batch under 12 MB');
      }
      const results: { name: string; base64: string; bytes: number }[] = [];
      for (const { name, bytes } of decoded) {
        const meta = await sharp(bytes, { limitInputPixels: 36_000_000 })
          .metadata()
          .catch(() => null);
        if (!meta || !['jpeg', 'png', 'webp', 'heif'].includes(meta.format ?? '') || (meta.pages ?? 1) > 1) {
          throw new BadRequestException(`"${name}" is not a supported property photo`);
        }
        const output = await this.render(bytes, { ...settings, firm: org.name }, options, contact).catch(() => null);
        if (!output) throw new BadRequestException(`Could not open "${name}"`);
        results.push({ name: name.replace(/\.[^.]+$/, '') + '-edited.jpg', base64: output.toString('base64'), bytes: output.length });
      }
      return { files: results };
    } finally {
      this.batches--;
    }
  }

  async render(data: Buffer, cfg: PhotoBranding & { firm: string }, edit?: PhotoEditOptions, contact?: string | null): Promise<Buffer> {
    const angle = edit?.rotation ?? 0;
    const source = sharp(data, { failOn: 'none', limitInputPixels: 36_000_000 }).autoOrient();
    const oriented = angle ? await source.rotate(angle).png().toBuffer() : null;
    let img = oriented ? sharp(oriented, { limitInputPixels: 36_000_000 }) : source;
    if (edit) {
      const aspect = { original: null, square: [1, 1], landscape: [4, 3], portrait: [3, 4] }[edit.crop];
      if (aspect) {
        const dimensions = (await img.metadata()).autoOrient;
        const scale = Math.floor(Math.min(dimensions.width / aspect[0], dimensions.height / aspect[1], 1600 / Math.max(...aspect)));
        if (scale < 1) throw new BadRequestException('Photo is too small for the selected crop');
        img = img.resize({ width: scale * aspect[0], height: scale * aspect[1], fit: 'cover', withoutEnlargement: true });
      } else {
        img = img.resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true });
      }
    }
    if (cfg.enhance)
      img = img
        .normalise({ lower: 1, upper: 99 })
        .modulate({ saturation: 1.12, brightness: edit?.brightness ?? 1.02 })
        .sharpen({ sigma: 0.8 });
    else if (edit?.brightness && edit.brightness !== 1) img = img.modulate({ brightness: edit.brightness });
    const quality = edit?.quality ?? 92;
    const base = await img.jpeg({ quality }).toBuffer({ resolveWithObject: true });
    if (!cfg.watermark && !contact) return base.data;

    const { width, height } = base.info;
    const size = Math.max(1, Math.round(Math.min(width, height) * 0.045));
    const pad = Math.max(1, Math.round(size * 0.6));
    const margin = Math.max(0, Math.round(size * 0.8));
    const text = [cfg.watermark ? cfg.text?.trim() || cfg.firm : '', contact].filter(Boolean).join(' · ').slice(0, 92);
    const permittedWidth = Math.max(1, width - margin * 2);
    const maximumChars = Math.max(1, Math.floor((permittedWidth - pad * 2) / (size * 0.64)));
    const chars = Array.from(text);
    const label = chars.length > maximumChars ? chars.slice(0, maximumChars - 1).join('') + '…' : text;
    const boxW = Math.min(permittedWidth, Math.round(Array.from(label).length * size * 0.64) + pad * 2);
    const boxH = Math.min(height, Math.max(1, Math.round(size * 1.7)));
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${boxW}" height="${boxH}">` +
        `<rect width="100%" height="100%" rx="${Math.round(size * 0.35)}" fill="#000" fill-opacity="${(cfg.opacity * 0.55).toFixed(2)}"/>` +
        `<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-weight="700" ` +
        `font-size="${size}" fill="#fff" fill-opacity="${Math.min(1, cfg.opacity + 0.35).toFixed(2)}">${xml(label)}</text></svg>`,
    );
    const placement =
      cfg.position === 'center'
        ? { gravity: 'center' }
        : {
            left: cfg.position.endsWith('l') ? Math.min(margin, width - boxW) : Math.max(0, width - boxW - margin),
            top: cfg.position.startsWith('t') ? Math.min(margin, height - boxH) : Math.max(0, height - boxH - margin),
          };
    return sharp(base.data)
      .composite([{ input: svg, ...placement }])
      .jpeg({ quality })
      .toBuffer();
  }
}
