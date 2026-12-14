import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { Prisma, type CoBrokeVisit } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { approvedNetworkMember } from './cobroking-networks.service';
import { CoBrokingActorService } from './cobroking-actor.service';
import { coBrokeDispatchDue, type CoBrokePriority } from './cobroking-dispatch-policy';
export interface CoBrokeVisitInput {
  clientMutationId: string;
  requestId: string;
  leadId: string;
  scheduledAt: string;
  durationMinutes: number;
  priority: CoBrokePriority;
  dispatchMode: 'ASSISTED' | 'FULL_AUTO';
  payoutPaise: number;
  payerOrgId: string;
  terms: string;
  clientContactApproved: boolean;
}
@Injectable()
export class CoBrokingVisitsService {
  constructor(
    private readonly db: PrismaService,
    private readonly actors: CoBrokingActorService,
  ) {}
  async audit(tx: Prisma.TransactionClient, user: RequestUser, action: string, row: CoBrokeVisit, meta: Prisma.InputJsonValue = {}) {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
        organizationId: user.orgId,
        action: 'cobroke.visit.' + action,
        entity: 'CoBrokeVisit',
        entityId: row.id,
        meta,
      },
    });
  }
  async live(tx: Prisma.TransactionClient, row: CoBrokeVisit) {
    await approvedNetworkMember(tx, row.networkId, row.requesterOrgId);
    await approvedNetworkMember(tx, row.networkId, row.propertyOrgId);
    const request = await tx.coBrokeRequest.findFirst({
      where: {
        id: row.requestId,
        networkId: row.networkId,
        requesterOrgId: row.requesterOrgId,
        ownerOrgId: row.propertyOrgId,
        status: 'ACCEPTED',
        listingId: row.listingId,
      },
      select: { id: true, sharePct: true },
    });
    const listing = await tx.coBrokeSubmission.findFirst({
      where: {
        networkId: row.networkId,
        listingId: row.listingId,
        organizationId: row.propertyOrgId,
        status: 'APPROVED',
        listing: { is: { ...SHAREABLE_LISTING, coBroking: true } },
      },
      select: { id: true },
    });
    if (!request || !listing) throw new ForbiddenException('The accepted property and current network approval are required');
    const creator = await this.actors.current(row.createdById, row.requesterOrgId);
    await this.lead(tx, creator, row.leadId);
    return request;
  }
  private admin(user: RequestUser) {
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor) throw new ForbiddenException('Both firms must be represented by their Broker Admin');
  }
  private async lead(tx: Prisma.TransactionClient, user: RequestUser, id: string) {
    if (!hasDelegatedAccess({ ...user, role: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role }, 'leads', 'view'))
      throw new ForbiddenException('Lead view permission is required');
    const lead = await tx.lead.findFirst({
      where: { id, organizationId: user.orgId!, deletedAt: null, ...(user.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {}) },
      select: { id: true },
    });
    if (!lead) throw new NotFoundException('Current assigned lead is required');
  }
  async scope(tx: Prisma.TransactionClient, user: RequestUser, id: string, manager = false, requireLive = true) {
    const row = await tx.coBrokeVisit.findUnique({ where: { id } });
    if (!row) throw new NotFoundException();
    const party = [row.requesterOrgId, row.propertyOrgId].includes(user.orgId!),
      accepted = row.acceptedUserId === user.id && row.acceptedOrgId === user.orgId;
    if (!party && !accepted) throw new NotFoundException();
    if (user.role === 'BROKER_AGENT' && row.createdById !== user.id && !accepted) throw new NotFoundException();
    if (manager) {
      this.admin(user);
      if (!party) throw new ForbiddenException();
    }
    if (requireLive) {
      await approvedNetworkMember(tx, row.networkId, user.orgId!);
      await this.live(tx, row);
    }
    if (user.orgId === row.requesterOrgId && user.role === 'BROKER_AGENT' && !accepted) await this.lead(tx, user, row.leadId);
    return row;
  }
  async create(user: RequestUser, input: CoBrokeVisitInput) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'create');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.requestId,
          input.leadId,
          new Date(input.scheduledAt).toISOString(),
          input.durationMinutes,
          input.priority,
          input.dispatchMode,
          input.payoutPaise,
          input.payerOrgId,
          input.terms,
          input.clientContactApproved,
        ]),
      )
      .digest('hex');
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-visit-create:${actor.orgId}:${input.clientMutationId}`},0))`;
      const request = await tx.coBrokeRequest.findUnique({ where: { id: input.requestId } });
      if (!request || request.requesterOrgId !== actor.orgId || request.status !== 'ACCEPTED' || !request.networkId)
        throw new BadRequestException('Choose your accepted approved-network property request');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${request.networkId}`},0))`;
      await this.lead(tx, actor, input.leadId);
      if (![request.requesterOrgId, request.ownerOrgId].includes(input.payerOrgId))
        throw new BadRequestException('The two firms must choose one participating firm to pay');
      const at = new Date(input.scheduledAt);
      if (!Number.isFinite(at.getTime()) || at.getTime() < Date.now() + 60000) throw new BadRequestException('Choose a future visit time');
      const previous = await tx.coBrokeVisit.findUnique({
        where: { requesterOrgId_requestKey: { requesterOrgId: actor.orgId!, requestKey: input.clientMutationId } },
      });
      if (previous) {
        if (previous.createdById !== actor.id || previous.fingerprint !== fingerprint) throw new ConflictException('This request belongs to another visit');
        await this.live(tx, previous);
        return this.dto(previous, actor);
      }
      const row = await tx.coBrokeVisit.create({
        data: {
          commissionSharePct: request.sharePct,
          requestKey: input.clientMutationId,
          fingerprint,
          networkId: request.networkId,
          requestId: request.id,
          requesterOrgId: request.requesterOrgId,
          propertyOrgId: request.ownerOrgId,
          createdById: actor.id,
          leadId: input.leadId,
          listingId: request.listingId,
          scheduledAt: at,
          durationMinutes: input.durationMinutes,
          priority: input.priority,
          dispatchMode: input.dispatchMode,
          payoutPaise: input.payoutPaise,
          payerOrgId: input.payerOrgId,
          terms: input.terms,
          clientContactApproved: input.clientContactApproved,
        },
      });
      await this.live(tx, row);
      await this.audit(tx, actor, 'create', row, { payoutPaise: row.payoutPaise, payerOrgId: row.payerOrgId, bothFirmApprovalsRequired: true });
      return this.dto(row, actor);
    });
  }
  private dto(row: CoBrokeVisit, user: RequestUser) {
    return {
      id: row.id,
      networkId: row.networkId,
      requestId: row.requestId,
      scheduledAt: row.scheduledAt.toISOString(),
      durationMinutes: row.durationMinutes,
      priority: row.priority,
      dispatchMode: row.dispatchMode,
      state: row.state,
      revision: row.revision,
      payoutPaise: row.payoutPaise,
      payerOrgId: row.payerOrgId,
      requesterOrgId: row.requesterOrgId,
      propertyOrgId: row.propertyOrgId,
      requesterApproved: !!row.requesterApprovedById,
      propertyApproved: !!row.propertyApprovedById,
      dueAt: row.dueAt?.toISOString() ?? null,
      acceptedUserId: row.acceptedUserId,
      canApprove: user.role === 'BROKER_ADMIN' && !user.delegatedActor && hasDelegatedAccess(user, 'cobroking', 'approve'),
      clientContactApproved: row.clientContactApproved,
      terms: [row.requesterOrgId, row.propertyOrgId].includes(user.orgId!) ? row.terms : undefined,
    };
  }
  async list(user: RequestUser, networkId: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    await approvedNetworkMember(this.db, networkId, actor.orgId!);
    const rows = await this.db.coBrokeVisit.findMany({
      where: {
        networkId,
        AND: [
          { OR: [{ requesterOrgId: actor.orgId! }, { propertyOrgId: actor.orgId! }, { acceptedUserId: actor.id, acceptedOrgId: actor.orgId! }] },
          ...(actor.role === 'BROKER_AGENT' ? [{ OR: [{ createdById: actor.id }, { acceptedUserId: actor.id, acceptedOrgId: actor.orgId! }] }] : []),
        ],
      },
      orderBy: [{ scheduledAt: 'desc' }, { id: 'asc' }],
      take: 100,
    });
    const result = [];
    for (const row of rows) {
      try {
        await this.db.$transaction((tx) => this.scope(tx, actor, row.id));
        result.push(this.dto(row, actor));
      } catch (e) {
        if (!(e instanceof NotFoundException || e instanceof ForbiddenException)) throw e;
      }
    }
    return result;
  }
  async detail(user: RequestUser, id: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(async (tx) => {
      const row = await this.scope(tx, actor, id);
      await this.audit(tx, actor, 'view', row);
      return this.dto(row, actor);
    });
  }
  private async locked(tx: Prisma.TransactionClient, user: RequestUser, id: string, requireLive = true) {
    const first = await this.scope(tx, user, id, true, requireLive);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${first.networkId}`},0))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-visit:${id}`},0))`;
    return this.scope(tx, user, id, true, requireLive);
  }
  async approve(user: RequestUser, id: string, expectedRevision: number) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'approve');
    this.admin(actor);
    return this.db.$transaction(async (tx) => {
      const row = await this.locked(tx, actor, id);
      if (row.revision !== expectedRevision) throw new ConflictException('Terms changed; review the current visit');
      if (!['DRAFT', 'READY'].includes(row.state)) throw new BadRequestException('This visit has already progressed');
      const requester = actor.orgId === row.requesterOrgId,
        key = requester ? 'requesterApprovedById' : 'propertyApprovedById';
      if (row[key] === actor.id) return this.dto(row, actor);
      const complete = requester ? !!row.propertyApprovedById : !!row.requesterApprovedById;
      if (complete) {
        const other = await this.actors.current(
          (requester ? row.propertyApprovedById : row.requesterApprovedById)!,
          requester ? row.propertyOrgId : row.requesterOrgId,
          'approve',
        );
        this.admin(other);
      }
      const now = new Date();
      const next = await tx.coBrokeVisit.update({
        where: { id },
        data: {
          [key]: actor.id,
          ...(!requester ? { propertyContactApproved: true } : {}),
          ...(complete ? { state: 'READY', approvedAt: now, dueAt: coBrokeDispatchDue(row.scheduledAt, now, row.priority as CoBrokePriority) } : {}),
        },
      });
      await this.audit(tx, actor, 'terms.approve', next, {
        revision: row.revision,
        payoutPaise: row.payoutPaise,
        payerOrgId: row.payerOrgId,
        party: requester ? 'REQUESTER' : 'PROPERTY',
        ready: complete,
      });
      return this.dto(next, actor);
    });
  }
  async revise(
    user: RequestUser,
    id: string,
    expectedRevision: number,
    patch: { payoutPaise: number; payerOrgId: string; terms: string; clientContactApproved: boolean },
  ) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    this.admin(actor);
    return this.db.$transaction(async (tx) => {
      const row = await this.locked(tx, actor, id);
      if (row.revision !== expectedRevision) throw new ConflictException('Visit changed; refresh first');
      if (!['DRAFT', 'READY', 'OFFERED', 'ESCALATED'].includes(row.state) || row.acceptedUserId)
        throw new BadRequestException('Accepted or completed terms are immutable; cancel and create a reviewed replacement');
      if (![row.requesterOrgId, row.propertyOrgId].includes(patch.payerOrgId)) throw new BadRequestException('Choose a participating paying firm');
      await tx.coBrokeVisitOffer.updateMany({ where: { visitId: id, state: 'OFFERED' }, data: { state: 'CANCELLED' } });
      const next = await tx.coBrokeVisit.update({
        where: { id },
        data: {
          ...patch,
          state: 'DRAFT',
          revision: { increment: 1 },
          propertyContactApproved: false,
          requesterApprovedById: null,
          propertyApprovedById: null,
          approvedAt: null,
          dueAt: null,
          dispatchedRounds: 0,
        },
      });
      await this.audit(tx, actor, 'terms.revise', next, {
        previousRevision: row.revision,
        previousPayoutPaise: row.payoutPaise,
        previousPayerOrgId: row.payerOrgId,
        approvalsInvalidated: true,
      });
      return this.dto(next, actor);
    });
  }
  async reschedule(user: RequestUser, id: string, expectedRevision: number, scheduledAt: string, priority: CoBrokePriority) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    this.admin(actor);
    return this.db.$transaction(async (tx) => {
      const row = await this.locked(tx, actor, id);
      if (row.revision !== expectedRevision) throw new ConflictException('Visit changed');
      if (!['DRAFT', 'READY', 'OFFERED', 'ACCEPTED', 'ESCALATED'].includes(row.state) || row.proofVerifiedAt)
        throw new BadRequestException('A completed/proved visit cannot be rescheduled');
      const date = new Date(scheduledAt);
      if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() + 60000) throw new BadRequestException('Choose a future visit time');
      await tx.coBrokeVisitOffer.updateMany({ where: { visitId: id, state: { in: ['OFFERED', 'ACCEPTED'] } }, data: { state: 'CANCELLED' } });
      const complete = !!row.requesterApprovedById && !!row.propertyApprovedById,
        now = new Date();
      const next = await tx.coBrokeVisit.update({
        where: { id },
        data: {
          scheduledAt: date,
          priority,
          revision: { increment: 1 },
          state: complete ? 'READY' : 'DRAFT',
          dueAt: complete ? coBrokeDispatchDue(date, now, priority) : null,
          acceptedUserId: null,
          acceptedOrgId: null,
          acceptedAt: null,
          dispatchedRounds: 0,
        },
      });
      await this.audit(tx, actor, 'reschedule', next, { previousRevision: row.revision, oldOffersInvalidated: true });
      return this.dto(next, actor);
    });
  }
  async cancel(user: RequestUser, id: string, reason: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, 'edit');
    this.admin(actor);
    return this.db.$transaction(async (tx) => {
      const row = await this.locked(tx, actor, id, false);
      if (row.state === 'CANCELLED') return this.dto(row, actor);
      if (row.clearedAt || ['CLEARED', 'PAID'].includes(row.state))
        throw new BadRequestException('Retain the financial record; use a documented dispute/correction');
      await tx.coBrokeVisitOffer.updateMany({ where: { visitId: id, state: { in: ['OFFERED', 'ACCEPTED'] } }, data: { state: 'CANCELLED' } });
      const next = await tx.coBrokeVisit.update({ where: { id }, data: { state: 'CANCELLED', revision: { increment: 1 }, disputeReason: reason } });
      await this.audit(tx, actor, 'cancel', next, { reason });
      return this.dto(next, actor);
    });
  }
}
