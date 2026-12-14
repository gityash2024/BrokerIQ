import { ModulesService } from '../../core/features/modules.service';
import { JobsService } from '../../core/jobs/jobs.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { SettingsService } from '../../core/settings/settings.service';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { planIncludesModule } from '@brokeriq/shared';
import { ConflictException, ForbiddenException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type CoBrokeVisit } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { CoBrokingActorService } from './cobroking-actor.service';
import { approvedNetworkMember } from './cobroking-networks.service';
import { CoBrokingVisitsService } from './cobroking-visits.service';
import { CO_BROKE_ACK_MS, coBrokeAssistedNext, coBrokeOfferCurrent, rankCoBrokeCandidates, type CoBrokeDispatchCandidate } from './cobroking-dispatch-policy';
export const dispatchPolicySchema = z
  .object({
    rankBy: z
      .array(z.enum(['workload', 'distance', 'response']))
      .min(1)
      .max(3)
      .refine((a) => new Set(a).size === a.length),
    maxActive: z.number().int().min(1).max(20),
    maxDaily: z.number().int().min(1).max(100),
    maxDistanceKm: z.number().min(0).max(500).nullable(),
    tieBreak: z.enum(['OLDEST_ASSIGNMENT_THEN_ID', 'FEWEST_TODAY_THEN_ID', 'STABLE_ID']),
    priorityOrder: z
      .array(z.enum(['EMERGENCY', 'URGENT', 'NORMAL']))
      .length(3)
      .refine((a) => new Set(a).size === 3)
      .default(['EMERGENCY', 'URGENT', 'NORMAL']),
  })
  .strict();
const defaultPolicy = { rankBy: ['workload', 'distance', 'response'], maxActive: 1, maxDaily: 6, maxDistanceKm: null, tieBreak: 'OLDEST_ASSIGNMENT_THEN_ID' };
export const dutySchema = z
  .object({
    optedIn: z.boolean(),
    onDuty: z.boolean(),
    breakUntil: z.string().datetime({ offset: true }).nullable(),
    maxActive: z.number().int().min(1).max(20),
    maxDaily: z.number().int().min(1).max(100),
    locationConsent: z.boolean(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
  })
  .strict()
  .refine(
    (v) => (v.latitude === null) === (v.longitude === null) && ((!v.latitude && !v.longitude) || v.locationConsent),
    'Location requires consent and a coordinate pair',
  );
const activeStates = ['ACCEPTED', 'PROOF_PENDING', 'PROVED', 'OUTCOME_RECORDED', 'OWNER_PENDING', 'DISPUTED'];
export async function coBrokeAgentLock(tx: Prisma.TransactionClient, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`visit-agent-global:${userId}`},0))`;
}
export async function hasCoBrokeConflict(tx: Prisma.TransactionClient, userId: string, start: Date, minutes: number, exceptId = '') {
  const end = new Date(start.getTime() + minutes * 60000);
  const rows = await tx.coBrokeVisit.findMany({
    where: {
      acceptedUserId: userId,
      id: { not: exceptId },
      state: { in: activeStates },
      scheduledAt: { lt: end, gte: new Date(start.getTime() - 240 * 60000) },
    },
    select: { scheduledAt: true, durationMinutes: true },
  });
  return rows.some((r) => r.scheduledAt.getTime() + r.durationMinutes * 60000 > start.getTime());
}
const km = (a: number, b: number, c: number, d: number) => {
  const rad = Math.PI / 180,
    x = Math.sin(((c - a) * rad) / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(((d - b) * rad) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
};
@Injectable()
export class CoBrokingDispatchService implements OnModuleInit {
  private readonly logger = new Logger(CoBrokingDispatchService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly actors: CoBrokingActorService,
    private readonly visits: CoBrokingVisitsService,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionAccessService,
    private readonly modules: ModulesService,
  ) {}
  onModuleInit() {
    this.jobs.register('cobroking.notice', async (payload) => {
      if (typeof payload.notificationId !== 'string') return;
      const note = await this.db.notification.findUnique({ where: { id: payload.notificationId } });
      if (!note) return;
      const data = note.data as { visitId?: string };
      if (!data?.visitId) return;
      const visit = await this.db.coBrokeVisit.findUnique({ where: { id: data.visitId } });
      if (!visit) return;
      try {
        const user = await this.db.user.findUnique({ where: { id: note.userId }, select: { role: true, organizationId: true, status: true } });
        if (!user || user.status !== 'ACTIVE') return;
        if (user.role !== 'SUPER_ADMIN') {
          await this.actors.current(note.userId, user.organizationId ?? undefined);
          await approvedNetworkMember(this.db, visit.networkId, user.organizationId!);
        }
        if (note.kind === 'COBROKE_OFFER') {
          if (
            visit.state !== 'OFFERED' ||
            !(await this.db.coBrokeVisitOffer.findFirst({
              where: { visitId: visit.id, userId: note.userId, state: 'OFFERED', visitRevision: visit.revision, expiresAt: { gt: new Date() } },
            }))
          )
            return;
          await this.db.$transaction((tx) => this.visits.live(tx, visit));
        }
        await this.notifications.dispatchSaved(note);
      } catch {
        throw new Error('Co-broking notification delivery not confirmed; in-app record retained');
      }
    });
  }
  async policy(user: RequestUser, networkId: string, input?: z.input<typeof dispatchPolicySchema>) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined, input ? 'edit' : 'view');
    await approvedNetworkMember(this.db, networkId, actor.orgId!);
    const n = await this.db.coBrokeNetwork.findUniqueOrThrow({ where: { id: networkId } });
    if (input) {
      if (actor.role !== 'BROKER_ADMIN' || actor.delegatedActor || n.ownerOrgId !== actor.orgId)
        throw new ForbiddenException('Network owner Broker Admin manages dispatch policy');
      const valid = dispatchPolicySchema.parse(input);
      await this.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${networkId}`},0))`;
        await tx.coBrokeNetwork.update({ where: { id: networkId }, data: { dispatchPolicy: valid } });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorRole: actor.role,
            organizationId: actor.orgId,
            action: 'cobroke.dispatch.policy',
            entity: 'CoBrokeNetwork',
            entityId: networkId,
            meta: valid,
          },
        });
      });
      return valid;
    }
    return dispatchPolicySchema.parse(n.dispatchPolicy ?? defaultPolicy);
  }
  async duty(user: RequestUser, networkId: string, input?: z.infer<typeof dutySchema>) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    await approvedNetworkMember(this.db, networkId, actor.orgId!);
    if (!input)
      return this.db.coBrokeDuty.findUnique({
        where: { networkId_userId: { networkId, userId: actor.id } },
        select: { optedIn: true, onDuty: true, breakUntil: true, maxActive: true, maxDaily: true, locationConsentAt: true, locationAt: true },
      });
    const valid = dutySchema.parse(input);
    return this.db.$transaction(async (tx) => {
      await coBrokeAgentLock(tx, actor.id);
      await approvedNetworkMember(tx, networkId, actor.orgId!);
      const data = {
        organizationId: actor.orgId!,
        optedIn: valid.optedIn,
        onDuty: valid.optedIn && valid.onDuty,
        breakUntil: valid.breakUntil ? new Date(valid.breakUntil) : null,
        maxActive: valid.maxActive,
        maxDaily: valid.maxDaily,
        latitude: valid.locationConsent ? valid.latitude : null,
        longitude: valid.locationConsent ? valid.longitude : null,
        locationAt: valid.locationConsent && valid.latitude !== null ? new Date() : null,
        locationConsentAt: valid.locationConsent ? new Date() : null,
      };
      const r = await tx.coBrokeDuty.upsert({
        where: { networkId_userId: { networkId, userId: actor.id } },
        create: { networkId, userId: actor.id, ...data },
        update: data,
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.delegatedActor ? 'SUB_BROKER_ADMIN' : actor.role,
          organizationId: actor.orgId,
          action: 'cobroke.duty.update',
          entity: 'CoBrokeDuty',
          entityId: r.id,
          meta: { optedIn: r.optedIn, onDuty: r.onDuty, locationConsent: valid.locationConsent },
        },
      });
      return { optedIn: r.optedIn, onDuty: r.onDuty, breakUntil: r.breakUntil, maxActive: r.maxActive, maxDaily: r.maxDaily };
    });
  }
  private async eligible(tx: Prisma.TransactionClient, row: CoBrokeVisit, now: Date) {
    const n = await tx.coBrokeNetwork.findUniqueOrThrow({ where: { id: row.networkId } }),
      policy = dispatchPolicySchema.parse(n.dispatchPolicy ?? defaultPolicy),
      duties = await tx.coBrokeDuty.findMany({
        where: { networkId: row.networkId, organizationId: { in: [row.requesterOrgId, row.propertyOrgId] }, optedIn: true, onDuty: true },
        orderBy: { userId: 'asc' },
      }),
      listing = await tx.listing.findUnique({ where: { id: row.listingId }, select: { latitude: true, longitude: true } }),
      candidates: CoBrokeDispatchCandidate[] = [];
    const startDay = new Date(Math.floor((now.getTime() + 330 * 60000) / 86400000) * 86400000 - 330 * 60000); // rolling workload is actual accepted events; no client-supplied scores.
    for (const d of duties) {
      try {
        await approvedNetworkMember(tx, row.networkId, d.organizationId);
        await this.actors.current(d.userId, d.organizationId, 'view');
      } catch {
        continue;
      }
      const [active, today, last, legacy] = await Promise.all([
        tx.coBrokeVisit.count({ where: { acceptedUserId: d.userId, state: { in: activeStates }, id: { not: row.id } } }),
        tx.coBrokeVisitOffer.count({ where: { userId: d.userId, acceptedAt: { gte: startDay } } }),
        tx.coBrokeVisitOffer.findMany({
          where: { userId: d.userId, acceptedAt: { not: null } },
          orderBy: { acceptedAt: 'desc' },
          take: 20,
          select: { offeredAt: true, acceptedAt: true },
        }),
        tx.siteVisit.count({
          where: {
            assignedToId: d.userId,
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
            scheduledAt: { gte: new Date(row.scheduledAt.getTime() - 60 * 60000), lt: new Date(row.scheduledAt.getTime() + row.durationMinutes * 60000) },
          },
        }),
      ]);
      const stale = !d.locationAt || now.getTime() - d.locationAt.getTime() > 30 * 60000,
        distanceKm =
          !stale &&
          d.locationConsentAt &&
          d.latitude !== null &&
          d.longitude !== null &&
          listing?.latitude !== null &&
          listing?.longitude !== null &&
          listing?.latitude !== undefined &&
          listing?.longitude !== undefined
            ? km(d.latitude, d.longitude, listing.latitude, listing.longitude)
            : null;
      const candidate: CoBrokeDispatchCandidate = {
        userId: d.userId,
        organizationId: d.organizationId,
        approved: true,
        actorAllowed: true,
        optedIn: d.optedIn,
        onDuty: d.onDuty,
        breakUntil: d.breakUntil,
        activeAssignments: active,
        assignmentsToday: today,
        distanceKm,
        responseSeconds: last.length ? last.reduce((a, r) => a + Math.max(0, r.acceptedAt!.getTime() - r.offeredAt.getTime()) / 1000, 0) / last.length : null,
        lastAssignedAt: last[0]?.acceptedAt ?? null,
        conflicting: legacy > 0 || (await hasCoBrokeConflict(tx, d.userId, row.scheduledAt, row.durationMinutes, row.id)),
      };
      if (active < d.maxActive && today < d.maxDaily) candidates.push(candidate);
    }
    return rankCoBrokeCandidates(candidates, policy, now);
  }
  private async notify(tx: Prisma.TransactionClient, ids: string[], kind: string, visitId: string, title: string) {
    for (const userId of [...new Set(ids)]) {
      const note = await tx.notification.create({ data: { userId, kind, title, link: '/broker/network?tab=visits', data: { visitId } } });
      await tx.job.create({ data: { type: 'cobroking.notice', key: 'cobroke-notice:' + note.id, payload: { notificationId: note.id }, maxAttempts: 1 } });
    }
  }
  private async escalate(tx: Prisma.TransactionClient, row: CoBrokeVisit, reason: string) {
    if (row.state === 'ESCALATED') return;
    await tx.coBrokeVisit.update({ where: { id: row.id }, data: { state: 'ESCALATED' } });
    const ids = await tx.user.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        OR: [{ role: 'SUPER_ADMIN' }, { role: 'BROKER_ADMIN', organizationId: { in: [row.requesterOrgId, row.propertyOrgId] } }],
      },
      select: { id: true },
    });
    await this.notify(
      tx,
      ids.map((x) => x.id),
      'COBROKE_OPERATIONS',
      row.id,
      'Co-broking visit needs Operations review',
    );
    await tx.auditLog.create({
      data: {
        actorRole: 'COBROKING_WORKER',
        organizationId: row.requesterOrgId,
        action: 'cobroke.dispatch.escalate',
        entity: 'CoBrokeVisit',
        entityId: row.id,
        meta: { reason },
      },
    });
  }
  async advance(id: string, now = new Date()) {
    return this.db.$transaction(
      async (tx) => {
        const first = await tx.coBrokeVisit.findUnique({ where: { id } });
        if (!first || !['READY', 'OFFERED'].includes(first.state)) return { state: first?.state ?? 'MISSING' };
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${first.networkId}`},0))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-visit:${id}`},0))`;
        const row = await tx.coBrokeVisit.findUniqueOrThrow({ where: { id } });
        if (!['READY', 'OFFERED'].includes(row.state) || row.acceptedUserId || !row.dueAt || row.dueAt > now) return { state: row.state };
        try {
          await this.visits.live(tx, row);
          if ((await this.settings.getAppConfig()).monetization.freeMode === false && (await this.modules.enabled('billing'))) {
            if (!planIncludesModule((await this.subscriptions.resolve(row.requesterOrgId)).plan.code, 'cobroking'))
              throw new Error('Current plan no longer permits new dispatch');
          }
          for (const [userId, orgId] of [
            [row.requesterApprovedById, row.requesterOrgId],
            [row.propertyApprovedById, row.propertyOrgId],
          ]) {
            if (!userId) throw Error('Missing approval');
            const actor = await this.actors.current(userId, orgId ?? undefined, 'approve');
            if (actor.role !== 'BROKER_ADMIN' || actor.delegatedActor) throw Error('Approval revoked');
          }
          await this.actors.current(row.createdById, row.requesterOrgId, 'create');
        } catch {
          await tx.coBrokeVisitOffer.updateMany({ where: { visitId: id, state: 'OFFERED' }, data: { state: 'CANCELLED' } });
          await this.escalate(tx, row, 'Current network, property or approving authority unavailable');
          return { state: 'ESCALATED' };
        }
        await tx.coBrokeVisitOffer.updateMany({ where: { visitId: id, state: 'OFFERED', expiresAt: { lte: now } }, data: { state: 'EXPIRED' } });
        if (await tx.coBrokeVisitOffer.count({ where: { visitId: id, state: 'OFFERED', expiresAt: { gt: now } } })) return { state: 'OFFERED' };
        if (row.dispatchMode === 'ASSISTED' && coBrokeAssistedNext(row.dispatchedRounds).action === 'ESCALATE_OPERATIONS') {
          await this.escalate(tx, row, 'Initial offer and two retries exhausted');
          return { state: 'ESCALATED' };
        }
        let eligible = await this.eligible(tx, row, now);
        if (row.dispatchMode === 'FULL_AUTO') {
          const used = await tx.coBrokeVisitOffer.findMany({ where: { visitId: id, visitRevision: row.revision }, select: { userId: true } });
          eligible = eligible.filter((c) => !used.some((x) => x.userId === c.userId)).slice(0, 1);
        }
        if (!eligible.length) {
          await this.escalate(tx, row, 'No current eligible on-duty partner');
          return { state: 'ESCALATED' };
        }
        const round = row.dispatchedRounds + 1,
          snapshot = {
            revision: row.revision,
            payoutPaise: row.payoutPaise,
            payerOrgId: row.payerOrgId,
            commissionSharePct: row.commissionSharePct,
            terms: row.terms,
            scheduledAt: row.scheduledAt.toISOString(),
            requesterApprovedById: row.requesterApprovedById,
            propertyApprovedById: row.propertyApprovedById,
          };
        await tx.coBrokeVisitOffer.createMany({
          data: eligible.map((c) => ({
            visitId: id,
            userId: c.userId,
            organizationId: c.organizationId,
            visitRevision: row.revision,
            round,
            termsSnapshot: snapshot,
            offeredAt: now,
            expiresAt: new Date(now.getTime() + CO_BROKE_ACK_MS),
          })),
        });
        await tx.coBrokeVisit.update({ where: { id }, data: { state: 'OFFERED', dispatchedRounds: round } });
        await this.notify(
          tx,
          eligible.map((x) => x.userId),
          'COBROKE_OFFER',
          id,
          'New co-broking visit offer · respond within2minutes',
        );
        await tx.auditLog.create({
          data: {
            actorRole: 'COBROKING_WORKER',
            organizationId: row.requesterOrgId,
            action: 'cobroke.dispatch.offer',
            entity: 'CoBrokeVisit',
            entityId: id,
            meta: { round, revision: row.revision, count: eligible.length, mode: row.dispatchMode },
          },
        });
        return { state: 'OFFERED', round, count: eligible.length };
      },
      { timeout: 30000 },
    );
  }
  async offers(user: RequestUser, networkId: string) {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    await approvedNetworkMember(this.db, networkId, actor.orgId!);
    const rows = await this.db.coBrokeVisitOffer.findMany({
      where: { userId: actor.id, organizationId: actor.orgId!, visit: { networkId }, state: { in: ['OFFERED', 'ACCEPTED'] } },
      include: { visit: true },
      orderBy: { offeredAt: 'desc' },
      take: 100,
    });
    const result = [];
    for (const r of rows) {
      try {
        await this.db.$transaction((tx) => this.visits.live(tx, r.visit));
        if (r.visit.revision !== r.visitRevision || (r.state === 'OFFERED' && r.expiresAt <= new Date())) continue;
        result.push({
          id: r.id,
          visitId: r.visitId,
          state: r.state,
          expiresAt: r.expiresAt,
          scheduledAt: r.visit.scheduledAt,
          durationMinutes: r.visit.durationMinutes,
          priority: r.visit.priority,
          payoutPaise: r.visit.payoutPaise,
          commissionSharePct: r.visit.commissionSharePct,
          revision: r.visitRevision,
          terms: r.visit.terms,
        });
      } catch {
        continue;
      }
    }
    return result;
  }
  async accept(user: RequestUser, offerId: string, action: 'accept' | 'decline') {
    const actor = await this.actors.current(user.id, user.orgId ?? undefined);
    return this.db.$transaction(
      async (tx) => {
        const first = await tx.coBrokeVisitOffer.findFirst({
          where: { id: offerId, userId: actor.id, organizationId: actor.orgId! },
          include: { visit: true },
        });
        if (!first) throw new ForbiddenException('Current personal offer required');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-network:${first.visit.networkId}`},0))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cobroke-visit:${first.visitId}`},0))`;
        await coBrokeAgentLock(tx, actor.id);
        const offer = await tx.coBrokeVisitOffer.findUniqueOrThrow({ where: { id: offerId }, include: { visit: true } }),
          row = offer.visit;
        if (![row.requesterOrgId, row.propertyOrgId].includes(actor.orgId!))
          throw new ForbiddenException('Only the client and property firms may receive or accept visit offers');
        await approvedNetworkMember(tx, row.networkId, actor.orgId!);
        await this.visits.live(tx, row);
        if (offer.state === 'ACCEPTED' && row.acceptedUserId === actor.id && row.revision === offer.visitRevision)
          return { state: 'ACCEPTED', visitId: row.id };
        if (
          !coBrokeOfferCurrent({
            state: offer.state,
            visitRevision: row.revision,
            offeredRevision: offer.visitRevision,
            expiresAt: offer.expiresAt,
            now: new Date(),
            acceptedUserId: row.acceptedUserId,
          }) ||
          row.state !== 'OFFERED'
        )
          throw new ConflictException('Offer expired, changed or already accepted');
        if (action === 'decline') {
          await tx.coBrokeVisitOffer.update({ where: { id: offer.id }, data: { state: 'DECLINED', declinedAt: new Date() } });
          await this.visits.audit(tx, actor, 'offer.decline', row, { offerId: offer.id });
          return { state: 'DECLINED', visitId: row.id };
        }
        if (!(await this.eligible(tx, row, new Date())).some((c) => c.userId === actor.id))
          throw new ConflictException('You are no longer eligible or have another visit');
        for (const [id, orgId] of [
          [row.requesterApprovedById, row.requesterOrgId],
          [row.propertyApprovedById, row.propertyOrgId],
        ]) {
          if (!id) throw new ConflictException('Approval changed');
          const a = await this.actors.current(id, orgId ?? undefined, 'approve');
          if (a.role !== 'BROKER_ADMIN' || a.delegatedActor) throw new ConflictException('Approval changed');
        }
        const now = new Date();
        const changed = await tx.coBrokeVisit.updateMany({
          where: { id: row.id, revision: offer.visitRevision, state: 'OFFERED', acceptedUserId: null },
          data: { state: 'ACCEPTED', acceptedUserId: actor.id, acceptedOrgId: actor.orgId, acceptedAt: now },
        });
        if (changed.count !== 1) throw new ConflictException('Another partner accepted first');
        await tx.coBrokeVisitOffer.update({ where: { id: offer.id }, data: { state: 'ACCEPTED', acceptedAt: now } });
        await tx.coBrokeVisitOffer.updateMany({ where: { visitId: row.id, state: 'OFFERED', id: { not: offer.id } }, data: { state: 'CANCELLED' } });
        await this.visits.audit(tx, actor, 'offer.accept', row, { offerId: offer.id, revision: row.revision });
        return { state: 'ACCEPTED', visitId: row.id };
      },
      { timeout: 30000 },
    );
  }
  @Cron('*/15 * * * * *') async tick() {
    if (!env().JOBS_ENABLED) return;
    const rows = await this.db.coBrokeVisit.findMany({
      where: { state: { in: ['READY', 'OFFERED'] }, dueAt: { lte: new Date() } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      take: 100,
      select: { id: true, priority: true, dueAt: true, network: { select: { dispatchPolicy: true } } },
    });
    rows.sort((a, b) => {
      const pa = dispatchPolicySchema.parse(a.network.dispatchPolicy ?? defaultPolicy),
        pb = dispatchPolicySchema.parse(b.network.dispatchPolicy ?? defaultPolicy);
      return (
        pa.priorityOrder.indexOf(a.priority as 'NORMAL') - pb.priorityOrder.indexOf(b.priority as 'NORMAL') ||
        (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0) ||
        a.id.localeCompare(b.id)
      );
    });
    for (const row of rows) await this.advance(row.id).catch(() => this.logger.warn('Co-broking dispatch needs retry; no private visit details logged'));
  }
}
