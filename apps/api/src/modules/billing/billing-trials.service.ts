import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import type { Prisma } from '@prisma/client';

const ACTIVATION = 'business-30-day-launch';
@Injectable()
export class BillingTrialsService {
  constructor(private readonly prisma: PrismaService) {}

  private eligible(tx: Prisma.TransactionClient, cutoffAt: Date) {
    return tx.organization.findMany({
      where: { status: 'ACTIVE', createdAt: { lte: cutoffAt }, trialClaim: null },
      select: { id: true, updatedAt: true },
      orderBy: { id: 'asc' },
    });
  }
  private digest(rows: { id: string; updatedAt: Date }[]) {
    return createHash('sha256')
      .update(JSON.stringify(rows.map((x) => [x.id, x.updatedAt.toISOString()])))
      .digest('hex');
  }
  async preview() {
    const activation = await this.prisma.billingActivation.findUnique({ where: { id: ACTIVATION } });
    const cutoffAt = activation?.cutoffAt ?? new Date();
    const rows = await this.eligible(this.prisma, cutoffAt);
    return {
      activation,
      cutoffAt,
      eligibleCount: rows.length,
      selectionHash: this.digest(rows),
      alreadyClaimedCount: await this.prisma.organizationTrial.count(),
    };
  }
  async activate(actor: RequestUser, input: { cutoffAt: string; reviewedEligibleCount: number; selectionHash: string }) {
    const cutoffAt = new Date(input.cutoffAt);
    if (!Number.isFinite(cutoffAt.valueOf()) || cutoffAt > new Date()) throw new BadRequestException('Invalid activation cutoff');
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('billing:trial-activation'))`;
        const existing = await tx.billingActivation.findUnique({ where: { id: ACTIVATION } });
        if (existing?.completedAt) return { activation: existing, alreadyActivated: true, granted: 0 };
        const rows = await this.eligible(tx, cutoffAt);
        if (rows.length !== input.reviewedEligibleCount || this.digest(rows) !== input.selectionHash)
          throw new ConflictException('Eligible firms changed; refresh the activation preview');
        const plan = await tx.plan.findUnique({ where: { code: 'BUSINESS' } });
        if (!plan?.isActive) throw new BadRequestException('Active Business plan is required');
        const startsAt = new Date(),
          endsAt = new Date(startsAt.valueOf() + 30 * 86400000);
        for (const org of rows) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${org.id}`}))`;
          // Trial claims are immutable and shared with signup. An already-claimed firm never renews its trial.
          if (await tx.organizationTrial.findUnique({ where: { organizationId: org.id } }))
            throw new ConflictException('Trial eligibility changed; refresh preview');
          await tx.organizationTrial.create({ data: { organizationId: org.id, startsAt, endsAt, source: 'ACTIVATION_TRIAL' } });
          await tx.planGrant.create({
            data: {
              organizationId: org.id,
              planId: plan.id,
              startsAt,
              endsAt,
              source: 'ACTIVATION_TRIAL',
              reason: 'One-time 30-day Business launch trial',
              createdById: actor.id,
              requestKey: `launch-trial:${org.id}`,
            },
          });
          await tx.auditLog.create({
            data: {
              actorId: actor.id,
              actorRole: actor.role,
              organizationId: org.id,
              action: 'billing.trial.activate',
              entity: 'Organization',
              entityId: org.id,
              meta: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), planCode: plan.code },
            },
          });
        }
        const activation = await tx.billingActivation.create({
          data: { id: ACTIVATION, cutoffAt, actorId: actor.id, activatedAt: startsAt, completedAt: new Date() },
        });
        return { activation, granted: rows.length, alreadyActivated: false };
      },
      { timeout: 30000 },
    );
  }
}
