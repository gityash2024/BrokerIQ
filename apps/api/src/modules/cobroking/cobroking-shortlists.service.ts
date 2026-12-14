import { hasDelegatedAccess } from '@brokeriq/shared';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Prisma, type CoBrokeShortlist } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { approvedNetworkMember } from './cobroking-networks.service';
import { CoBrokingActorService } from './cobroking-actor.service';

@Injectable()
export class CoBrokingShortlistsService {
  constructor(
    private readonly db: PrismaService,
    private readonly actors: CoBrokingActorService,
  ) {}
  private async lead(tx: Prisma.TransactionClient, actor: RequestUser, id: string) {
    if (!hasDelegatedAccess({ ...actor, role: actor.delegatedActor ? 'SUB_BROKER_ADMIN' : actor.role }, 'leads', 'view'))
      throw new ForbiddenException('Current lead view permission is required');
    const lead = await tx.lead.findFirst({
      where: { id, organizationId: actor.orgId!, deletedAt: null, ...(actor.role === 'BROKER_AGENT' ? { assignedToId: actor.id } : {}) },
      select: { id: true },
    });
    if (!lead) throw new NotFoundException('Current assigned lead is required');
  }
  private async available(tx: Prisma.TransactionClient, networkId: string, orgId: string, listingIds: string[]) {
    await approvedNetworkMember(tx, networkId, orgId);
    return tx.coBrokeSubmission.findMany({
      where: {
        networkId,
        status: 'APPROVED',
        listingId: { in: listingIds },
        organizationId: { not: orgId },
        organization: { status: 'ACTIVE' },
        network: { status: 'ACTIVE' },
        listing: { is: { ...SHAREABLE_LISTING, coBroking: true } },
        AND: [{ organization: { coBrokeMemberships: { some: { networkId, status: 'APPROVED' } } } }],
      },
      select: {
        listing: {
          select: {
            id: true,
            propertyCode: true,
            purpose: true,
            propertyType: true,
            price: true,
            bedrooms: true,
            bathrooms: true,
            builtUpArea: true,
            furnishing: true,
            locality: { select: { name: true } },
          },
        },
      },
    });
  }
  private audit(tx: Prisma.TransactionClient, actor: RequestUser | null, row: CoBrokeShortlist, action: string, meta: Prisma.InputJsonValue = {}) {
    return tx.auditLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorRole: actor ? (actor.delegatedActor ? 'SUB_BROKER_ADMIN' : actor.role) : 'CLIENT_LINK',
        organizationId: row.organizationId,
        action: 'cobroke.shortlist.' + action,
        entity: 'CoBrokeShortlist',
        entityId: row.id,
        meta,
      },
    });
  }
  private dto(row: CoBrokeShortlist) {
    return {
      id: row.id,
      title: row.title,
      url: env().PUBLIC_WEB_URL.replace(/\/$/, '') + '/co-broking-options/' + row.id,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  async create(
    user: RequestUser,
    input: { clientMutationId: string; networkId: string; leadId: string; title: string; listingIds: string[]; validityDays: number },
  ) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'create');
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([input.networkId, input.leadId, input.title, [...new Set(input.listingIds)], input.validityDays]))
      .digest('hex');
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-shortlist-create:${actor.orgId}:${input.clientMutationId}`},0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${input.networkId}`},0))`;
      await this.lead(tx, actor, input.leadId);
      const previous = await tx.coBrokeShortlist.findUnique({
        where: { organizationId_requestKey: { organizationId: actor.orgId!, requestKey: input.clientMutationId } },
      });
      if (previous) {
        await approvedNetworkMember(tx, previous.networkId, previous.organizationId);
        if (previous.createdById !== actor.id || previous.fingerprint !== fingerprint) throw new ConflictException('This request belongs to another shortlist');
        return this.dto(previous);
      }
      const ids = [...new Set(input.listingIds)];
      if (!ids.length || ids.length > 30) throw new BadRequestException('Choose1–30 approved network properties');
      if ((await this.available(tx, input.networkId, actor.orgId!, ids)).length !== ids.length)
        throw new BadRequestException('Refresh the approved network properties');
      const row = await tx.coBrokeShortlist.create({
        data: {
          requestKey: input.clientMutationId,
          fingerprint,
          id: randomBytes(24).toString('hex'),
          networkId: input.networkId,
          organizationId: actor.orgId!,
          createdById: actor.id,
          leadId: input.leadId,
          title: input.title,
          expiresAt: new Date(Date.now() + input.validityDays * 86400000),
          items: { create: ids.map((listingId, position) => ({ listingId, position })) },
        },
      });
      await this.audit(tx, actor, row, 'create', { propertyCount: ids.length });
      return this.dto(row);
    });
  }
  private async scope(tx: Prisma.TransactionClient, actor: RequestUser, id: string) {
    const row = await tx.coBrokeShortlist.findFirst({
      where: { id, organizationId: actor.orgId!, ...(actor.role === 'BROKER_AGENT' ? { createdById: actor.id } : {}) },
    });
    if (!row) throw new NotFoundException();
    await this.lead(tx, actor, row.leadId);
    await approvedNetworkMember(tx, row.networkId, row.organizationId);
    return row;
  }
  async list(user: RequestUser, networkId: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      await approvedNetworkMember(tx, networkId, actor.orgId!);
      const rows = await tx.coBrokeShortlist.findMany({
        where: { networkId, organizationId: actor.orgId!, ...(actor.role === 'BROKER_AGENT' ? { createdById: actor.id } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 100,
      });
      const result = [];
      for (const row of rows) {
        try {
          await this.lead(tx, actor, row.leadId);
          result.push(this.dto(row));
        } catch (e) {
          if (!(e instanceof NotFoundException)) throw e;
        }
      }
      return result;
    });
  }
  async detail(user: RequestUser, id: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      const row = await this.scope(tx, actor, id);
      await this.audit(tx, actor, row, 'internal.view');
      return { ...this.dto(row), leadId: row.leadId, items: await this.projected(tx, row) };
    });
  }
  async revoke(user: RequestUser, id: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    return this.db.$transaction(async (tx) => {
      const row = await this.scope(tx, actor, id);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${row.networkId}`},0))`;
      if (row.revokedAt) return this.dto(row);
      const next = await tx.coBrokeShortlist.update({ where: { id }, data: { revokedAt: new Date() } });
      await this.audit(tx, actor, next, 'revoke');
      return this.dto(next);
    });
  }
  private async publicScope(tx: Prisma.TransactionClient, token: string) {
    if (!/^[a-f0-9]{48}$/.test(token)) throw new NotFoundException('This link has ended');
    const row = await tx.coBrokeShortlist.findFirst({ where: { id: token, revokedAt: null, expiresAt: { gt: new Date() } } });
    if (!row) throw new NotFoundException('This link has ended');
    const actor = await this.actors.current(row.createdById, row.organizationId);
    await this.lead(tx, actor, row.leadId);
    await approvedNetworkMember(tx, row.networkId, row.organizationId);
    return row;
  }
  private async projected(tx: Prisma.TransactionClient, row: CoBrokeShortlist) {
    const items = await tx.coBrokeShortlistItem.findMany({ where: { shortlistId: row.id }, orderBy: { position: 'asc' } }),
      available = await this.available(
        tx,
        row.networkId,
        row.organizationId,
        items.map((x) => x.listingId),
      );
    return items.flatMap((item) => {
      const p = available.find((x) => x.listing.id === item.listingId)?.listing;
      return p
        ? [
            {
              key: item.id,
              selected: item.selected,
              propertyCode: p.propertyCode,
              purpose: p.purpose,
              propertyType: p.propertyType,
              price: p.price,
              bedrooms: p.bedrooms,
              bathrooms: p.bathrooms,
              builtUpArea: p.builtUpArea,
              furnishing: p.furnishing,
              locality: p.locality.name,
            },
          ]
        : [];
    });
  }
  async publicRead(token: string) {
    return this.db.$transaction(async (tx) => {
      const row = await this.publicScope(tx, token);
      const items = await this.projected(tx, row);
      await this.audit(tx, null, row, 'view', { propertyCount: items.length });
      return { title: 'Property options', expiresAt: row.expiresAt.toISOString(), revision: row.updatedAt.toISOString(), items };
    });
  }
  async select(token: string, body: { keys: string[]; expectedRevision: string }) {
    return this.db.$transaction(async (tx) => {
      const first = await this.publicScope(tx, token);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${first.networkId}`},0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-shortlist:${token}`},0))`;
      const row = await this.publicScope(tx, token);
      if (row.updatedAt.toISOString() !== body.expectedRevision) throw new ConflictException('Choices changed; refresh and review again');
      const available = await this.projected(tx, row),
        keys = [...new Set(body.keys)];
      if (keys.some((k) => !available.some((p) => p.key === k))) throw new BadRequestException('A selected property is no longer available');
      await tx.coBrokeShortlistItem.updateMany({ where: { shortlistId: row.id }, data: { selected: false } });
      if (keys.length) await tx.coBrokeShortlistItem.updateMany({ where: { shortlistId: row.id, id: { in: keys } }, data: { selected: true } });
      const next = await tx.coBrokeShortlist.update({
        where: { id: row.id },
        data: { updatedAt: new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1)) },
      });
      await this.audit(tx, null, row, 'select', { selectedCount: keys.length });
      return { revision: next.updatedAt.toISOString(), items: await this.projected(tx, next) };
    });
  }
}
