import { BadRequestException, ConflictException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import { dirname, join } from 'path';
import { promisify } from 'util';
import { brotliCompress, brotliDecompress, constants as zlib } from 'zlib';
import sharp from 'sharp';
import { env } from '../../config/env';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { shortCode } from '../../common/utils';
import type { UploadKind } from './media.service';

const brotli = promisify(brotliCompress);
const unbrotli = promisify(brotliDecompress);

const MAGIC = Buffer.from('BIQ1');
const FLAG_BROTLI = 1;
const MB = 1024 * 1024;

/** Kinds whose files must never be cached by browsers / Cloudflare. */
export const PRIVATE_KINDS: readonly UploadKind[] = [
  'scan',
  'chat',
  'inspection',
  'kyc',
  'propertyvideo',
  'whatsappattachment',
  'paymentproof',
  'tokenproof',
  'dealdocument',
];
/** Widths the API resizes to on `?w=` — a fixed set keeps the CDN cache small. */
export const RESIZE_WIDTHS = [320, 480, 800, 1200] as const;

const KEY_RE = /^([a-z]+)\/([A-Za-z0-9_-]{1,64})\/(\d{6})\/([A-Za-z0-9]{20})$/;

interface UploadClaims {
  key: string;
  ct: string;
  max: number;
  exp: number;
}

/**
 * Server-disk media store (self-hosted deployments, enabled by MEDIA_ROOT).
 *
 * Every file is shrunk before it is written — photos become metadata-free WebP, other
 * documents are brotli'd when that helps — and then sealed with AES-256-GCM using a key
 * derived from ENCRYPTION_MASTER_KEY. On-disk layout: MEDIA_ROOT/<kind>/<owner>/<yyyymm>/<id>.
 *
 * File format: "BIQ1" | flags(1) | ctLen(1) | contentType | iv(12) | tag(16) | ciphertext.
 * The magic/flags/contentType prefix is authenticated as AAD.
 */
@Injectable()
export class LocalStorageService {
  private readonly root = env().MEDIA_ROOT;
  private readonly master = Buffer.from(env().ENCRYPTION_MASTER_KEY, 'hex');
  private readonly fileKey = Buffer.from(hkdfSync('sha256', this.master, 'brokeriq', 'brokeriq-media-v1', 32));
  private readonly tokenKey = Buffer.from(hkdfSync('sha256', this.master, 'brokeriq', 'brokeriq-media-token-v1', 32));

  get enabled() {
    return !!this.root;
  }

  /** Same contract as the S3 branch of MediaService.sign: client PUTs the bytes, then uses publicUrl. */
  presign(kind: UploadKind, contentType: string, ownerId: string) {
    const key = this.newKey(kind, ownerId);
    const claims: UploadClaims = {
      key,
      ct: contentType,
      max: ['paymentproof', 'tokenproof', 'dealdocument'].includes(kind)
        ? 10 * MB
        : kind === 'whatsappattachment'
          ? (contentType.startsWith('image/') ? 5 : 16) * MB
          : maxBytesFor(contentType),
      exp: Date.now() + 10 * 60_000,
    };
    const api = apiBase();
    return {
      provider: 'local' as const,
      method: 'PUT' as const,
      uploadUrl: `${api}/api/media/upload/${this.signToken(claims)}`,
      headers: { 'Content-Type': contentType },
      publicUrl: `${api}/api/media/f/${key}`,
      key,
      maxBytes: claims.max,
    };
  }

  verifyToken(token: string): UploadClaims {
    const [body, sig] = token.split('.');
    if (!body || !sig) throw new BadRequestException('Invalid upload token');
    const expected = createHmac('sha256', this.tokenKey).update(body).digest();
    const given = Buffer.from(sig, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new BadRequestException('Invalid upload token');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as UploadClaims;
    if (claims.exp < Date.now()) throw new BadRequestException('Upload link expired, please retry');
    if (!KEY_RE.test(claims.key)) throw new BadRequestException('Invalid upload token');
    return claims;
  }

  /** Compress + encrypt + atomically write. Returns the stored (possibly converted) content type. */
  async store(key: string, contentType: string, data: Buffer, preserveSource = false): Promise<string> {
    if (!data.length) throw new BadRequestException('Empty file');
    let ct = contentType.toLowerCase();
    let body: Buffer = data;
    let flags = 0;

    if (isRasterImage(ct) && !preserveSource) {
      // rotate() applies EXIF orientation; sharp drops EXIF/GPS metadata by default.
      const webp = await sharp(data, { failOn: 'none' })
        .rotate()
        .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer()
        .catch(() => null);
      if (webp) {
        body = webp;
        ct = 'image/webp';
      }
    } else if (!ct.startsWith('video/') && !ct.startsWith('audio/')) {
      const packed = await brotli(data, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9, [zlib.BROTLI_PARAM_SIZE_HINT]: data.length } });
      if (packed.length < data.length * 0.95) {
        body = packed;
        flags |= FLAG_BROTLI;
      }
    }

    const ctBuf = Buffer.from(ct.slice(0, 255), 'utf8');
    const prefix = Buffer.concat([MAGIC, Buffer.from([flags, ctBuf.length]), ctBuf]);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.fileKey, iv);
    cipher.setAAD(prefix);
    const enc = Buffer.concat([cipher.update(body), cipher.final()]);
    const out = Buffer.concat([prefix, iv, cipher.getAuthTag(), enc]);

    const path = this.pathFor(key);
    await fs.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, out, { mode: 0o600 });
    if (
      key.startsWith('kyc/') ||
      key.startsWith('propertyvideo/') ||
      key.startsWith('whatsappattachment/') ||
      key.startsWith('paymentproof/') ||
      key.startsWith('tokenproof/') ||
      key.startsWith('dealdocument/') ||
      key.startsWith('rawphoto/')
    ) {
      // A still-valid signed PUT must not replace a document already under review.
      try {
        await fs.link(tmp, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const existing = await this.read(key);
        const plain = flags & FLAG_BROTLI ? await unbrotli(body) : body;
        if (existing.contentType !== ct || !existing.body.equals(plain))
          throw new ConflictException('Upload पहले पूरी हो चुकी है। Replacement के लिए नया upload शुरू करें।');
      } finally {
        await fs.unlink(tmp).catch(() => undefined);
      }
    } else await fs.rename(tmp, path);
    return ct;
  }

  async preserveListingPhotoOriginal(key: string, contentType: string, body: Buffer) {
    if (!KEY_RE.test(key) || !key.startsWith('listing/')) throw new BadRequestException('Invalid listing upload');
    const id = createHash('sha256').update(key).update(body).digest('hex').slice(0, 20);
    const privateKey = key.replace(/^listing\//, 'rawphoto/').replace(/[^/]+$/, id);
    await this.store(privateKey, contentType, body, true);
  }

  /** Decrypt + decompress; optionally downscale a stored image to one of RESIZE_WIDTHS. */
  async read(key: string, width?: number, maxBytes?: number): Promise<{ contentType: string; body: Buffer }> {
    if (!KEY_RE.test(key)) throw new NotFoundException();
    if (maxBytes != null && (await fs.stat(this.pathFor(key))).size > maxBytes + 512) throw new NotFoundException('Media exceeds preview limit');
    const raw = await fs.readFile(this.pathFor(key)).catch(() => null);
    if (!raw || raw.length < 6 || !raw.subarray(0, 4).equals(MAGIC)) throw new NotFoundException();
    const flags = raw[4];
    const ctLen = raw[5];
    const prefixLen = 6 + ctLen;
    const contentType = raw.subarray(6, prefixLen).toString('utf8');
    const iv = raw.subarray(prefixLen, prefixLen + 12);
    const tag = raw.subarray(prefixLen + 12, prefixLen + 28);
    const decipher = createDecipheriv('aes-256-gcm', this.fileKey, iv);
    decipher.setAAD(raw.subarray(0, prefixLen));
    decipher.setAuthTag(tag);
    let body: Buffer = Buffer.concat([decipher.update(raw.subarray(prefixLen + 28)), decipher.final()]);
    if (flags & FLAG_BROTLI)
      body = await unbrotli(body, maxBytes == null ? undefined : { maxOutputLength: maxBytes }).catch((error) => {
        if (maxBytes != null) throw new NotFoundException('Media exceeds preview limit');
        throw error;
      });
    if (maxBytes != null && body.length > maxBytes) throw new NotFoundException('Media exceeds preview limit');

    if (width && contentType === 'image/webp') {
      body = await sharp(body).resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    }
    return { contentType, body };
  }

  async remove(key: string) {
    if (!KEY_RE.test(key) || !key.startsWith('propertyvideo/')) throw new NotFoundException();
    await fs.rm(this.pathFor(key), { force: true });
  }

  async removeConnectRecording(key: string, organizationId: string) {
    if (!KEY_RE.test(key) || !key.startsWith(`scan/${organizationId}/`)) throw new NotFoundException();
    await fs.rm(this.pathFor(key), { force: true });
  }

  /** Server-side upload of a base64 data URL (AI listing scanner). */
  async putSource(data: Buffer, contentType: string, ownerId: string): Promise<string> {
    if (!this.enabled)
      throw new IntegrationNotConfiguredException(
        'private_storage',
        'Private source storage requires server MEDIA_ROOT configuration. Original content was not imported.',
      );
    const key = this.newKey('scan', ownerId);
    await this.store(key, contentType, data, true);
    return key;
  }

  /** Derived attachment key is stable across import retries and can only be read via the import ACL. */
  async putImportAttachment(data: Buffer, contentType: string, batchId: string, createdAt: Date): Promise<string> {
    if (!this.enabled) throw new IntegrationNotConfiguredException('private_storage');
    const month = createdAt.toISOString().slice(0, 7).replace('-', '');
    const id = createHmac('sha256', this.fileKey).update(contentType).update('\0').update(data).digest('hex').slice(0, 20);
    const key = `importattachment/${batchId}/${month}/${id}`;
    if (!KEY_RE.test(key)) throw new BadRequestException('Invalid attachment key');
    await this.store(key, contentType, data, true);
    return key;
  }

  /** Checksum-preserving KYC migration; caller performs authorization and records the hash. */
  async putKyc(data: Buffer, contentType: string, ownerId: string): Promise<string> {
    if (!this.enabled) throw new IntegrationNotConfiguredException('private_storage');
    const key = this.newKey('kyc', ownerId);
    await this.store(key, contentType, data, true);
    return key;
  }

  async putDataUrl(dataUrl: string, kind: UploadKind, ownerId: string): Promise<string> {
    const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(dataUrl);
    if (!m) throw new BadRequestException('Invalid image');
    const data = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8');
    if (kind === 'kyc' && !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(m[1]))
      throw new BadRequestException('Unsupported KYC file type');
    if (data.length > maxBytesFor(m[1])) throw new PayloadTooLargeException('File too large');
    const key = this.newKey(kind, ownerId);
    await this.store(key, m[1], data);
    return `${apiBase()}/api/media/f/${key}`;
  }

  isPrivate(key: string) {
    const kind = key.split('/')[0];
    return kind === 'importattachment' || kind === 'rawphoto' || PRIVATE_KINDS.includes(kind as UploadKind);
  }

  private newKey(kind: UploadKind, ownerId: string) {
    const owner = ownerId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'anon';
    const d = new Date();
    const month = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return `${kind}/${owner}/${month}/${shortCode(20).padEnd(20, '0')}`;
  }

  private pathFor(key: string) {
    return join(this.root!, key);
  }

  private signToken(claims: UploadClaims) {
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${body}.${createHmac('sha256', this.tokenKey).update(body).digest('base64url')}`;
  }
}

function apiBase() {
  return env().PUBLIC_API_URL.replace(/\/$/, '');
}

function isRasterImage(ct: string) {
  return ct.startsWith('image/') && !['image/gif', 'image/svg+xml'].includes(ct);
}

export function maxBytesFor(ct: string) {
  if (ct.startsWith('video/')) return 100 * MB;
  if (ct.startsWith('image/')) return 20 * MB;
  return 25 * MB;
}
