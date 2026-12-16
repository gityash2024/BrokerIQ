import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { formatINR } from '@brokeriq/shared';
import type { Owner, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../core/mail/mail.service';
import { FeaturesService } from '../../core/features/features.service';
import { ModulesService } from '../../core/features/modules.service';
import { PropertyPhotoService } from '../../core/media/property-photo.service';
import { randomToken } from '../../common/utils';
import { env } from '../../config/env';

const web = () => env().PUBLIC_WEB_URL.replace(/\/$/, '');
const DAY = 86_400_000;
const newLink = (days = 7) => ({ reportToken: randomToken(18), reportExpiresAt: new Date(Date.now() + days * DAY) });
const escape = (value: string) => value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

function maskName(name: string) {
  const [first, surname] = name.trim().split(/\s+/);
  if (!first || !/^\p{L}[\p{L}\p{M}'’-]{0,30}$/u.test(first)) return 'Interested client';
  return surname && /^\p{L}/u.test(surname) ? first + ' ' + Array.from(surname)[0] + '.' : first;
}

@Injectable()
export class OwnerReportService {
  private readonly logger = new Logger(OwnerReportService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly features: FeaturesService,
    private readonly propertyPhotos: PropertyPhotoService,
  ) {}

  private present(owner: Pick<Owner, 'reportToken' | 'reportExpiresAt' | 'weeklyReport'>) {
    const live = owner.reportToken && (!owner.reportExpiresAt || owner.reportExpiresAt.getTime() > Date.now());
    return { url: live ? web() + '/o/' + owner.reportToken : null, expiresAt: owner.reportExpiresAt, weeklyReport: owner.weeklyReport };
  }

  private async owner(db: Prisma.TransactionClient, orgId: string, ownerId: string) {
    const owner = await db.owner.findFirst({ where: { id: ownerId, organizationId: orgId } });
    if (!owner) throw new NotFoundException('Owner नहीं मिला');
    return owner;
  }

  status(orgId: string, ownerId: string) {
    return this.owner(this.prisma, orgId, ownerId).then((owner) => this.present(owner));
  }

  async createLink(orgId: string, ownerId: string, days = 7) {
    await this.owner(this.prisma, orgId, ownerId);
    return this.present(await this.prisma.owner.update({ where: { id: ownerId, organizationId: orgId }, data: newLink(days) }));
  }

  async revoke(orgId: string, ownerId: string) {
    await this.owner(this.prisma, orgId, ownerId);
    await this.prisma.owner.update({ where: { id: ownerId, organizationId: orgId }, data: { reportToken: null, reportExpiresAt: null, weeklyReport: false } });
    return { ok: true };
  }

  async setWeekly(orgId: string, ownerId: string, on: boolean) {
    const owner = await this.owner(this.prisma, orgId, ownerId);
    if (on && !owner.email) throw new BadRequestException('Weekly report के लिए owner का email जोड़ें');
    const data = on && !this.present(owner).url ? { weeklyReport: true, ...newLink() } : { weeklyReport: on };
    return this.present(await this.prisma.owner.update({ where: { id: ownerId, organizationId: orgId }, data }));
  }

  async view(token: string) {
    if (!(await this.features.isEnabled('owner_reports'))) throw new NotFoundException();
    const activeLink = () => ({
      reportToken: token,
      organization: { status: 'ACTIVE' as const },
      OR: [{ reportExpiresAt: null }, { reportExpiresAt: { gt: new Date() } }],
    });
    const report = await this.prisma.$transaction(
      async (tx) => {
        const owner = await tx.owner.findFirst({
          where: activeLink(),
          include: {
            organization: { select: { name: true, slug: true, logoUrl: true, phone: true, whatsapp: true } },
          },
        });
        if (!owner) throw new NotFoundException('यह link बंद हो चुका है');
        const orgId = owner.organizationId;
        const now = new Date();
        const recent = new Date(now.getTime() - 30 * DAY);
        const inventoryScope = { ownerRecordId: owner.id, organizationId: orgId, deletedAt: null };
        const [listings, inventory] = await Promise.all([
          tx.listing.findMany({
            where: {
              organizationId: orgId,
              deletedAt: null,
              OR: [
                { ownerId: owner.id, inventoryOrigin: { is: null } },
                { ownerId: owner.id, inventoryOrigin: { is: { ownerRecordId: null, organizationId: orgId, deletedAt: null } } },
                { inventoryOrigin: { is: inventoryScope } },
              ],
            },
            orderBy: { updatedAt: 'desc' },
            take: 50,
            select: {
              id: true,
              slug: true,
              propertyCode: true,
              title: true,
              status: true,
              price: true,
              purpose: true,
              coverUrl: true,
              views: true,
              publishedAt: true,
              locality: { select: { name: true } },
              inventoryOrigin: { select: { id: true, availability: true } },
            },
          }),
          tx.inventoryItem.findMany({
            where: inventoryScope,
            orderBy: { updatedAt: 'desc' },
            take: 50,
            select: {
              id: true,
              propertyCode: true,
              sector: true,
              rent: true,
              monthlyRent: true,
              totalSalePrice: true,
              status: true,
              purpose: true,
              availability: true,
            },
          }),
        ]);
        const listingsIds = listings.map(({ id }) => id);
        const inventoryIds = [
          ...new Set([...inventory.map(({ id }) => id), ...listings.flatMap(({ inventoryOrigin }) => (inventoryOrigin ? [inventoryOrigin.id] : []))]),
        ];
        const propertyWhere = { OR: [{ listingId: { in: listingsIds } }, { inventoryId: { in: inventoryIds } }] };
        const visitScope = { organizationId: orgId, ...propertyWhere };
        const enquiryScope = { OR: [{ organizationId: orgId }, { organizationId: null }], listingId: { in: listingsIds }, createdAt: { gte: recent } };
        const [visitsDone, visitsUpcoming, recentVisits, enquiryCounts, recentEnquiries, shares, tenancies] = await Promise.all([
          tx.siteVisit.groupBy({ by: ['listingId', 'inventoryId'], where: { ...visitScope, status: 'COMPLETED' }, _count: { _all: true } }),
          tx.siteVisit.groupBy({
            by: ['listingId', 'inventoryId'],
            where: { ...visitScope, status: { in: ['SCHEDULED', 'CONFIRMED'] }, scheduledAt: { gte: now } },
            _count: { _all: true },
          }),
          tx.siteVisit.findMany({
            where: visitScope,
            orderBy: { scheduledAt: 'desc' },
            take: 15,
            select: { listingId: true, inventoryId: true, scheduledAt: true, status: true },
          }),
          tx.enquiry.groupBy({ by: ['listingId'], where: enquiryScope, _count: { _all: true } }),
          tx.enquiry.findMany({
            where: enquiryScope,
            orderBy: { createdAt: 'desc' },
            take: 15,
            select: { listingId: true, name: true, createdAt: true, wantsVisit: true },
          }),
          tx.shareLink.groupBy({ by: ['listingId'], where: { organizationId: orgId, listingId: { in: listingsIds } }, _sum: { opens: true } }),
          tx.tenancy.findMany({
            where: { organizationId: orgId, ownerId: owner.id, status: 'ACTIVE', ...propertyWhere },
            orderBy: { startDate: 'desc' },
            select: { listingId: true, inventoryId: true, rent: true, startDate: true, endDate: true },
          }),
        ]);
        const attach = (listingId: string | null, inventoryId: string | null) => {
          const matches = (row: { listingId: string | null; inventoryId: string | null }) =>
            row.inventoryId ? row.inventoryId === inventoryId : !!listingId && row.listingId === listingId;
          const visits = (rows: typeof visitsDone) => rows.filter(matches).reduce((count, row) => count + row._count._all, 0);
          const tenancy = tenancies.find(matches);
          return {
            shareOpens: shares.find((row) => row.listingId === listingId)?._sum.opens ?? 0,
            visitsDone: visits(visitsDone),
            visitsUpcoming: visits(visitsUpcoming),
            enquiries30d: enquiryCounts.find((row) => row.listingId === listingId)?._count._all ?? 0,
            tenancy: tenancy ? { rent: tenancy.rent, startDate: tenancy.startDate, endDate: tenancy.endDate } : null,
          };
        };
        const shown = new Set(listings.flatMap(({ inventoryOrigin }) => (inventoryOrigin ? [inventoryOrigin.id] : [])));
        return {
          owner: { name: owner.name },
          firm: {
            name: owner.organization.name,
            slug: owner.organization.slug,
            logoUrl: owner.organization.logoUrl,
            phone: owner.organization.whatsapp ?? owner.organization.phone,
          },
          generatedAt: now,
          listings: [
            ...listings.map((item) => ({
              id: item.id,
              slug: item.status === 'ACTIVE' && (!item.inventoryOrigin || item.inventoryOrigin.availability === 'AVAILABLE') ? item.slug : null,
              title: item.title,
              status: item.status,
              availability: item.inventoryOrigin?.availability ?? null,
              price: item.price,
              purpose: item.purpose,
              coverUrl: this.propertyPhotos.url(item.coverUrl, item.propertyCode, owner.organization.name),
              views: item.views,
              publishedAt: item.publishedAt,
              locality: item.locality.name,
              ...attach(item.id, item.inventoryOrigin?.id ?? null),
            })),
            ...inventory
              .filter((item) => !shown.has(item.id))
              .map((item) => ({
                id: item.id,
                slug: null,
                title: item.propertyCode,
                status: item.status,
                availability: item.availability,
                price:
                  item.purpose === 'SALE'
                    ? item.totalSalePrice == null
                      ? null
                      : Number(item.totalSalePrice)
                    : item.monthlyRent == null
                      ? item.rent
                      : Number(item.monthlyRent),
                purpose: item.purpose,
                coverUrl: null,
                views: 0,
                publishedAt: null,
                locality: item.sector,
                ...attach(null, item.id),
              })),
          ],
          recentEnquiries: recentEnquiries.map((enquiry) => ({
            name: maskName(enquiry.name),
            at: enquiry.createdAt,
            wantsVisit: enquiry.wantsVisit,
            listingId: enquiry.listingId,
          })),
          recentVisits,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    if (!(await this.prisma.owner.count({ where: activeLink() }))) throw new NotFoundException('यह link बंद हो चुका है');
    return report;
  }

  @Cron('0 30 4 * * 1')
  async weekly() {
    if (!env().JOBS_ENABLED || !(await this.modulePolicy.enabled('owner_reports')) || !(await this.features.isEnabled('owner_reports'))) return;
    const week = new Date(Date.now() - 6 * DAY);
    const owners = await this.prisma.owner.findMany({
      where: {
        weeklyReport: true,
        email: { not: null },
        organization: { status: 'ACTIVE' },
        OR: [{ reportWeeklySentAt: null }, { reportWeeklySentAt: { lt: week } }],
      },
      take: 2000,
    });
    for (const owner of owners) {
      const started = new Date();
      try {
        if (!owner.email) continue;
        const update = await this.prisma.owner.updateMany({
          where: { id: owner.id, email: owner.email, weeklyReport: true, reportWeeklySentAt: owner.reportWeeklySentAt, reportToken: owner.reportToken },
          data: { reportWeeklySentAt: started, ...(this.present(owner).url ? {} : newLink()) },
        });
        if (!update.count) continue;
        const issued = await this.prisma.owner.findUnique({ where: { id: owner.id } });
        if (!issued?.reportToken || !issued.weeklyReport || issued.email !== owner.email) continue;
        const report = await this.view(issued.reportToken);
        if (!report.listings.length) continue;
        const rows = report.listings
          .map(
            (item) =>
              `<tr><td>${escape(item.title)}</td><td>${item.price == null ? '—' : formatINR(item.price)}</td><td>${item.views}</td><td>${item.enquiries30d}</td><td>${item.visitsDone}</td></tr>`,
          )
          .join('');
        await this.mail.send({
          to: issued.email!,
          subject: report.firm.name + ': आपकी property का हफ़्ते का हाल',
          html: `<p>नमस्ते ${escape(owner.name)},</p><table><tr><th>Property</th><th>Price</th><th>Views</th><th>Enquiries (30 days)</th><th>Visits</th></tr>${rows}</table>
          <p><a href="${web()}/o/${issued.reportToken}">पूरी report देखें</a></p>`,
        });
      } catch (error) {
        await this.prisma.owner.updateMany({
          where: { id: owner.id, reportWeeklySentAt: started },
          data: { reportWeeklySentAt: owner.reportWeeklySentAt },
        });
        this.logger.warn(`Owner report ${owner.id}: ${(error as Error).message}`);
      }
    }
  }
}
