import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { FURNISHING_LABELS, PROPERTY_TYPE_LABELS, hasDelegatedAccess } from '@brokeriq/shared';
import type { Prisma } from '@prisma/client';
import { FeaturesService } from '../../core/features/features.service';
import { LeadsService } from '../leads/leads.service';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { PrismaService } from '../../prisma/prisma.service';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { randomToken } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { pdfImage, pdfMoney, pdfText, renderPdf } from '../../common/pdf';
import { env } from '../../config/env';

const api = () => env().PUBLIC_API_URL.replace(/\/$/, '');
const web = () => env().PUBLIC_WEB_URL.replace(/\/$/, '');

/** Branded side-by-side PDF of 2–5 listings that a broker sends to a client (public via an unguessable token). */
@Injectable()
export class ComparisonService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: LocalStorageService,
    private readonly leads: LeadsService,
    private readonly features: FeaturesService,
  ) {}

  async create(user: RequestUser, orgId: string, listingIds: string[], leadId: string | null | undefined, expiresInDays: number) {
    const ids = [...new Set(listingIds)];
    if (ids.length < 2) throw new BadRequestException('कम से कम 2 अलग properties चुनें');
    const scope = await this.listings(ids);
    const leadScope = this.leadScope(user);
    const comparison = await this.prisma.$transaction(async (tx) => {
      if ((await tx.listing.count({ where: scope })) !== ids.length) throw new BadRequestException('कुछ properties अब live नहीं हैं — दोबारा चुनें');
      if (leadId && !(await tx.lead.findFirst({ where: { ...leadScope, id: leadId }, select: { id: true } }))) throw new NotFoundException('Lead नहीं मिली');
      const row = await tx.comparison.create({
        data: {
          organizationId: orgId,
          leadId: leadId ?? null,
          createdById: user.id,
          listingIds: ids,
          token: randomToken(18),
          expiresAt: new Date(Date.now() + expiresInDays * 86_400_000),
        },
      });
      if (leadId) {
        await tx.activity.create({
          data: { organizationId: orgId, leadId, userId: user.id, type: 'PROPERTY_SHARED', content: `📊 ${ids.length} properties की comparison PDF बनाई` },
        });
      }
      return row;
    });
    return this.present(comparison);
  }

  async list(user: RequestUser, orgId: string, leadId?: string) {
    const records = await this.prisma.comparison.findMany({ where: this.scope(user, orgId, leadId), orderBy: { createdAt: 'desc' }, take: 30 });
    return records.map((record) => this.present(record));
  }

  async revoke(user: RequestUser, orgId: string, id: string) {
    const scope = { ...this.scope(user, orgId), id };
    const result = await this.prisma.comparison.updateMany({ where: { ...scope, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!result.count && !(await this.prisma.comparison.count({ where: scope }))) throw new NotFoundException();
    return { ok: true };
  }

  private leadScope(user: RequestUser): Prisma.LeadWhereInput {
    if (!hasDelegatedAccess(user, 'leads', 'view')) throw new NotFoundException('Lead नहीं मिली');
    return this.leads.scope(user);
  }

  private scope(user: RequestUser, organizationId: string, leadId?: string): Prisma.ComparisonWhereInput {
    const leadScope = this.leadScope(user);
    return {
      organizationId,
      ...(leadId ? { leadId } : {}),
      ...(user.role === 'BROKER_AGENT'
        ? {
            createdById: user.id,
            OR: [{ leadId: null }, { lead: leadScope }],
          }
        : {}),
    };
  }

  private async listings(ids: string[]): Promise<Prisma.ListingWhereInput> {
    return { ...SHAREABLE_LISTING, id: { in: ids }, ...((await this.features.rentalOnly()) ? { purpose: 'RENT' } : {}) };
  }

  private present<T extends { token: string; revokedAt: Date | null; expiresAt: Date | null }>(row: T) {
    const available = !row.revokedAt && (!row.expiresAt || row.expiresAt.getTime() > Date.now());
    return { ...row, pdfUrl: available ? `${api()}/api/public/comparisons/${row.token}/pdf` : null };
  }

  async pdf(token: string): Promise<Buffer> {
    const live = () => ({ token, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });
    const c = await this.prisma.comparison.findFirst({
      where: { ...live(), organization: { status: 'ACTIVE' } },
      include: { organization: { select: { name: true, phone: true, whatsapp: true, email: true, reraNumber: true } } },
    });
    if (!c) throw new NotFoundException();
    if (c.createdById) {
      const creator = await this.prisma.user.findFirst({
        where: { id: c.createdById, organizationId: c.organizationId, status: 'ACTIVE', deletedAt: null },
        select: { role: true, delegatedPermissions: true },
      });
      if (!creator || !hasDelegatedAccess(creator, 'leads', 'view')) throw new NotFoundException();
      if (
        creator.role === 'BROKER_AGENT' &&
        c.leadId &&
        !(await this.prisma.lead.count({
          where: { id: c.leadId, organizationId: c.organizationId, assignedToId: c.createdById, deletedAt: null },
        }))
      )
        throw new NotFoundException();
    }
    const visibility = await this.listings(c.listingIds);
    const rows = await this.prisma.listing.findMany({
      where: visibility,
      select: {
        id: true,
        slug: true,
        refNo: true,
        coverUrl: true,
        purpose: true,
        propertyType: true,
        price: true,
        priceNegotiable: true,
        securityDeposit: true,
        maintenance: true,
        bedrooms: true,
        superArea: true,
        builtUpArea: true,
        carpetArea: true,
        furnishing: true,
        floor: true,
        totalFloors: true,
        bathrooms: true,
        parking: true,
        availableFrom: true,
        amenities: true,
        locality: { select: { name: true } },
      },
    });
    const listings = c.listingIds.map((id) => rows.find((r) => r.id === id)).filter((l): l is (typeof rows)[number] => !!l);
    if (listings.length !== c.listingIds.length || listings.length < 2) throw new NotFoundException('Some properties are no longer available');
    const safePhoto = (value: string | null) => {
      if (!value) return null;
      try {
        const url = new URL(value);
        if (url.username || url.password) return null;
        const local = url.origin === new URL(api()).origin && /^\/api\/media\/f\/listing\/[A-Za-z0-9_-]+\/\d{6}\/[A-Za-z0-9]{20}$/.test(url.pathname);
        const cloud = url.origin === 'https://res.cloudinary.com' && /^\/[\w-]+\/image\/upload\//.test(url.pathname);
        return local || cloud ? url.href : null;
      } catch {
        return null;
      }
    };
    const photos = await Promise.all(listings.map((item) => pdfImage(this.store, safePhoto(item.coverUrl), 480, 320)));
    const org = c.organization;
    const pdf = await renderPdf(
      (doc) => {
        const left = doc.page.margins.left;
        const width = doc.page.width - left - doc.page.margins.right;
        doc
          .font('B')
          .fontSize(18)
          .fillColor('#4F46E5')
          .text(pdfText(org.name) || 'BrokerIQ');
        doc.font('R').fontSize(9).fillColor('#475569');
        doc.text([org.phone ?? org.whatsapp, org.email, org.reraNumber ? `RERA ${org.reraNumber}` : null].filter(Boolean).join('  |  '));
        doc.moveDown(0.6).font('B').fontSize(13).fillColor('#0f172a').text('Property comparison');
        doc
          .font('R')
          .fontSize(9)
          .fillColor('#475569')
          .text(`${c.createdAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`);
        doc.moveDown(0.8);

        const labelW = 120;
        const colW = (width - labelW) / listings.length;
        // Photos
        const top = doc.y;
        listings.forEach((_, i) => {
          const x = left + labelW + i * colW + 4;
          const img = photos[i];
          if (img) doc.image(img, x, top, { fit: [colW - 8, (colW - 8) * 0.66], align: 'center' });
          else doc.rect(x, top, colW - 8, (colW - 8) * 0.66).fill('#E2E8F0');
        });
        doc.y = top + (colW - 8) * 0.66 + 8;
        const specs: [string, (l: (typeof listings)[number]) => string][] = [
          ['Property', (l) => `${l.bedrooms ? l.bedrooms + ' BHK · ' : ''}${PROPERTY_TYPE_LABELS[l.propertyType] ?? l.propertyType}`],
          ['Location', (l) => pdfText(l.locality.name)],
          ['Price', (l) => pdfMoney(l.price) + (l.purpose === 'RENT' ? '/month' : '') + (l.priceNegotiable ? ' (negotiable)' : '')],
          ['Deposit', (l) => pdfMoney(l.securityDeposit)],
          ['Maintenance', (l) => (l.maintenance ? pdfMoney(l.maintenance) : 'Included / -')],
          ['Type', (l) => `${l.bedrooms ? `${l.bedrooms} BHK ` : ''}${PROPERTY_TYPE_LABELS[l.propertyType] ?? l.propertyType}`],
          ['Area', (l) => (l.superArea || l.carpetArea || l.builtUpArea ? `${l.superArea ?? l.builtUpArea ?? l.carpetArea} sq ft` : '-')],
          ['Furnishing', (l) => (l.furnishing ? FURNISHING_LABELS[l.furnishing] : '-')],
          ['Floor', (l) => (l.floor != null ? `${l.floor}${l.totalFloors ? ` of ${l.totalFloors}` : ''}` : '-')],
          ['Bathrooms', (l) => (l.bathrooms != null ? String(l.bathrooms) : '-')],
          ['Parking', (l) => (l.parking != null ? String(l.parking) : '-')],
          ['Available from', (l) => (l.availableFrom ? l.availableFrom.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Immediately')],
          ['Amenities', (l) => (l.amenities.length ? pdfText(l.amenities.slice(0, 8).join(', ')) : '-')],
          ['Ref', (l) => `#${l.refNo}`],
        ];
        specs.forEach(([label, get], r) => {
          const cells = listings.map(get);
          doc.fontSize(8.5);
          const h = Math.max(doc.heightOfString(label, { width: labelW - 8 }), ...cells.map((t) => doc.heightOfString(t, { width: colW - 8 }))) + 8;
          if (doc.y + h > doc.page.height - doc.page.margins.bottom - 30) doc.addPage();
          const y = doc.y;
          if (r % 2 === 0) doc.rect(left, y, width, h).fill('#F8FAFC');
          doc
            .font('B')
            .fillColor('#334155')
            .text(label, left + 4, y + 4, { width: labelW - 8 });
          cells.forEach((t, i) =>
            doc
              .font(r === 2 ? 'B' : 'R')
              .fillColor('#0f172a')
              .text(t, left + labelW + i * colW + 4, y + 4, { width: colW - 8 }),
          );
          doc.x = left;
          doc.y = y + h;
        });
        doc.moveDown(0.8);
        listings.forEach((l, i) =>
          doc
            .font('R')
            .fontSize(8)
            .fillColor('#4F46E5')
            .text(`${i + 1}. Property #${l.refNo}: ${web()}/property/${l.slug}`, { link: `${web()}/property/${l.slug}`, underline: false }),
        );
        doc
          .moveDown(1)
          .font('R')
          .fontSize(7.5)
          .fillColor('#94a3b8')
          .text(
            `Prices and availability as listed on ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}; please confirm before visiting. Generated with BrokerIQ.`,
          );
      },
      { layout: listings.length > 3 ? 'landscape' : 'portrait' },
    );
    if ((await this.prisma.listing.count({ where: visibility })) !== c.listingIds.length) throw new NotFoundException();
    const open = await this.prisma.comparison.updateMany({
      where: { ...live(), organization: { status: 'ACTIVE' } },
      data: { opens: { increment: 1 } },
    });
    if (!open.count) throw new NotFoundException();
    return pdf;
  }
}
