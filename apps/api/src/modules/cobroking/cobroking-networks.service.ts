import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import { requireOrg } from '../../common/utils';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';

export async function approvedNetworkMember(tx: Prisma.TransactionClient, networkId: string, organizationId: string) {
  const member = await tx.coBrokeMember.findUnique({
    where: { networkId_organizationId: { networkId, organizationId } },
    include: { network: true, organization: { select: { status: true } } },
  });
  if (!member || member.status !== 'APPROVED' || member.network.status !== 'ACTIVE' || member.organization.status !== 'ACTIVE')
    throw new ForbiddenException('Approved active network membership is required');
  const owner = await tx.organization.findFirst({ where: { id: member.network.ownerOrgId, status: 'ACTIVE' }, select: { id: true } });
  if (!owner) throw new ForbiddenException('The network owner firm is inactive');
  return member;
}

/** Private mutually accepted circles are separate from legacy public co-broking discovery. */
@Injectable()
export class CoBrokingNetworksService {
  constructor(private readonly db: PrismaService) {}
  private async actor(tx: Prisma.TransactionClient, user: RequestUser, admin = false) {
    const organizationId = requireOrg(user);
    const actor = await tx.user.findFirst({
      where: {
        id: user.id,
        organizationId,
        status: 'ACTIVE',
        deletedAt: null,
        organization: { status: 'ACTIVE' },
        role: { in: admin ? ['BROKER_ADMIN'] : ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] },
      },
      select: { id: true },
    });
    if (!actor) throw new ForbiddenException(admin ? 'Only the firm Broker Admin manages network membership' : 'Active firm membership is required');
    return organizationId;
  }
  private async audit(tx: Prisma.TransactionClient, user: RequestUser, action: string, id: string, meta: Prisma.InputJsonValue = {}) {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
        organizationId: user.orgId,
        action: 'cobroke.network.' + action,
        entity: 'CoBrokeNetwork',
        entityId: id,
        meta,
      },
    });
  }
  async list(user: RequestUser) {
    const orgId = await this.actor(this.db, user);
    return this.db.coBrokeMember.findMany({
      where: { organizationId: orgId },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, status: true, acceptedAt: true, network: { select: { id: true, name: true, status: true, ownerOrgId: true, createdAt: true } } },
    });
  }
  async create(user: RequestUser, name: string) {
    return this.db.$transaction(async (tx) => {
      const orgId = await this.actor(tx, user, true);
      const network = await tx.coBrokeNetwork.create({
        data: {
          name: name.trim(),
          ownerOrgId: orgId,
          createdById: user.id,
          members: { create: { organizationId: orgId, status: 'APPROVED', invitedById: user.id, acceptedById: user.id, acceptedAt: new Date() } },
        },
      });
      await this.audit(tx, user, 'create', network.id);
      return network;
    });
  }
  async invite(user: RequestUser, id: string, firmSlug: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${id}`},0))`;
      const orgId = await this.actor(tx, user, true),
        member = await approvedNetworkMember(tx, id, orgId);
      if (member.network.ownerOrgId !== orgId) throw new ForbiddenException('Only the network owner can invite partners');
      const firm = await tx.organization.findFirst({ where: { slug: firmSlug, status: 'ACTIVE' }, select: { id: true } });
      if (!firm || firm.id === orgId) throw new BadRequestException('Choose another active firm by its public slug');
      const previous = await tx.coBrokeMember.findUnique({ where: { networkId_organizationId: { networkId: id, organizationId: firm.id } } });
      if (previous && ['APPROVED', 'INVITED'].includes(previous.status)) return previous;
      const result = await tx.coBrokeMember.upsert({
        where: { networkId_organizationId: { networkId: id, organizationId: firm.id } },
        create: { networkId: id, organizationId: firm.id, invitedById: user.id },
        update: { status: 'INVITED', invitedById: user.id, acceptedAt: null, acceptedById: null, revokedAt: null },
      });
      await this.audit(tx, user, 'invite', id, { memberId: result.id, partnerOrgId: firm.id });
      return result;
    });
  }
  async membership(user: RequestUser, id: string, action: 'accept' | 'decline' | 'leave' | 'revoke' | 'freeze', memberId?: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${id}`},0))`;
      const orgId = await this.actor(tx, user, true),
        network = await tx.coBrokeNetwork.findUnique({ where: { id } });
      if (!network) throw new NotFoundException();
      if (action === 'freeze') {
        if (network.ownerOrgId !== orgId) throw new ForbiddenException();
        if (network.status === 'FROZEN') return network;
        const result = await tx.coBrokeNetwork.update({ where: { id }, data: { status: 'FROZEN' } });
        await this.audit(tx, user, action, id);
        return result;
      }
      if (network.status !== 'ACTIVE') throw new BadRequestException('Network is frozen');
      const target =
        action === 'revoke'
          ? await tx.coBrokeMember.findFirst({ where: { id: memberId ?? '', networkId: id } })
          : await tx.coBrokeMember.findUnique({ where: { networkId_organizationId: { networkId: id, organizationId: orgId } } });
      if (!target) throw new NotFoundException();
      if (action === 'revoke' && (network.ownerOrgId !== orgId || target.organizationId === orgId)) throw new ForbiddenException();
      if (target.organizationId === network.ownerOrgId) throw new BadRequestException('Network owner must freeze the network instead of leaving');
      const status = action === 'accept' ? 'APPROVED' : action === 'decline' ? 'DECLINED' : 'REVOKED';
      if (target.status === status) return target;
      if (action === 'accept' || action === 'decline') {
        if (target.status !== 'INVITED') throw new BadRequestException('A current invitation is required');
      } else if (target.status !== 'APPROVED' && target.status !== 'INVITED') throw new BadRequestException('Membership is no longer active');
      const result = await tx.coBrokeMember.update({
        where: { id: target.id },
        data: { status, ...(action === 'accept' ? { acceptedAt: new Date(), acceptedById: user.id } : { revokedAt: new Date() }) },
      });
      await this.audit(tx, user, action, id, { memberId: target.id });
      return result;
    });
  }
  async detail(user: RequestUser, id: string) {
    const orgId = await this.actor(this.db, user),
      member = await approvedNetworkMember(this.db, id, orgId);
    const members = await this.db.coBrokeMember.findMany({
      where: { networkId: id, ...(member.network.ownerOrgId === orgId ? {} : { status: 'APPROVED' }) },
      select: { id: true, status: true, acceptedAt: true, organization: { select: { id: true, name: true, slug: true, verification: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return { ...member.network, members, canManage: member.network.ownerOrgId === orgId };
  }
  async submit(user: RequestUser, id: string, listingId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${id}`},0))`;
      const orgId = await this.actor(tx, user, true),
        member = await approvedNetworkMember(tx, id, orgId);
      const listing = await tx.listing.findFirst({
        where: { id: listingId, organizationId: orgId, ...SHAREABLE_LISTING, coBroking: true },
        select: { id: true },
      });
      if (!listing) throw new BadRequestException('Choose your current approved co-broking listing');
      const previous = await tx.coBrokeSubmission.findUnique({ where: { networkId_listingId: { networkId: id, listingId } } });
      if (previous && ['PENDING', 'APPROVED'].includes(previous.status)) return previous;
      const result = await tx.coBrokeSubmission.upsert({
        where: { networkId_listingId: { networkId: id, listingId } },
        create: { networkId: id, listingId, organizationId: orgId, submittedById: user.id },
        update: { status: 'PENDING', submittedById: user.id, reviewedById: null, reviewedAt: null },
      });
      await this.audit(tx, user, 'submit', member.networkId, { submissionId: result.id });
      return result;
    });
  }
  async submissions(user: RequestUser, id: string) {
    const orgId = await this.actor(this.db, user),
      member = await approvedNetworkMember(this.db, id, orgId);
    return this.db.coBrokeSubmission.findMany({
      where: { networkId: id, ...(member.network.ownerOrgId === orgId ? {} : { organizationId: orgId }) },
      select: {
        id: true,
        status: true,
        createdAt: true,
        listing: { select: { id: true, propertyCode: true, propertyType: true, purpose: true, price: true, locality: { select: { name: true } } } },
        organization: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
  async review(user: RequestUser, id: string, submissionId: string, action: 'approve' | 'reject' | 'withdraw') {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${id}`},0))`;
      const orgId = await this.actor(tx, user, true),
        member = await approvedNetworkMember(tx, id, orgId),
        item = await tx.coBrokeSubmission.findFirst({ where: { id: submissionId, networkId: id } });
      if (!item) throw new NotFoundException();
      if (action === 'withdraw' ? item.organizationId !== orgId : member.network.ownerOrgId !== orgId) throw new ForbiddenException();
      const status = { approve: 'APPROVED', reject: 'REJECTED', withdraw: 'WITHDRAWN' }[action];
      if (item.status === status) return item;
      if (action === 'approve') {
        await approvedNetworkMember(tx, id, item.organizationId);
        if (
          !(await tx.listing.findFirst({
            where: { id: item.listingId, organizationId: item.organizationId, ...SHAREABLE_LISTING, coBroking: true },
            select: { id: true },
          }))
        )
          throw new BadRequestException('The listing is no longer available');
      }
      const result = await tx.coBrokeSubmission.update({ where: { id: item.id }, data: { status, reviewedAt: new Date(), reviewedById: user.id } });
      await this.audit(tx, user, 'submission.' + action, id, { submissionId: item.id });
      return result;
    });
  }
  async marketplace(user: RequestUser, id: string, page = 1) {
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new BadRequestException('Valid page is required');
    const orgId = await this.actor(this.db, user);
    await approvedNetworkMember(this.db, id, orgId);
    const members = await this.db.coBrokeMember.findMany({
      where: { networkId: id, status: 'APPROVED', organization: { status: 'ACTIVE' } },
      select: { organizationId: true },
    });
    const where = {
      networkId: id,
      status: 'APPROVED',
      organizationId: { in: members.map((x) => x.organizationId), not: orgId },
      listing: { is: { ...SHAREABLE_LISTING, coBroking: true } },
    } satisfies Prisma.CoBrokeSubmissionWhereInput;
    const [items, total] = await Promise.all([
      this.db.coBrokeSubmission.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * 24,
        take: 24,
        select: {
          id: true,
          listing: {
            select: {
              id: true,
              propertyCode: true,
              purpose: true,
              propertyType: true,
              bedrooms: true,
              price: true,
              furnishing: true,
              coBrokingSharePct: true,
              locality: { select: { name: true } },
              _count: { select: { media: true } },
            },
          },
        },
      }),
      this.db.coBrokeSubmission.count({ where }),
    ]);
    const requests = await this.db.coBrokeRequest.findMany({
      where: { requesterOrgId: orgId, listingId: { in: items.map((x) => x.listing.id) } },
      select: { id: true, listingId: true, status: true, networkId: true },
    });
    await this.audit(this.db, user, 'marketplace.view', id, { page });
    return {
      items: items.map((x) => ({
        submissionId: x.id,
        ...x.listing,
        title: `${x.listing.bedrooms ?? ''} ${x.listing.bedrooms ? 'BHK · ' : ''}${x.listing.locality.name}`.trim(),
        masked: true,
        myRequest: requests.find((r) => r.listingId === x.listing.id) ?? null,
      })),
      page,
      pageSize: 24,
      total,
    };
  }
  async listingOptions(user: RequestUser, id: string, q = '') {
    const orgId = await this.actor(this.db, user, true);
    await approvedNetworkMember(this.db, id, orgId);
    return this.db.listing.findMany({
      where: { organizationId: orgId, ...SHAREABLE_LISTING, coBroking: true, ...(q ? { title: { contains: q, mode: 'insensitive' as const } } : {}) },
      select: { id: true, title: true, propertyCode: true, price: true, purpose: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: 50,
    });
  }
}
