import { canUseBrokerChat, hasDelegatedAccess } from '@brokeriq/shared';
import { env } from '../../config/env';
import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Put,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators';
import { LocalStorageService, RESIZE_WIDTHS } from '../../core/media/local-storage.service';
import { PropertyPhotoService } from '../../core/media/property-photo.service';
import { PhotoBrandingService } from './photo-branding.service';
import { KycService } from '../../core/media/kyc.service';
import { CurrentUser, type RequestUser } from '../../common/decorators';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { renderKyc } from '../../core/media/kyc-render';
import { compatibleInboxPlayback } from './inbox-playback';
import { inboxDocumentText } from './inbox-document';

/** Upload + serve endpoints for the self-hosted media store (MEDIA_ROOT). */
@ApiExcludeController()
@Controller('media')
export class MediaController {
  constructor(
    private readonly store: LocalStorageService,
    private readonly branding: PhotoBrandingService,
    private readonly prisma: PrismaService,
    private readonly kyc: KycService,
    private readonly propertyPhotos: PropertyPhotoService,
  ) {}

  @Get('kyc/:id')
  async kycPreview(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query('render') render: string | undefined,
    @Query('page') page: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.kyc.preview(id, user);
    res.setHeader('Cache-Control', 'private, no-store');
    if (render === 'page') return res.json(await renderKyc(file, page));
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Length', file.body.length);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.end(file.body);
  }

  /** Body is the raw file; the signed token (from /me/uploads/sign) authorises exactly one key. */
  @Public()
  @Put('upload/:token')
  async upload(@Param('token') token: string, @Req() req: Request) {
    if (!this.store.enabled) throw new NotFoundException();
    const claims = this.store.verifyToken(token);
    const data = await this.branding.apply(claims.key, claims.ct, await readBody(req, claims.max));
    // Financial evidence keeps the exact original; all established listing/media transforms stay unchanged.
    const preserveEvidence = /^(?:paymentproof|dealdocument)\//.test(claims.key);
    const contentType = await this.store.store(claims.key, claims.ct, data, preserveEvidence);
    return { ok: true, key: claims.key, contentType };
  }

  @Public()
  @Get('property-photo/:token')
  async propertyPhoto(@Param('token') token: string, @Query('w') size: string | undefined, @Query('format') format: string | undefined, @Res() res: Response) {
    if (!this.store.enabled) throw new NotFoundException();
    const width = RESIZE_WIDTHS.find((value) => String(value) === size);
    let bytes: Buffer;
    try {
      bytes = await this.propertyPhotos.read(token, width);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new ServiceUnavailableException('Property photo could not be prepared');
    }
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (format === 'jpeg') return res.type('image/jpeg').send(await sharp(bytes).jpeg({ quality: 86 }).toBuffer());
    return res.type('image/webp').send(bytes);
  }

  @Public()
  @SkipThrottle()
  @Get('f/:kind/:owner/:month/:id')
  async serve(
    @Param() p: Record<string, string>,
    @Query('w') w: string | undefined,
    @Query('render') render: string | undefined,
    @Query('page') page: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!this.store.enabled || ['importattachment', 'rendition', 'propertyvideo', 'halfpreview', 'paymentproof', 'dealdocument'].includes(p.kind))
      throw new NotFoundException();
    const key = `${p.kind}/${p.owner}/${p.month}/${p.id}`;
    const width = p.kind === 'kyc' ? undefined : RESIZE_WIDTHS.find((x) => String(x) === w);
    const etag = `"${p.id}${width ? `-${width}` : ''}"`;
    const isPrivate = this.store.isPrivate(key);
    let kycDoc: { fileSha256: string | null } | null = null;
    if (isPrivate) {
      const user = (req as any).user;
      if (!user) throw new UnauthorizedException('Private media requires login');
      if (p.kind === 'whatsappattachment' && user.role !== 'SUPER_ADMIN') {
        const actor =
          user.role === 'SUB_BROKER_ADMIN'
            ? { ...user, delegatedPermissions: (req as Request & { delegatedPermissions?: string[] }).delegatedPermissions }
            : user;
        if (!canUseBrokerChat(actor) || !hasDelegatedAccess(actor, 'inbox', 'view')) throw new NotFoundException();
      }
      if (p.kind === 'kyc') kycDoc = await this.kyc.authorizeRaw(key, user);
      else if (p.kind === 'whatsappattachment' && user.id !== p.owner && user.role !== 'SUPER_ADMIN') {
        const url = env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/media/f/' + key;
        const attachment =
          user.orgId &&
          (await this.prisma.message.findFirst({
            where: {
              mediaUrl: url,
              conversation: {
                organizationId: user.orgId,
                channel: 'WHATSAPP',
                ...(user.role === 'BROKER_AGENT' ? { lead: { assignedToId: user.id, deletedAt: null } } : {}),
              },
            },
            select: { id: true },
          }));
        if (!attachment) throw new NotFoundException();
      } else if (user.role !== 'SUPER_ADMIN' && user.id !== p.owner && user.orgId !== p.owner) {
        const owner = await this.prisma.user.findUnique({ where: { id: p.owner }, select: { organizationId: true } });
        if (!user.orgId || owner?.organizationId !== user.orgId) throw new ForbiddenException('Private media belongs to another firm');
      }
    }
    res.setHeader('Cache-Control', isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable');
    res.setHeader('ETag', etag);
    if (!isPrivate && req.headers['if-none-match'] === etag) return res.status(304).end();

    let { contentType, body } = await this.store.read(key, width);
    if (kycDoc?.fileSha256 && !width && createHash('sha256').update(body).digest('hex') !== kycDoc.fileSha256)
      throw new ForbiddenException('KYC integrity check failed');
    if (p.kind === 'kyc' && render === 'page') return res.json(await renderKyc({ contentType, body }, page));
    // Incoming WhatsApp media historically uses putSource(), which stores it in scan.
    // Retain that bucket's existing firm authorization; never migrate or expose old files.
    const chatMedia = isPrivate && ['chat', 'whatsappattachment', 'scan'].includes(p.kind);
    // Metadata and PDF pages use the same firm/assignment authorization as the original bytes.
    if (chatMedia && render === 'info') return res.json({ contentType, bytes: body.length });
    if (chatMedia && render === 'text') return res.json(inboxDocumentText(contentType, body));
    if (chatMedia && render === 'page') {
      if (contentType.split(';')[0].trim() !== 'application/pdf') throw new BadRequestException('Page preview requires a PDF attachment');
      return res.json(await renderKyc({ contentType: 'application/pdf', body }, page));
    }
    if (chatMedia && render === 'playback') ({ contentType, body } = await compatibleInboxPlayback(contentType, body));
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', body.length);
    // Native players request byte ranges when loading/seeking. Never bypass the authorization above.
    if (chatMedia && /^(audio|video)\//.test(contentType)) {
      res.setHeader('Accept-Ranges', 'bytes');
      const rangeHeader = req.headers.range;
      if (rangeHeader && (!req.headers['if-range'] || req.headers['if-range'] === etag)) {
        const range = chatMediaRange(rangeHeader, body.length);
        if (!range) {
          res.setHeader('Content-Range', `bytes */${body.length}`);
          res.setHeader('Content-Length', 0);
          return res.status(416).end();
        }
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${body.length}`);
        res.setHeader('Content-Length', range.end - range.start + 1);
        return res.status(206).end(body.subarray(range.start, range.end + 1));
      }
    }
    // Only images / video / PDF render inline; anything else (svg, html, docs) is downloaded with sandbox.
    if (!/^(image\/(webp|jpeg|png|gif|avif)|video\/|audio\/|application\/pdf)/.test(contentType)) {
      res.setHeader('Content-Disposition', 'attachment');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    return res.end(body);
  }
}

/** One bounded range is sufficient for native audio/video; multipart requests are rejected. */
export function chatMediaRange(value: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return null;
  const start = first === null ? Math.max(0, size - last!) : first;
  const end = first === null || last === null ? size - 1 : Math.min(last, size - 1);
  return start >= 0 && start < size && end >= start ? { start, end } : null;
}

function readBody(req: Request, max: number): Promise<Buffer> {
  if (Buffer.isBuffer((req as any).body) && (req as any).body.length) return Promise.resolve((req as any).body);
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > max) return Promise.reject(new PayloadTooLargeException(`File ${Math.round(max / 1048576)}MB से बड़ी है`));
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new PayloadTooLargeException(`File ${Math.round(max / 1048576)}MB से बड़ी है`));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
