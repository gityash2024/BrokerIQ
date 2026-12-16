import { Injectable, NotFoundException } from '@nestjs/common';
import type { Furnishing } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_LISTING_ORIGIN } from '../listings/public-listing-scope';

const MIN_SAMPLES = 3;
const FURNISHING_MIN = 5;
const LOOKBACK_DAYS = 365;

type Comparable = { price: number; furnishing: Furnishing | null; _count: { _all: number } };
const count = (rows: Comparable[]) => rows.reduce((sum, row) => sum + row._count._all, 0);

function percentile(sorted: Comparable[], size: number, p: number) {
  const index = (size - 1) * p;
  const priceAt = (rank: number) => {
    for (const row of sorted) {
      if (rank < row._count._all) return row.price;
      rank -= row._count._all;
    }
    return sorted.at(-1)!.price;
  };
  const lower = Math.floor(index);
  const a = priceAt(lower);
  return Math.round(a + (priceAt(Math.ceil(index)) - a) * (index - lower));
}

@Injectable()
export class FairRentService {
  constructor(private readonly prisma: PrismaService) {}

  async estimate(q: { localityId: string; bedrooms: number; furnishing?: Furnishing | null; price?: number | null }) {
    const now = new Date();
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000);
    const base = await this.prisma.$transaction(
      async (tx) => {
        const locality = await tx.locality.findUnique({ where: { id: q.localityId, isActive: true }, select: { id: true, name: true, zone: true } });
        if (!locality) throw new NotFoundException('Locality नहीं मिली');
        const fetch = (localityIds: string[]) =>
          tx.listing.groupBy({
            by: ['price', 'furnishing'],
            where: {
              purpose: 'RENT',
              category: 'RESIDENTIAL',
              deletedAt: null,
              status: { in: ['ACTIVE', 'RENTED', 'EXPIRED', 'ARCHIVED'] },
              publishedAt: { gte: since, lte: now },
              bedrooms: q.bedrooms,
              localityId: { in: localityIds },
              price: { gt: 1000 },
              AND: [PUBLIC_LISTING_ORIGIN, { OR: [{ organizationId: null }, { organization: { status: 'ACTIVE' } }] }],
            },
            orderBy: { price: 'asc' },
            _count: { _all: true },
          });
        let scope: 'LOCALITY' | 'ZONE' = 'LOCALITY';
        let rows = await fetch([locality.id]);
        if (count(rows) < MIN_SAMPLES && locality.zone) {
          const zone = await tx.locality.findMany({ where: { zone: locality.zone, isActive: true }, select: { id: true } });
          rows = await fetch(zone.map((item) => item.id));
          scope = 'ZONE';
        }
        const furnishingRows = q.furnishing ? rows.filter((row) => row.furnishing === q.furnishing) : [];
        const furnishingApplied = count(furnishingRows) >= FURNISHING_MIN;
        const comparable = furnishingApplied ? furnishingRows : rows;
        const samples = count(comparable);
        const enough = samples >= MIN_SAMPLES;
        return {
          locality: locality.name,
          zone: locality.zone,
          bedrooms: q.bedrooms,
          scope,
          furnishingApplied,
          requestedFurnishing: q.furnishing ?? null,
          samples,
          enough,
          lookbackDays: LOOKBACK_DAYS,
          median: enough ? percentile(comparable, samples, 0.5) : 0,
          p25: enough ? percentile(comparable, samples, 0.25) : 0,
          p75: enough ? percentile(comparable, samples, 0.75) : 0,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    let verdict: 'LOW' | 'FAIR' | 'HIGH' | null = null;
    if (base.enough && q.price) verdict = q.price < base.p25 * 0.97 ? 'LOW' : q.price > base.p75 * 1.03 ? 'HIGH' : 'FAIR';
    return { ...base, verdict };
  }
}
