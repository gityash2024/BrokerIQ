import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { formatINR, PROPERTY_TYPE_LABELS, FURNISHING_LABELS, type SocialPropertyView } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { PropertyPhotoService } from '../../core/media/property-photo.service';
import { env } from '../../config/env';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
export const socialHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
@Injectable()
export class SocialSourceService {
  constructor(
    private readonly db: PrismaService,
    private readonly photos: PropertyPhotoService,
  ) {}
  async list(orgId: string, q = '') {
    const rows = await this.db.listing.findMany({
      where: {
        organizationId: orgId,
        ...SHAREABLE_LISTING,
        ...(q ? { AND: [{ OR: [{ title: { contains: q, mode: 'insensitive' } }, { propertyCode: { contains: q, mode: 'insensitive' } }] }] } : {}),
      },
      select: { id: true, title: true, propertyCode: true, coverUrl: true },
      orderBy: { updatedAt: 'desc' },
      take: 40,
    });
    return rows.map((r) => ({ id: r.id, title: r.title, propertyCode: r.propertyCode, coverUrl: r.coverUrl }));
  }
  async get(orgId: string, id: string): Promise<SocialPropertyView> {
    const l = await this.db.listing.findFirst({
      where: { id, organizationId: orgId, ...SHAREABLE_LISTING },
      include: { media: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }, locality: { select: { name: true } }, organization: { select: { name: true } } },
    });
    if (!l) throw new NotFoundException('Choose a current public listing in your firm');
    const absolute = (value: string) => {
      const u = new URL(value, env().PUBLIC_API_URL);
      const api = new URL(env().PUBLIC_API_URL);
      const allowed =
        (u.origin === api.origin &&
          (/^\/api\/media\/f\/listing\/[A-Za-z0-9_-]{1,64}\/\d{6}\/[A-Za-z0-9]{20}$/.test(u.pathname) ||
            /^\/api\/media\/property-photo\/[A-Za-z0-9_-]{35,3800}$/.test(u.pathname))) ||
        (u.origin === 'https://res.cloudinary.com' && /^\/[\w-]+\/(?:image|video)\/upload\//.test(u.pathname));
      if (!allowed || u.username || u.password) throw new BadRequestException('Unsupported public property media');
      return u.toString();
    };
    const media = l.media
      .map((m) => ({
        id: m.id,
        url: absolute(m.kind === 'PHOTO' ? (this.photos.url(m.url, l.propertyCode, l.organization?.name) ?? m.url) : m.url),
        kind: m.kind as 'PHOTO' | 'VIDEO',
      }))
      .filter((m) => ['PHOTO', 'VIDEO'].includes(m.kind));
    if (!media.length && l.coverUrl)
      media.push({ id: 'cover', url: absolute(this.photos.url(l.coverUrl, l.propertyCode, l.organization?.name) ?? l.coverUrl), kind: 'PHOTO' });
    if (l.videoUrl && !media.some((m) => m.kind === 'VIDEO' && m.url === l.videoUrl))
      media.push({ id: 'listing-video', url: absolute(l.videoUrl), kind: 'VIDEO' });
    const caption = [
      `${l.bedrooms ? l.bedrooms + ' BHK ' : ''}${PROPERTY_TYPE_LABELS[l.propertyType]} · ${l.locality.name}`,
      `Property ID: ${l.propertyCode}`,
      `${formatINR(l.price)}${l.purpose === 'RENT' ? '/month' : ''}`,
      l.furnishing ? FURNISHING_LABELS[l.furnishing] : null,
      `${env().PUBLIC_WEB_URL.replace(/\/$/, '')}/property/${l.slug}`,
    ]
      .filter(Boolean)
      .join('\n');
    return { id: l.id, title: l.title, propertyCode: l.propertyCode, caption, media, sourceHash: socialHash({ id: l.id, title: l.title, caption, media }) };
  }
}
