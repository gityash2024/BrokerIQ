import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type Job } from '@prisma/client';
import { storedRolePermissions } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { JobsService, JobDeferred } from '../../core/jobs/jobs.service';
import { ModulesService } from '../../core/features/modules.service';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { MailService } from '../../core/mail/mail.service';
import { env } from '../../config/env';
import { billingNoticeCopy } from './billing-notice-copy';
import {
  billingNoticeKey,
  billingNoticeMilestone,
  latestNoticePeriod,
  type EndingNoticePeriod,
  type NoticeMilestone,
  type NoticePeriod,
} from './billing-notice-policy';

type Delivery = 'READY' | 'SENDING' | 'ACCEPTED' | 'DISPATCHED' | 'UNCERTAIN' | 'SKIPPED';
type NoticePayload = {
  orgId: string;
  userId: string;
  source: string;
  sourceId: string;
  endsAt: string;
  milestone: NoticeMilestone;
  notificationId: string;
  delivery: Delivery;
};
type Tx = Prisma.TransactionClient;
const PUSH = 'billing.subscription-notice-push';
const EMAIL = 'billing.subscription-notice-email';
const RECEIPT = 'billing.subscription-notice';
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

/** Durable in-app receipts and independent, inspectable provider attempts. */
@Injectable()
export class BillingRemindersService implements OnModuleInit {
  private readonly logger = new Logger(BillingRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SubscriptionAccessService,
    private readonly modules: ModulesService,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    this.jobs.register(PUSH, (payload, job) => this.deliver(payload, job, 'push'));
    this.jobs.register(EMAIL, (payload, job) => this.deliver(payload, job, 'email'));
  }

  @Cron('0 20 * * * *')
  async reminders() {
    if (!env().JOBS_ENABLED || !(await this.modules.enabled('billing'))) return;
    await this.planNotices();
  }

  /** Public for isolated verification; provider delivery stays in the gated job worker. */
  async planNotices(now = new Date()) {
    let cursor: string | undefined;
    let created = 0;
    for (;;) {
      const organizations = await this.prisma.organization.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (!organizations.length) break;
      for (const organization of organizations) {
        try {
          created += await this.planForOrganization(organization.id, now);
        } catch (error) {
          // One malformed legacy plan cannot prevent other firms receiving notices.
          this.logger.warn(`subscription notice planning failed for ${organization.id}: ${(error as Error).message}`);
        }
      }
      cursor = organizations[organizations.length - 1].id;
    }
    return { created };
  }

  private async targets(orgId: string, tx: Tx, now: Date) {
    const [effective, subscription, grants] = await Promise.all([
      this.access.resolve(orgId, tx, now),
      tx.subscription.findUnique({ where: { organizationId: orgId }, include: { plan: true } }),
      tx.planGrant.findMany({ where: { organizationId: orgId, revokedAt: null }, include: { plan: true } }),
    ]);
    const periods: NoticePeriod[] = grants
      .filter((grant) => ['MANUAL', 'ACTIVATION_TRIAL', 'SIGNUP_TRIAL'].includes(grant.source))
      .map((grant) => ({
        source: grant.source === 'MANUAL' ? 'MANUAL_GRANT' : grant.source === 'SIGNUP_TRIAL' ? 'SIGNUP_TRIAL' : 'ACTIVATION_TRIAL',
        sourceId: grant.id,
        plan: grant.plan,
        startsAt: grant.startsAt,
        endsAt: grant.endsAt,
        createdAt: grant.createdAt,
      }));
    if (subscription && ['ACTIVE', 'TRIALING', 'EXPIRED'].includes(subscription.status)) {
      const dates = [subscription.currentPeriodEnd, ...(subscription.status === 'TRIALING' ? [subscription.trialEndsAt] : [])].filter(
        (date): date is Date => !!date,
      );
      periods.push({
        source: 'SUBSCRIPTION',
        sourceId: subscription.id,
        plan: subscription.plan,
        startsAt: subscription.currentPeriodStart,
        endsAt: dates.length ? new Date(Math.min(...dates.map((date) => date.valueOf()))) : null,
        createdAt: subscription.createdAt,
      });
    }
    const selected: EndingNoticePeriod[] = [];
    const current = periods.find((period) => period.source === effective.source && period.sourceId === effective.sourceId);
    if (current?.endsAt && current.endsAt > now) selected.push(current as EndingNoticePeriod);
    const ended = latestNoticePeriod(periods.filter((period): period is EndingNoticePeriod => !!period.endsAt && period.endsAt <= now));
    if (ended) {
      // Do not send an expiry for a plan that was already hidden under another grant.
      const prior = await this.access.resolve(orgId, tx, new Date(ended.endsAt.valueOf() - 1));
      if (prior.source === ended.source && prior.sourceId === ended.sourceId) selected.push(ended);
    }
    return { selected, effective };
  }

  async planForOrganization(orgId: string, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`;
      if (!(await tx.organization.findFirst({ where: { id: orgId, status: 'ACTIVE' }, select: { id: true } }))) return 0;
      const { selected, effective } = await this.targets(orgId, tx, now);
      const members = await tx.user.findMany({
        where: { organizationId: orgId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null },
        select: { id: true, locale: true, emailVerified: true, delegatedPermissions: true },
      });
      let created = 0;
      for (const period of selected) {
        const milestone = billingNoticeMilestone(period.endsAt, now);
        if (milestone === null) continue;
        for (const member of members) {
          const permissions = storedRolePermissions('BROKER_ADMIN', member.delegatedPermissions);
          if (permissions && !permissions.includes('billing:view')) continue;
          const key = billingNoticeKey(orgId, member.id, period, milestone);
          if (await tx.job.findUnique({ where: { key }, select: { id: true } })) continue;
          const copy = billingNoticeCopy(member.locale, milestone, period.plan.name, effective.plan.name, period.endsAt);
          const notification = await tx.notification.create({
            data: {
              userId: member.id,
              kind: 'SYSTEM',
              title: copy.title,
              body: copy.body,
              link: '/broker/billing',
              data: { orgId, billingNotice: true, source: period.source, sourceId: period.sourceId, endsAt: period.endsAt.toISOString(), milestone },
            },
          });
          const payload: NoticePayload = {
            orgId,
            userId: member.id,
            source: period.source,
            sourceId: period.sourceId,
            endsAt: period.endsAt.toISOString(),
            milestone,
            notificationId: notification.id,
            delivery: 'READY',
          };
          // Notification plus all outbox rows commit together or none commit.
          await tx.job.create({ data: { key, type: RECEIPT, status: 'DONE', payload, maxAttempts: 1 } });
          await tx.job.create({ data: { key: key + ':push', type: PUSH, payload, maxAttempts: 1 } });
          if (member.emailVerified) await tx.job.create({ data: { key: key + ':email', type: EMAIL, payload, maxAttempts: 5 } });
          created++;
        }
      }
      return created;
    });
  }

  private async claim(payload: NoticePayload, job: Job, channel: 'push' | 'email') {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Job" WHERE id=${job.id} FOR UPDATE`;
      const current = await tx.job.findFirst({ where: { id: job.id, status: 'RUNNING', attempts: job.attempts } });
      if (!current) return null;
      const stored = current.payload as unknown as NoticePayload;
      payload = stored;
      if (stored.delivery === 'SENDING' || stored.delivery === 'UNCERTAIN') {
        await tx.job.update({
          where: { id: job.id },
          data: {
            status: 'FAILED',
            lockedAt: null,
            lastError: 'Previous subscription notice delivery requires provider review; no automatic resend',
            payload: { ...stored, delivery: 'UNCERTAIN' },
          },
        });
        return null;
      }
      if (stored.delivery !== 'READY') return null;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${payload.orgId}`}))`;
      const [member, organization, notification, snapshot] = await Promise.all([
        tx.user.findFirst({ where: { id: payload.userId, organizationId: payload.orgId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null } }),
        tx.organization.findFirst({ where: { id: payload.orgId, status: 'ACTIVE' }, select: { id: true } }),
        tx.notification.findFirst({ where: { id: payload.notificationId, userId: payload.userId } }),
        this.targets(payload.orgId, tx, new Date()),
      ]);
      const period = snapshot.selected.find(
        (item) => item.source === payload.source && item.sourceId === payload.sourceId && item.endsAt.toISOString() === payload.endsAt,
      );
      const permissions = member ? storedRolePermissions('BROKER_ADMIN', member.delegatedPermissions) : null;
      if (
        !member ||
        !organization ||
        !notification ||
        !period ||
        billingNoticeMilestone(period.endsAt, new Date()) !== payload.milestone ||
        (channel === 'email' && !member.emailVerified) ||
        (permissions && !permissions.includes('billing:view'))
      ) {
        await tx.job.update({ where: { id: job.id }, data: { payload: { ...stored, delivery: 'SKIPPED' } } });
        return null;
      }
      const copy = billingNoticeCopy(member.locale, payload.milestone, period.plan.name, snapshot.effective.plan.name, period.endsAt);
      const note = await tx.notification.update({ where: { id: notification.id }, data: { title: copy.title, body: copy.body } });
      await tx.job.update({ where: { id: job.id }, data: { payload: { ...stored, delivery: 'SENDING' } } });
      return { member, note, copy, payload: stored };
    });
  }

  private async outcome(job: Job, payload: NoticePayload, delivery: Delivery, uncertain = false) {
    await this.prisma.job.updateMany({
      where: { id: job.id, status: 'RUNNING', attempts: job.attempts },
      data: {
        payload: { ...payload, delivery },
        ...(uncertain
          ? { status: 'FAILED', lockedAt: null, lastError: 'Subscription notice delivery outcome is uncertain; inspect provider before retrying' }
          : {}),
      },
    });
  }

  async deliver(payload: NoticePayload, job: Job, channel: 'push' | 'email') {
    if (channel === 'email' && !(await this.mail.isConfigured()))
      throw new JobDeferred('Subscription notice is waiting for email configuration', new Date(Date.now() + 3600_000));
    const claimed = await this.claim(payload, job, channel);
    if (!claimed) return;
    if (channel === 'push') {
      try {
        await this.notifications.dispatchSaved(claimed.note);
        await this.outcome(job, claimed.payload, 'DISPATCHED');
      } catch {
        await this.outcome(job, claimed.payload, 'UNCERTAIN', true);
      }
      return;
    }
    const appUrl = env().PUBLIC_WEB_URL.replace(/\/$/, '') + '/broker/billing';
    let result: 'ACCEPTED' | 'REJECTED' | 'UNCERTAIN';
    try {
      result = await this.mail.sendTemplateOutcome('billing.expiry', claimed.member.email, {
        noticeTitle: escapeHtml(claimed.copy.title),
        noticeBody: escapeHtml(claimed.copy.body),
        cta: escapeHtml(claimed.copy.cta),
        link: escapeHtml(appUrl),
      });
    } catch {
      result = 'UNCERTAIN';
    }
    await this.outcome(job, claimed.payload, result === 'REJECTED' ? 'READY' : result, result === 'UNCERTAIN');
    if (result === 'REJECTED') throw new Error('Email provider rejected the subscription notice; safe bounded retry scheduled');
  }
}
