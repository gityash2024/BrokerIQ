import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type CoBrokeStatus } from '@prisma/client';
import { z } from 'zod';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { approvedNetworkMember } from './cobroking-networks.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { LISTING_CARD_SELECT } from '../listings/listings.service';
import { requireOrg } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';

export interface NetworkQuery {
  q?: string;
  localityIds?: string;
  bedrooms?: string;
  minPrice?: string;
  maxPrice?: string;
  page?: string;
}

const ORG_PUBLIC = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  verification: true,
  rating: true,
  responseMinutes: true,
} satisfies Prisma.OrganizationSelect;
const ORG_CONTACT = { ...ORG_PUBLIC, status: true, phone: true, whatsapp: true, email: true } satisfies Prisma.OrganizationSelect;

/**
 * Co-broking network: firms mark listings as open to co-broking; other BrokerIQ brokers can
 * request to work them for their clients at an agreed commission split. Contacts are exchanged
 * only after the listing firm accepts. The landlord's own number is never shared.
 */
@Injectable()
export class CoBrokingService {
  private readonly logger = new Logger(CoBrokingService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async network(user: RequestUser, q: NetworkQuery) {
    const orgId = requireOrg(user);
    await this.assertActor(user);
    const parsed = z
      .object({
        q: z.string().trim().max(200).optional(),
        localityIds: z.string().max(2000).optional(),
        bedrooms: z.string().max(150).optional(),
        minPrice: z.coerce.number().finite().min(0).max(1e12).optional(),
        maxPrice: z.coerce.number().finite().min(0).max(1e12).optional(),
        page: z.coerce.number().int().min(1).max(10000).default(1),
      })
      .safeParse(q);
    if (!parsed.success || (parsed.data.minPrice != null && parsed.data.maxPrice != null && parsed.data.minPrice > parsed.data.maxPrice))
      throw new BadRequestException('Valid search, price range and page are required');
    const page = parsed.data.page;
    const take = 24;
    const bedrooms = (q.bedrooms ?? '')
      .split(',')
      .map(Number)
      .filter((n) => n > 0);
    const where: Prisma.ListingWhereInput = {
      coBroking: true,
      ...SHAREABLE_LISTING,
      organizationId: { not: orgId },
      organization: { is: { status: 'ACTIVE' } },
      ...(q.localityIds ? { localityId: { in: q.localityIds.split(',').filter(Boolean) } } : {}),
      ...(bedrooms.length ? { bedrooms: { in: bedrooms } } : {}),
      ...(q.minPrice || q.maxPrice
        ? { price: { ...(q.minPrice ? { gte: Number(q.minPrice) } : {}), ...(q.maxPrice ? { lte: Number(q.maxPrice) } : {}) } }
        : {}),
      ...(q.q
        ? {
            OR: [
              { title: { contains: q.q, mode: 'insensitive' } },
              { societyName: { contains: q.q, mode: 'insensitive' } },
              { locality: { name: { contains: q.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.listing.findMany({
        where,
        orderBy: [{ rankBoost: 'desc' }, { publishedAt: 'desc' }],
        skip: (page - 1) * take,
        take,
        select: { ...LISTING_CARD_SELECT, coBrokingSharePct: true },
      }),
      this.prisma.listing.count({ where }),
    ]);
    const mine = await this.prisma.coBrokeRequest.findMany({
      where: { requesterOrgId: orgId, listingId: { in: items.map((i) => i.id) } },
      select: { listingId: true, status: true, id: true },
    });
    return { items: items.map((l) => ({ ...l, myRequest: mine.find((m) => m.listingId === l.id) ?? null })), total, page, pageSize: take };
  }

  private async assertActor(user: RequestUser, tx: Prisma.TransactionClient = this.prisma) {
    const orgId = requireOrg(user);
    const actor = await tx.user.findFirst({
      where: {
        id: user.id,
        organizationId: orgId,
        role: { in: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'] },
        status: 'ACTIVE',
        deletedAt: null,
        organization: { status: 'ACTIVE' },
      },
      select: { id: true, role: true },
    });
    if (!actor) throw new ForbiddenException('Active firm membership is required');
    return actor;
  }

  private async record(tx: Prisma.TransactionClient, user: RequestUser, action: string, id: string, meta?: Prisma.InputJsonValue) {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
        organizationId: user.orgId,
        action,
        entity: 'CoBrokeRequest',
        entityId: id,
        meta,
      },
    });
  }

  async request(user: RequestUser, body: { listingId: string; networkId?: string; leadId?: string | null; sharePct?: number | null; message?: string | null }) {
    const orgId = requireOrg(user);
    const result = await this.prisma.$transaction(async (tx) => {
      if (body.networkId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${body.networkId}`},0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke:${orgId}:${body.listingId}`}, 0))`;
      const actor = await this.assertActor(user, tx);
      const listing = await tx.listing.findFirst({
        where: { id: body.listingId, ...SHAREABLE_LISTING, coBroking: true, organization: { is: { status: 'ACTIVE' } } },
        select: { id: true, title: true, coBrokingSharePct: true, organizationId: true },
      });
      if (!listing?.organizationId) throw new NotFoundException('Listing is not currently available for co-broking');
      if (body.networkId) {
        await approvedNetworkMember(tx, body.networkId, orgId);
        await approvedNetworkMember(tx, body.networkId, listing.organizationId);
        if (
          !(await tx.coBrokeSubmission.findFirst({
            where: { networkId: body.networkId, listingId: listing.id, organizationId: listing.organizationId, status: 'APPROVED' },
            select: { id: true },
          }))
        )
          throw new BadRequestException('An approved network submission is required');
        listing.title = 'Network property';
      }
      if (listing.organizationId === orgId) throw new BadRequestException('यह आपकी अपनी listing है');
      if (
        body.leadId &&
        !(await tx.lead.findFirst({
          where: { id: body.leadId, organizationId: orgId, deletedAt: null, ...(actor.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {}) },
          select: { id: true },
        }))
      )
        throw new BadRequestException('Current permitted lead is required');
      const sharePct = body.sharePct ?? listing.coBrokingSharePct ?? 50;
      if (!Number.isFinite(sharePct) || sharePct < 0 || sharePct > 100) throw new BadRequestException('Commission share must be between0 and100');
      const existing = await tx.coBrokeRequest.findUnique({ where: { listingId_requesterOrgId: { listingId: listing.id, requesterOrgId: orgId } } });
      if (existing && (existing.networkId ?? null) !== (body.networkId ?? null))
        throw new BadRequestException('A request already exists in another sharing scope');
      if (existing && ['PENDING', 'ACCEPTED'].includes(existing.status)) return { request: existing, changed: false, title: listing.title };
      const data = {
        requesterUserId: user.id,
        networkId: body.networkId ?? null,
        leadId: body.leadId ?? null,
        sharePct,
        message: body.message?.trim() || null,
        status: 'PENDING' as CoBrokeStatus,
        respondedAt: null,
        respondedById: null,
      };
      const request = existing
        ? await tx.coBrokeRequest.update({ where: { id: existing.id }, data })
        : await tx.coBrokeRequest.create({ data: { ...data, listingId: listing.id, ownerOrgId: listing.organizationId, requesterOrgId: orgId } });
      await this.record(tx, user, 'cobroke.request', request.id, { listingId: listing.id, sharePct });
      if (request.leadId)
        await tx.activity.create({
          data: {
            organizationId: orgId,
            leadId: request.leadId,
            userId: user.id,
            type: 'NOTE',
            content: `Co-broke request भेजी: ${listing.title} (${sharePct}% share)`,
          },
        });
      return { request, changed: true, title: listing.title };
    });
    if (result.changed)
      await this.notifications
        .notifyOrg(
          result.request.ownerOrgId,
          {
            kind: 'COBROKE_REQUEST',
            title: '🤝 New co-broke request',
            body: `${result.title} — ${result.request.sharePct}% share`,
            link: '/broker/network?tab=incoming',
          },
          { adminsOnly: true },
        )
        .catch((e) => this.logger.warn(`Co-broking notification failed: ${String(e).slice(0, 120)}`));
    return result.request;
  }

  async list(user: RequestUser, box: 'incoming' | 'outgoing') {
    const orgId = requireOrg(user);
    await this.assertActor(user);
    const rows = await this.prisma.coBrokeRequest.findMany({
      where: box === 'incoming' ? { ownerOrgId: orgId } : { requesterOrgId: orgId },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      take: 200,
      include: {
        listing: {
          select: { id: true, slug: true, title: true, price: true, purpose: true, coverUrl: true, bedrooms: true, locality: { select: { name: true } } },
        },
        ownerOrg: { select: ORG_CONTACT },
        requester: { select: ORG_CONTACT },
        lead: { select: { id: true, name: true, assignedToId: true, deletedAt: true, organizationId: true } },
      },
    });
    const permitted = new Set(
      (
        await this.prisma.listing.findMany({
          where: { id: { in: rows.map((x) => x.listingId) }, ...SHAREABLE_LISTING, coBroking: true, organization: { is: { status: 'ACTIVE' } } },
          select: { id: true },
        })
      ).map((x) => x.id),
    );
    const project = (org: (typeof rows)[number]['ownerOrg'], open: boolean) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      logoUrl: org.logoUrl,
      verification: org.verification,
      rating: org.rating,
      responseMinutes: org.responseMinutes,
      ...(open ? { phone: org.phone, whatsapp: org.whatsapp, email: org.email } : {}),
    });
    const networkAccess = new Map<string, boolean>();
    for (const row of rows.filter((x) => !!x.networkId)) {
      let permitted = true;
      try {
        await approvedNetworkMember(this.prisma, row.networkId!, row.ownerOrgId);
        await approvedNetworkMember(this.prisma, row.networkId!, row.requesterOrgId);
        permitted = !!(await this.prisma.coBrokeSubmission.findFirst({
          where: { networkId: row.networkId!, listingId: row.listingId, status: 'APPROVED' },
          select: { id: true },
        }));
      } catch {
        permitted = false;
      }
      networkAccess.set(row.id, permitted);
    }
    return rows.map((r) => {
      const available =
        permitted.has(r.listingId) && r.ownerOrg.status === 'ACTIVE' && r.requester.status === 'ACTIVE' && (!r.networkId || networkAccess.get(r.id) === true);
      const open = available && ['ACCEPTED', 'CLOSED'].includes(r.status);
      const lead =
        box === 'outgoing' &&
        r.lead &&
        !r.lead.deletedAt &&
        r.lead.organizationId === orgId &&
        (user.role !== 'BROKER_AGENT' || r.lead.assignedToId === user.id)
          ? { id: r.lead.id, name: r.lead.name }
          : null;
      return {
        id: r.id,
        listingId: r.listingId,
        ownerOrgId: r.ownerOrgId,
        requesterOrgId: r.requesterOrgId,
        requesterUserId: box === 'outgoing' ? r.requesterUserId : null,
        leadId: lead?.id ?? null,
        lead,
        sharePct: r.sharePct,
        message: r.message,
        status: r.status,
        respondedAt: r.respondedAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        networkId: r.networkId,
        listing: r.networkId ? { ...r.listing, title: `${r.listing.bedrooms ?? ''} BHK · ${r.listing.locality.name}`, slug: null, coverUrl: null } : r.listing,
        ownerOrg: project(r.ownerOrg, open),
        requester: project(r.requester, open),
        available,
        contactsAvailable: open,
      };
    });
  }

  async respond(user: RequestUser, id: string, action: 'accept' | 'reject' | 'cancel' | 'close') {
    const orgId = requireOrg(user);
    const result = await this.prisma.$transaction(async (tx) => {
      const scope = await tx.coBrokeRequest.findUnique({ where: { id }, select: { networkId: true } });
      if (scope?.networkId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${scope.networkId}`},0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-response:${id}`}, 0))`;
      await this.assertActor(user, tx);
      const r = await tx.coBrokeRequest.findUnique({ where: { id }, include: { listing: { select: { title: true } } } });
      if (!r) throw new NotFoundException();
      const isOwner = r.ownerOrgId === orgId,
        isRequester = r.requesterOrgId === orgId;
      if (!isOwner && !isRequester) throw new ForbiddenException();
      const next: Record<string, { status: CoBrokeStatus; allowed: boolean; from: CoBrokeStatus[] }> = {
        accept: { status: 'ACCEPTED', allowed: isOwner, from: ['PENDING'] },
        reject: { status: 'REJECTED', allowed: isOwner, from: ['PENDING', 'ACCEPTED'] },
        cancel: { status: 'CANCELLED', allowed: isRequester, from: ['PENDING', 'ACCEPTED'] },
        close: { status: 'CLOSED', allowed: isOwner || isRequester, from: ['ACCEPTED'] },
      };
      const step = next[action];
      if (!step?.allowed) throw new ForbiddenException('यह action आप नहीं कर सकते');
      if (r.networkId && action === 'accept') {
        await approvedNetworkMember(tx, r.networkId, r.ownerOrgId);
        await approvedNetworkMember(tx, r.networkId, r.requesterOrgId);
        if (!(await tx.coBrokeSubmission.findFirst({ where: { networkId: r.networkId, listingId: r.listingId, status: 'APPROVED' }, select: { id: true } })))
          throw new BadRequestException('Network submission is no longer approved');
      }
      if (r.status === step.status) return { request: r, changed: false, isOwner };
      if (!step.from.includes(r.status)) throw new BadRequestException('Request इस stage में नहीं है');
      if (
        action === 'accept' &&
        (!(await tx.listing.findFirst({
          where: { id: r.listingId, ...SHAREABLE_LISTING, coBroking: true, organization: { is: { status: 'ACTIVE' } } },
          select: { id: true },
        })) ||
          !(await tx.organization.findFirst({ where: { id: r.requesterOrgId, status: 'ACTIVE' }, select: { id: true } })))
      )
        throw new BadRequestException('The property or partner firm is no longer available');
      const request = await tx.coBrokeRequest.update({ where: { id }, data: { status: step.status, respondedAt: new Date(), respondedById: user.id } });
      await this.record(tx, user, `cobroke.${action}`, id, { from: r.status, to: step.status, agreedSharePct: r.sharePct });
      if (
        r.leadId &&
        action === 'accept' &&
        (await tx.lead.findFirst({ where: { id: r.leadId, organizationId: r.requesterOrgId, deletedAt: null }, select: { id: true } }))
      )
        await tx.activity.create({
          data: {
            organizationId: r.requesterOrgId,
            leadId: r.leadId,
            type: 'NOTE',
            content: `Listing firm ने co-broke accept किया: ${r.networkId ? 'Network property' : r.listing.title} (${r.sharePct}% share)`,
          },
        });
      return { request, changed: true, isOwner };
    });
    if (result.changed)
      await this.notifications
        .notifyOrg(
          result.isOwner ? result.request.requesterOrgId : result.request.ownerOrgId,
          {
            kind: 'COBROKE_UPDATE',
            title: `Co-broke request ${result.request.status.toLowerCase()}`,
            link: `/broker/network?tab=${result.isOwner ? 'outgoing' : 'incoming'}`,
          },
          { adminsOnly: false },
        )
        .catch((e) => this.logger.warn(`Co-broking notification failed: ${String(e).slice(0, 120)}`));
    const { listing: _listing, ...request } = result.request as typeof result.request & { listing?: unknown };
    return { ...request, leadId: result.isOwner ? null : request.leadId, requesterUserId: result.isOwner ? null : request.requesterUserId };
  }
}
