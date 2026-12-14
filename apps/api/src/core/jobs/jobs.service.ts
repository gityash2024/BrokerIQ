import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma, type Job } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { env } from '../../config/env';
import { ModulesService } from '../features/modules.service';
import { SettingsService } from '../settings/settings.service';
import { SubscriptionAccessService } from '../usage/subscription-access.service';
import { planIncludesModule } from '@brokeriq/shared';

export type JobHandler = (payload: any, job: Job) => Promise<void>;

/** Financial receipts, imports, capture, lead ingestion and existing visit work are excluded. */
export function planLimitedJobModule(type: string): string | null {
  if (type === 'campaign.batch') return 'campaigns';
  if (type === 'social.post' || type === 'social.publish') return 'social_autopost';
  if (/^cobroking\.(?:dispatch|broadcast|offer)(?:\.|$)/.test(type)) return 'cobroking';
  return null;
}

const heavyJobTypes = [
  'import.extract',
  'import.pdf',
  'inventory.pdf.bulk',
  'property.video.extract',
  'connect.process',
  'organic.discovery',
  'organic.collect',
  'organic.enrich',
  'organic.publish',
  'organic.manual-transfer',
];

export class JobDeferred extends Error {
  constructor(
    message: string,
    readonly until: Date,
  ) {
    super(message);
  }
}

/**
 * Postgres-backed job queue (no Redis needed).
 * Workers poll with FOR UPDATE SKIP LOCKED so multiple API instances are safe.
 */
@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private handlers = new Map<string, JobHandler>();
  private running = false;
  private stopped = false;
  private heavyExecutions = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly access?: SubscriptionAccessService,
  ) {}

  /** Resolve billing scope from the queued entity, never from a caller-supplied organization. */
  private async assertJobPlan(job: Job) {
    const module = planLimitedJobModule(job.type);
    if (!module) return;
    if (!this.settings || !this.access) throw new Error('Plan authorization is unavailable for this outbound job');
    if (!(await this.modules.enabled('billing')) || (await this.settings.getAppConfig()).monetization.freeMode) return;
    const payload = job.payload as Record<string, unknown>;
    let orgId: string | null | undefined;
    if (module === 'campaigns') {
      if (typeof payload.campaignId !== 'string') throw new Error('Campaign dispatch requires an existing campaign');
      const campaign = await this.prisma.campaign.findUnique({ where: { id: payload.campaignId }, select: { organizationId: true, status: true } });
      // The original handler handles missing/cancelled work without sending.
      if (!campaign || !['RUNNING', 'SCHEDULED'].includes(campaign.status)) return;
      orgId = campaign.organizationId;
    } else if (module === 'social_autopost') {
      if (job.type === 'social.publish') {
        if (typeof payload.publicationId !== 'string') throw new Error('Social publishing requires an existing publication');
        const publication = await this.prisma.socialPublication.findUnique({
          where: { id: payload.publicationId },
          select: { organizationId: true, status: true },
        });
        if (!publication || publication.status !== 'QUEUED') return;
        orgId = publication.organizationId;
      } else {
        if (typeof payload.listingId !== 'string') throw new Error('Social publishing requires an existing listing');
        const listing = await this.prisma.listing.findFirst({
          where: { id: payload.listingId, deletedAt: null, status: 'ACTIVE' },
          select: { organizationId: true },
        });
        if (!listing) return;
        orgId = listing.organizationId;
      }
    } else {
      if (typeof payload.requestId !== 'string') throw new Error('Co-broking dispatch requires an existing scoped request');
      const request = await this.prisma.coBrokeRequest.findUnique({ where: { id: payload.requestId }, select: { ownerOrgId: true } });
      if (!request) throw new Error('Co-broking dispatch request is no longer available');
      orgId = request.ownerOrgId;
    }
    if (!orgId) throw new Error('Outbound dispatch requires a firm');
    if (payload.orgId && payload.orgId !== orgId) throw new Error('Outbound dispatch firm does not match its source record');
    if (!(await this.prisma.organization.findFirst({ where: { id: orgId, status: 'ACTIVE' }, select: { id: true } }))) {
      // Campaigns already have their own cancellation transition for a suspended firm.
      if (module === 'campaigns') return;
      throw new Error('Firm is inactive or missing');
    }
    const effective = await this.access.resolve(orgId);
    if (!planIncludesModule(effective.plan.code, module))
      throw new Error(`PLAN_LIMIT_REACHED: upgrade the plan before retrying ${module} dispatch; existing records are retained`);
  }

  register(type: string, handler: JobHandler) {
    this.handlers.set(type, handler);
  }

  async enqueue(type: string, payload: Record<string, unknown> = {}, opts: { runAt?: Date; key?: string; maxAttempts?: number; repeat?: boolean } = {}) {
    const data = { type, payload: payload as Prisma.InputJsonValue, runAt: opts.runAt ?? new Date(), key: opts.key, maxAttempts: opts.maxAttempts ?? 5 };
    if (opts.key) {
      if (opts.repeat)
        await this.prisma.job.updateMany({
          where: { key: opts.key, status: { in: ['DONE', 'FAILED'] } },
          data: { ...data, status: 'PENDING', attempts: 0, lockedAt: null, lastError: null },
        });
      // Prisma's empty-update upsert can become SELECT + INSERT and race for a
      // previously unseen key. PostgreSQL ON CONFLICT keeps concurrent scheduling atomic.
      await this.prisma.job.createMany({ data: [data], skipDuplicates: true });
      return this.prisma.job.findUniqueOrThrow({ where: { key: opts.key } });
    }
    return this.prisma.job.create({ data });
  }

  async cancel(key: string) {
    await this.prisma.job.deleteMany({ where: { key, status: 'PENDING' } });
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  @Interval(4000)
  async tick() {
    if (!env().JOBS_ENABLED || this.running || this.stopped) return;
    this.running = true;
    try {
      const jobs = await this.prisma.$transaction(async (tx) => {
        // The short claim lock serializes the heavy-job availability check across workers.
        // It is released before any extraction/OCR/model or provider work starts.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('brokeriq:job-claim'))`;
        return tx.$queryRaw<Job[]>(Prisma.sql`
          WITH ordinary AS (
            SELECT id FROM "Job" WHERE status = 'PENDING' AND "runAt" <= timezone('UTC', now()) AND type NOT IN (${Prisma.join(heavyJobTypes)})
            ORDER BY "runAt" ASC, id ASC LIMIT 10 FOR UPDATE SKIP LOCKED
          ), heavy AS (
            SELECT id FROM "Job" WHERE status = 'PENDING' AND "runAt" <= timezone('UTC', now()) AND type IN (${Prisma.join(heavyJobTypes)})
              AND NOT EXISTS (SELECT 1 FROM "Job" WHERE type IN (${Prisma.join(heavyJobTypes)}) AND status = 'RUNNING')
            ORDER BY "runAt" ASC, id ASC LIMIT 1 FOR UPDATE SKIP LOCKED
          )
          UPDATE "Job" SET status = 'RUNNING', "lockedAt" = timezone('UTC', now()), attempts = attempts + 1, "updatedAt" = timezone('UTC', now())
          WHERE id IN (SELECT id FROM ordinary UNION ALL SELECT id FROM heavy) RETURNING *`);
      });
      const ordinary: Job[] = [];
      for (const job of jobs) {
        if (!heavyJobTypes.includes(job.type)) {
          ordinary.push(job);
          continue;
        }
        // A large import must not hold up subsequent notification/CRM polling batches.
        const execution = this.execute(job)
          .catch(() => this.logger.error(`heavy job persistence failed: ${job.id}`))
          .finally(() => this.heavyExecutions.delete(execution));
        this.heavyExecutions.add(execution);
      }
      await Promise.all(ordinary.map((job) => this.execute(job)));
    } catch (e) {
      this.logger.error(`job tick failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async execute(job: Job) {
    const owned = { id: job.id, status: 'RUNNING' as const, attempts: job.attempts };
    if (!(await this.prisma.job.findFirst({ where: owned, select: { id: true } }))) return;
    try {
      await this.modules.assertPath(job.type, 'BROKER_ADMIN', 'job');
      const orgId = (job.payload as any)?.orgId;
      if (orgId && !(await this.prisma.organization.findFirst({ where: { id: orgId, status: 'ACTIVE' } }))) throw new Error('Firm is inactive or missing');
      await this.assertJobPlan(job);
    } catch (error) {
      await this.prisma.job.updateMany({ where: owned, data: { status: 'FAILED', lastError: (error as Error).message, lockedAt: null } });
      return;
    }
    const handler = this.handlers.get(job.type);
    if (!handler) {
      await this.prisma.job.updateMany({ where: owned, data: { status: 'FAILED', lastError: `No handler for ${job.type}`, lockedAt: null } });
      return;
    }
    if (!(await this.prisma.job.findFirst({ where: owned, select: { id: true } }))) return;
    const heartbeat = setInterval(() => {
      if (this.stopped) return;
      void this.prisma.job.updateMany({ where: owned, data: { lockedAt: new Date() } }).catch(() => this.logger.warn(`job heartbeat failed: ${job.id}`));
    }, 30_000);
    heartbeat.unref();
    try {
      await handler(job.payload, job);
      await this.prisma.job.updateMany({ where: owned, data: { status: 'DONE', lastError: null, lockedAt: null } });
    } catch (e) {
      if (e instanceof JobDeferred) {
        await this.prisma.job.updateMany({
          where: owned,
          data: { status: 'PENDING', lockedAt: null, runAt: e.until, lastError: e.message, attempts: { decrement: 1 } },
        });
        return;
      }
      const err = (e as Error).message?.slice(0, 1000) ?? 'error';
      const final = job.attempts >= job.maxAttempts;
      const backoffSec = Math.min(3600, 30 * 2 ** (job.attempts - 1));
      await this.prisma.job.updateMany({
        where: owned,
        data: { status: final ? 'FAILED' : 'PENDING', lockedAt: null, lastError: err, runAt: new Date(Date.now() + backoffSec * 1000) },
      });
      this.logger.warn(`job ${job.type}#${job.id} failed (attempt ${job.attempts}): ${err}`);
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Recover interrupted work. Keep finished history available to the Admin audit workspace. */
  @Interval(5 * 60 * 1000)
  async housekeeping() {
    if (!env().JOBS_ENABLED) return;
    // A crashed outbound send can already have reached the provider. Exhausted jobs
    // require review rather than an automatic second delivery.
    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "Job" SET status = (CASE WHEN attempts >= "maxAttempts" THEN 'FAILED' ELSE 'PENDING' END)::"JobStatus",
        "lastError" = 'Worker interrupted; inspect provider status before retrying outbound delivery',
        "lockedAt" = NULL, "updatedAt" = timezone('UTC', now())
      WHERE status = 'RUNNING' AND "lockedAt" < timezone('UTC', now()) - interval '10 minutes'`);
  }

  stats() {
    return this.prisma.job.groupBy({ by: ['status'], _count: { _all: true } });
  }
}
