import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LISTING_CARD_SELECT } from '../listings/listings.service';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { randomToken } from '../../common/utils';
import { env } from '../../config/env';

const web = () => env().PUBLIC_WEB_URL.replace(/\/$/, '');
const COMPARE_FIELDS = {
  ...LISTING_CARD_SELECT,
  securityDeposit: true,
  maintenance: true,
  bathrooms: true,
  balconies: true,
  parking: true,
  facing: true,
  ageYears: true,
  availableFrom: true,
  amenities: true,
  isVerified: true,
  visitVerifiedAt: true,
} as const;

/** Side-by-side comparison of public listings and a read-only link to a user's saved homes. */
@Injectable()
export class ShortlistService {
  constructor(private readonly prisma: PrismaService) {}

  async compare(ids: string[]) {
    const unique = [...new Set(ids)].slice(0, 4);
    if (unique.length < 2) throw new BadRequestException('कम से कम 2 properties चुनें');
    const rows = await this.prisma.listing.findMany({
      where: { id: { in: unique }, ...SHAREABLE_LISTING, AND: [{ OR: [{ organizationId: null }, { organization: { status: 'ACTIVE' } }] }] },
      select: COMPARE_FIELDS,
    });
    return unique.map((id) => rows.find((r) => r.id === id)).filter(Boolean);
  }

  async share(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId + ':saved-shortlist'}, 0))`;
      const s = await tx.shortlistShare.upsert({ where: { userId }, create: { userId, token: randomToken(12) }, update: {} });
      return { url: `${web()}/shortlist/${s.token}`, token: s.token };
    });
  }

  async revoke(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId + ':saved-shortlist'}, 0))`;
      await tx.shortlistShare.deleteMany({ where: { userId } });
      return { ok: true };
    });
  }

  async status(userId: string) {
    const share = await this.prisma.shortlistShare.findUnique({ where: { userId }, select: { token: true } });
    return { url: share ? `${web()}/shortlist/${share.token}` : null };
  }

  /** Live view of the owner's saved homes (only public, live listings; nothing about the user except first name). */
  async view(token: string) {
    const s = await this.prisma.shortlistShare.findUnique({ where: { token } });
    if (!s) throw new NotFoundException('यह link बंद हो चुका है');
    const owner = await this.prisma.user.findFirst({ where: { id: s.userId, deletedAt: null, status: 'ACTIVE' }, select: { name: true } });
    if (!owner) throw new NotFoundException('यह link बंद हो चुका है');
    const saved = await this.prisma.savedListing.findMany({
      where: { userId: s.userId, listing: { ...SHAREABLE_LISTING, AND: [{ OR: [{ organizationId: null }, { organization: { status: 'ACTIVE' } }] }] } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { listing: { select: LISTING_CARD_SELECT } },
    });
    const opened = await this.prisma.shortlistShare.updateMany({ where: { id: s.id, token }, data: { opens: { increment: 1 } } });
    if (!opened.count) throw new NotFoundException('यह link बंद हो चुका है');
    return {
      by: owner.name.trim().split(/\s+/)[0],
      listings: saved.map(({ listing }) => {
        const { latitude: _latitude, longitude: _longitude, tokenReceivedAt: _token, ...publicCard } = listing;
        return publicCard;
      }),
    };
  }
}
