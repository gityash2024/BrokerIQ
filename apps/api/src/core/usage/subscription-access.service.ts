import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type PlanGrant } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import { resolveSubscriptionPolicy } from './subscription-policy';

type Tx = Prisma.TransactionClient;
export type GrantInput = { planCode: string; startsAt: string; endsAt: string; reason: string; idempotencyKey?: string };

@Injectable()
export class SubscriptionAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(orgId: string, tx: Tx = this.prisma, now = new Date()) {
    const [sub, grants, free] = await Promise.all([
      tx.subscription.findUnique({ where: { organizationId: orgId }, include: { plan: true } }),
      tx.planGrant.findMany({ where: { organizationId: orgId, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, include: { plan: true } }),
      tx.plan.findFirst({ where: { priceMonthly: 0, isActive: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    if (!free) throw new BadRequestException('Free plan configuration is missing');
    return resolveSubscriptionPolicy(sub, grants, free, now);
  }

  list(orgId: string) {
    return this.prisma.planGrant.findMany({
      where: { organizationId: orgId },
      include: { plan: true },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async grant(actor: RequestUser, orgId: string, input: GrantInput, tx?: Tx): Promise<PlanGrant> {
    if (!tx) return this.prisma.$transaction((t) => this.grant(actor, orgId, input, t));
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
    if (!(await tx.organization.findUnique({ where: { id: orgId }, select: { id: true } }))) throw new NotFoundException('Firm not found');
    const startsAt = new Date(input.startsAt),
      endsAt = new Date(input.endsAt);
    if (!Number.isFinite(startsAt.valueOf()) || !Number.isFinite(endsAt.valueOf()) || endsAt <= startsAt || !input.reason.trim())
      throw new BadRequestException('Valid start/end and a reason are required');
    const plan = await tx.plan.findUnique({ where: { code: input.planCode } });
    if (!plan?.isActive) throw new BadRequestException('Plan not found or inactive');
    if (input.idempotencyKey) {
      const old = await tx.planGrant.findUnique({ where: { organizationId_requestKey: { organizationId: orgId, requestKey: input.idempotencyKey } } });
      if (old) {
        if (
          old.planId !== plan.id ||
          old.startsAt.valueOf() !== startsAt.valueOf() ||
          old.endsAt.valueOf() !== endsAt.valueOf() ||
          old.reason !== input.reason.trim()
        )
          throw new ConflictException('This request key belongs to a different grant');
        return old;
      }
    }
    const row = await tx.planGrant.create({
      data: { organizationId: orgId, planId: plan.id, startsAt, endsAt, reason: input.reason.trim(), createdById: actor.id, requestKey: input.idempotencyKey },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        actorRole: actor.role,
        organizationId: orgId,
        action: 'billing.grant.create',
        entity: 'PlanGrant',
        entityId: row.id,
        meta: { planCode: plan.code, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), reason: row.reason },
      },
    });
    return row;
  }

  async revoke(actor: RequestUser, orgId: string, id: string, reason: string, revision: number) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
      const row = await tx.planGrant.findFirst({ where: { id, organizationId: orgId } });
      if (!row) throw new NotFoundException('Grant not found');
      if (row.revokedAt) return row;
      if (row.revision !== revision) throw new ConflictException('Grant changed; refresh before revoking');
      if (!reason.trim()) throw new BadRequestException('Revocation reason is required');
      const revoked = await tx.planGrant.update({
        where: { id },
        data: { revokedAt: new Date(), revokedById: actor.id, revokeReason: reason.trim(), revision: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          organizationId: orgId,
          action: 'billing.grant.revoke',
          entity: 'PlanGrant',
          entityId: id,
          meta: { reason: reason.trim() },
        },
      });
      return revoked;
    });
  }
}
