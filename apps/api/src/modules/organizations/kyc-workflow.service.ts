import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import {
  kycReminderNextAt,
  kycReminderScheduleSchema,
  phoneForWhatsApp,
  normalizeIndianPhone,
  storedRolePermissions,
  type KycReminderChannel,
  type KycReminderPreview,
  type KycReminderSchedule,
} from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { activeKycRequest } from '../../core/media/kyc-request';
import { KycService } from '../../core/media/kyc.service';
import { MailService } from '../../core/mail/mail.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { RealtimeGateway } from '../../core/realtime/realtime.gateway';
import { JobsService } from '../../core/jobs/jobs.service';
import { ModulesService } from '../../core/features/modules.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';

const SCHEDULE_KEY = 'kyc.reminders.schedule';
const DAY = 86_400_000;
type PreviewInput = { memberIds: string[]; channels: KycReminderChannel[]; mode: 'REMIND' | 'REQUEST_DOCUMENTS'; reason: string };
type PreviewMeta = PreviewInput & {
  organizationId: string;
  fingerprints: Record<string, string>;
  expiresAt: string;
  confirmedAt?: string;
  automatic?: boolean;
  scheduleKey?: string;
  ready: Record<string, KycReminderChannel[]>;
  unavailable?: Record<string, string[]>;
};
type Delivery = { orgId: string; actorId: string; memberId: string; channel: KycReminderChannel; notificationId: string; requestId: string };
const defaultSchedule: KycReminderSchedule = { enabled: false, frequency: 'WEEKLY', channels: ['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP'] };

@Injectable()
export class KycWorkflowService {
  private readonly logger = new Logger(KycWorkflowService.name);
  private scheduling = false;
  constructor(
    private readonly db: PrismaService,
    private readonly kyc: KycService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly jobs: JobsService,
    private readonly modules: ModulesService,
    private readonly wa: WhatsAppService,
  ) {
    this.jobs.register('kyc.reminder.delivery', (payload: Delivery) => this.deliver(payload));
    this.jobs.register('kyc.reminder.cycle', (payload, job) => this.runCycle(payload, job.id));
  }

  private reviewer(actor: RequestUser) {
    if (!['BROKER_ADMIN', 'SUPER_ADMIN'].includes(actor.role) || (actor.delegatedActor && !actor.delegatedPermissions?.includes('kyc:approve')))
      throw new ForbiddenException('KYC review permission required');
  }
  private async subject(actor: RequestUser, memberId: string) {
    this.reviewer(actor);
    const target = await this.db.user.findFirst({
      where: { id: memberId, status: 'ACTIVE', deletedAt: null },
      include: { kycDocuments: { where: { supersededAt: null }, orderBy: { id: 'asc' } } },
    });
    if (
      !target ||
      actor.id === target.id ||
      !target.organizationId ||
      (actor.role !== 'SUPER_ADMIN' &&
        (target.organizationId !== actor.orgId || !['BROKER_AGENT', ...(actor.delegatedActor ? [] : ['SUB_BROKER_ADMIN'])].includes(target.role)))
    )
      throw new NotFoundException('Team KYC member unavailable');
    return target;
  }
  private fingerprint(docs: { id: string; status: string }[]) {
    return docs
      .map((doc) => `${doc.id}:${doc.status}`)
      .sort()
      .join('|');
  }
  private status(docs: { status: string }[]) {
    if (docs.some((doc) => doc.status === 'REJECTED')) return 'REJECTED';
    if (docs.some((doc) => doc.status === 'PENDING')) return 'PENDING';
    return docs.length === 5 && docs.every((doc) => doc.status === 'VERIFIED') ? 'VERIFIED' : 'NOT_SUBMITTED';
  }
  async mine(actor: RequestUser) {
    const docs = await this.db.kycDocument.findMany({ where: { userId: actor.id, organizationId: actor.orgId, supersededAt: null }, select: { id: true } });
    return {
      request: await activeKycRequest(
        this.db,
        actor.id,
        actor.orgId,
        docs.map((doc) => doc.id),
      ),
    };
  }
  async history(actor: RequestUser, memberId: string, cursor?: string) {
    await this.kyc.personalView(actor, memberId);
    const member = await this.db.user.findFirst({ where: { id: memberId, deletedAt: null }, select: { organizationId: true } });
    if (!member || (actor.role !== 'SUPER_ADMIN' && member.organizationId !== actor.orgId)) throw new NotFoundException();
    const rows = await this.db.auditLog.findMany({
      where: {
        entity: 'User',
        entityId: memberId,
        organizationId: member.organizationId,
        action: {
          in: ['kyc.personal.submit', 'kyc.personal.review', 'kyc.personal.request', 'kyc.reminder.queued', 'kyc.reminder.delivery', 'kyc.reminder.schedule'],
        },
      },
      include: { actor: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return {
      nextCursor: rows.length > 50 ? rows[49].id : null,
      items: rows.slice(0, 50).map((row) => {
        const meta = row.meta as any;
        return {
          id: row.id,
          createdAt: row.createdAt,
          action: row.action,
          actorName: row.actor?.name || 'System',
          reason: meta?.reason || meta?.reviewNote,
          channel: meta?.channel || meta?.channels?.join(', '),
          status: row.action === 'kyc.reminder.schedule' ? (meta?.enabled ? 'ENABLED' : 'DISABLED') : meta?.status,
          message:
            row.action === 'kyc.reminder.schedule'
              ? `Frequency: ${meta?.frequency}; channels: ${(meta?.channels || []).join(', ')}; ${meta?.memberId ? 'this agent' : 'firm default'}`
              : meta?.message,
        };
      }),
    };
  }
  private memberScheduleKey(memberId: string) {
    return `${SCHEDULE_KEY}.member.${memberId}`;
  }
  private async effectiveSchedule(orgId: string, memberId: string) {
    const individual = await this.db.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key: this.memberScheduleKey(memberId) } } });
    const row = individual ?? (await this.db.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key: SCHEDULE_KEY } } }));
    const parsed = kycReminderScheduleSchema.safeParse(row?.value);
    return {
      ...(parsed.success ? parsed.data : defaultSchedule),
      nextRunAt: (row?.value as any)?.nextRunAt || null,
      source: individual ? 'MEMBER' : 'FIRM',
      key: row?.key || SCHEDULE_KEY,
    };
  }
  async memberStatus(actor: RequestUser, memberId: string) {
    const member = await this.subject(actor, memberId);
    const request = await activeKycRequest(
      this.db,
      memberId,
      member.organizationId,
      member.kycDocuments.map((doc) => doc.id),
    );
    const last = await this.db.auditLog.findFirst({
      where: { organizationId: member.organizationId, entity: 'User', entityId: memberId, action: 'kyc.reminder.queued' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const meta = last?.meta as any;
    const deliveries = meta?.previewId
      ? await this.db.auditLog.findMany({
          where: {
            organizationId: member.organizationId,
            entity: 'User',
            entityId: memberId,
            action: 'kyc.reminder.delivery',
            meta: { path: ['previewId'], equals: meta.previewId },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    return {
      status: this.status(member.kycDocuments),
      reminderNeeded: !!request || !['PENDING', 'VERIFIED'].includes(this.status(member.kycDocuments)),
      request,
      lastReminder: last
        ? {
            createdAt: last.createdAt,
            status: meta?.status,
            channels: meta?.channels || [],
            message: meta?.message,
            deliveries: deliveries.map((row) => ({
              channel: (row.meta as any)?.channel,
              status: (row.meta as any)?.status,
              message: (row.meta as any)?.message,
            })),
          }
        : null,
      schedule: {
        ...(await this.effectiveSchedule(member.organizationId!, memberId)),
        canEdit: !actor.delegatedActor && actor.orgId === member.organizationId,
      },
    };
  }
  async schedule(actor: RequestUser, memberId?: string) {
    this.reviewer(actor);
    if (!actor.orgId) throw new BadRequestException('Select a firm first');
    if (memberId) {
      const target = await this.subject(actor, memberId);
      return { ...(await this.effectiveSchedule(target.organizationId!, memberId)), canEdit: !actor.delegatedActor && target.organizationId === actor.orgId };
    }
    const row = await this.db.orgSetting.findUnique({ where: { organizationId_key: { organizationId: actor.orgId, key: SCHEDULE_KEY } } });
    const parsed = kycReminderScheduleSchema.safeParse(row?.value);
    return { ...(parsed.success ? parsed.data : defaultSchedule), nextRunAt: (row?.value as any)?.nextRunAt || null, canEdit: !actor.delegatedActor };
  }
  async saveSchedule(actor: RequestUser, value: KycReminderSchedule, memberId?: string) {
    this.reviewer(actor);
    if (actor.delegatedActor || !actor.orgId) throw new ForbiddenException('Only the firm Broker Admin can configure automatic reminders');
    if (memberId) await this.subject(actor, memberId);
    const key = memberId ? this.memberScheduleKey(memberId) : SCHEDULE_KEY;
    const nextRunAt = value.enabled ? kycReminderNextAt(value.frequency).toISOString() : null;
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kyc-schedule:${actor.orgId}`}))`;
      const data = { ...value, actorId: actor.id, nextRunAt, ...(memberId ? { memberId } : {}) };
      await tx.orgSetting.upsert({
        where: { organizationId_key: { organizationId: actor.orgId!, key } },
        create: { organizationId: actor.orgId!, key, value: data, updatedById: actor.id },
        update: { value: data, updatedById: actor.id },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          organizationId: actor.orgId,
          action: 'kyc.reminder.schedule',
          entity: memberId ? 'User' : 'Organization',
          entityId: memberId || actor.orgId,
          meta: data,
        },
      });
    });
    return this.schedule(actor, memberId);
  }

  async preview(actor: RequestUser, input: PreviewInput, automatic = false, scheduleKey?: string): Promise<KycReminderPreview> {
    this.reviewer(actor);
    const ids = [...new Set(input.memberIds)];
    const members = await Promise.all(ids.map((id) => this.subject(actor, id)));
    const orgId = members[0]?.organizationId;
    if (!orgId || members.some((member) => member.organizationId !== orgId)) throw new BadRequestException('Select members from one firm');
    const [emailReady, wa] = await Promise.all([this.mail.isConfigured(), this.wa.creds(orgId)]);
    const fingerprints: Record<string, string> = {},
      ready: Record<string, KycReminderChannel[]> = {};
    const recipients: KycReminderPreview['recipients'] = [];
    const unavailable: Record<string, string[]> = {};
    for (const member of members) {
      const docs = member.kycDocuments,
        status = this.status(docs);
      const request = await activeKycRequest(
        this.db,
        member.id,
        orgId,
        docs.map((doc) => doc.id),
      );
      const eligible = input.mode === 'REQUEST_DOCUMENTS' || !!request || !['PENDING', 'VERIFIED'].includes(status);
      const channels: KycReminderPreview['recipients'][number]['channels'] = [];
      for (const channel of input.channels) {
        let reason: string | undefined, settingsPath: string | undefined;
        if (
          channel === 'PUSH' &&
          !(await this.db.pushToken.count({
            where: { userId: member.id, OR: [{ token: { startsWith: 'ExponentPushToken' } }, { token: { startsWith: 'ExpoPushToken' } }] },
          }))
        )
          reason = 'No registered mobile device. In-app notification remains available.';
        if (channel === 'EMAIL' && (!member.email || !emailReady)) {
          reason = !member.email ? 'This member has no email address.' : 'Email integration is not configured.';
          settingsPath = '/admin/settings/integrations';
        }
        if (channel === 'WHATSAPP') {
          const phone = normalizeIndianPhone(member.phone || '');
          const conversation = phone
            ? await this.db.conversation.findFirst({
                where: { organizationId: orgId, channel: 'WHATSAPP', contactKey: phoneForWhatsApp(phone) },
                select: { lastInboundAt: true, blockedAt: true },
              })
            : null;
          if (!phone) reason = 'This member has no valid WhatsApp number.';
          else if (!wa || wa.scope !== 'organization') {
            reason = 'Connect the firm’s own WhatsApp number first.';
            settingsPath = '/broker/connectors';
          } else if (conversation?.blockedAt) reason = 'This WhatsApp conversation is blocked.';
          else if (
            !conversation?.lastInboundAt ||
            Date.now() - conversation.lastInboundAt.getTime() >= DAY ||
            conversation.lastInboundAt.getTime() > Date.now()
          )
            reason = 'The member needs to message the firm on WhatsApp first. The reply window is closed.';
        }
        if (
          !reason &&
          channel !== 'IN_APP' &&
          (await this.db.auditLog.findFirst({
            where: {
              action: 'kyc.reminder.delivery',
              entity: 'User',
              entityId: member.id,
              organizationId: orgId,
              createdAt: { gte: new Date(Date.now() - DAY) },
              meta: { path: ['channel'], equals: channel },
            },
            select: { id: true },
          }))
        )
          reason = 'A delivery was already attempted on this channel in the last 24 hours. Check history before sending again.';
        channels.push({ channel, ready: eligible && !reason, reason, settingsPath });
      }
      unavailable[member.id] = channels.filter((channel) => !channel.ready && channel.reason).map((channel) => `${channel.channel}: ${channel.reason}`);
      ready[member.id] = channels.filter((channel) => channel.ready).map((channel) => channel.channel);
      fingerprints[member.id] = this.fingerprint(docs);
      recipients.push({
        id: member.id,
        name: member.name,
        status,
        eligible,
        explanation: eligible ? undefined : status === 'PENDING' ? 'Documents are already submitted and awaiting review.' : 'KYC is already verified.',
        channels,
      });
    }
    const expiresAt = new Date(Date.now() + (automatic ? 7 * DAY : 15 * 60_000)).toISOString();
    const record = await this.db.auditLog.create({
      data: {
        actorId: actor.id,
        actorRole: actor.role,
        organizationId: orgId,
        action: 'kyc.reminder.preview',
        entity: 'Organization',
        entityId: orgId,
        meta: {
          ...input,
          memberIds: ids,
          organizationId: orgId,
          fingerprints,
          expiresAt,
          ready,
          unavailable,
          automatic,
          ...(scheduleKey ? { scheduleKey } : {}),
        } as Prisma.InputJsonValue,
      },
    });
    return {
      id: record.id,
      mode: input.mode,
      reason: input.reason,
      expiresAt,
      message:
        input.mode === 'REQUEST_DOCUMENTS'
          ? 'आपके KYC documents में सुधार या नए documents माँगे गए हैं। BrokerIQ → मेरा KYC खोलकर कारण देखें और documents दोबारा submit करें।'
          : 'कृपया BrokerIQ → मेरा KYC में अपनी pending KYC information या documents पूरे करें। अगर documents submit कर दिए हैं तो Admin review का इंतज़ार करें।',
      recipients,
    };
  }

  async confirm(actor: RequestUser, previewId: string) {
    this.reviewer(actor);
    const source = await this.db.auditLog.findUnique({ where: { id: previewId } });
    if (!source || source.action !== 'kyc.reminder.preview' || source.actorId !== actor.id) throw new NotFoundException('Reminder preview unavailable');
    const meta = source.meta as unknown as PreviewMeta;
    if (new Date(meta.expiresAt).getTime() < Date.now()) throw new ConflictException('Preview expired. Check recipients again.');
    const members = await Promise.all(meta.memberIds.map((id) => this.subject(actor, id)));
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "AuditLog" WHERE id=${previewId} FOR UPDATE`;
      const current = await tx.auditLog.findUniqueOrThrow({ where: { id: previewId } });
      if ((current.meta as any)?.confirmedAt) return { replayed: true, queued: 0, notifications: [] as any[] };
      const notes = [],
        now = new Date();
      let queued = 0;
      for (const member of members) {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${member.id} FOR UPDATE`;
        const live = await tx.user.findFirst({
          where: { id: member.id, organizationId: meta.organizationId, status: 'ACTIVE', deletedAt: null },
          select: { id: true },
        });
        const docs = await tx.kycDocument.findMany({
          where: { userId: member.id, organizationId: meta.organizationId, supersededAt: null },
          select: { id: true, status: true },
        });
        if (!live || this.fingerprint(docs) !== meta.fingerprints[member.id])
          throw new ConflictException('A selected member or KYC submission changed. Refresh the preview.');
        const channels = meta.ready[member.id] || [];
        if (!channels.includes('IN_APP')) continue;
        if (meta.mode === 'REQUEST_DOCUMENTS')
          await tx.auditLog.create({
            data: {
              actorId: actor.id,
              actorRole: actor.role,
              organizationId: meta.organizationId,
              action: 'kyc.personal.request',
              entity: 'User',
              entityId: member.id,
              meta: { reason: meta.reason, documentIds: docs.map((doc) => doc.id), previewId },
            },
          });
        const note = await tx.notification.create({
          data: {
            userId: member.id,
            kind: 'KYC_UPDATE',
            title: meta.mode === 'REQUEST_DOCUMENTS' ? 'KYC documents दोबारा submit करें' : 'अपना KYC पूरा करें',
            body: meta.mode === 'REQUEST_DOCUMENTS' ? meta.reason : 'BrokerIQ → मेरा KYC खोलकर बाकी information और documents पूरे करें।',
            link: '/broker/kyc?view=mine',
            data: { previewId, kind: 'KYC_UPDATE', recipientUserId: member.id },
          },
        });
        notes.push(note);
        for (const channel of channels.filter((channel) => channel !== 'IN_APP')) {
          const payload: Delivery = {
            orgId: meta.organizationId,
            actorId: actor.id,
            memberId: member.id,
            channel,
            notificationId: note.id,
            requestId: previewId,
          };
          await tx.job.create({
            data: {
              type: 'kyc.reminder.delivery',
              key: `kyc:${previewId}:${member.id}:${channel}`,
              payload: payload as unknown as Prisma.InputJsonValue,
              maxAttempts: 1,
            },
          });
          queued++;
        }
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorRole: actor.role,
            organizationId: meta.organizationId,
            action: 'kyc.reminder.queued',
            entity: 'User',
            entityId: member.id,
            meta: {
              channels,
              status: 'IN_APP_SAVED',
              reason: meta.reason,
              previewId,
              automatic: !!meta.automatic,
              message: meta.unavailable?.[member.id]?.length ? 'Not queued — ' + meta.unavailable[member.id].join(' • ') : undefined,
            },
          },
        });
      }
      await tx.auditLog.update({ where: { id: previewId }, data: { meta: { ...meta, confirmedAt: now.toISOString() } as Prisma.InputJsonValue } });
      return { replayed: false, queued, notifications: notes };
    });
    for (const note of result.notifications)
      this.realtime.toUser(note.userId, 'notification', {
        title: note.title,
        body: note.body,
        kind: note.kind,
        link: note.link,
        notificationId: note.id,
        recipientUserId: note.userId,
      });
    return {
      replayed: result.replayed,
      inAppSaved: result.notifications.length,
      queued: result.queued,
      message: result.replayed
        ? 'This preview was already confirmed. No duplicate reminders were created.'
        : 'In-app notifications saved. Other ready channels are queued; check history for acceptance or failure.',
    };
  }

  private async actorFromId(id: string): Promise<RequestUser> {
    const actor = await this.db.user.findFirst({ where: { id, status: 'ACTIVE', deletedAt: null } });
    if (!actor || !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'SUPER_ADMIN'].includes(actor.role)) throw new ForbiddenException('Reminder reviewer no longer active');
    const grants = storedRolePermissions(actor.role, actor.delegatedPermissions);
    if (grants && (!grants.includes('kyc:view') || !grants.includes('kyc:approve'))) throw new ForbiddenException('KYC review permission removed');
    return {
      id: actor.id,
      role: actor.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : actor.role,
      email: actor.email || '',
      orgId: actor.organizationId,
      delegatedActor: actor.role === 'SUB_BROKER_ADMIN',
      delegatedPermissions: actor.delegatedPermissions,
    };
  }
  private async deliver(payload: Delivery) {
    const actor = await this.actorFromId(payload.actorId);
    await this.modules.assertPath('/broker/team/agent-kyc/workflow', actor.role);
    const member = await this.subject(actor, payload.memberId);
    if (member.organizationId !== payload.orgId) throw new ForbiddenException('Firm membership changed');
    const note = await this.db.notification.findFirst({ where: { id: payload.notificationId, userId: member.id } });
    if (!note) throw new NotFoundException('Reminder notification unavailable');
    const requested = await activeKycRequest(
      this.db,
      member.id,
      payload.orgId,
      member.kycDocuments.map((doc) => doc.id),
    );
    const source = await this.db.auditLog.findUnique({ where: { id: payload.requestId }, select: { meta: true } });
    const automatic = !!(source?.meta as any)?.automatic;
    const schedule = automatic
      ? await this.db.orgSetting.findUnique({
          where: { organizationId_key: { organizationId: payload.orgId, key: (source?.meta as any)?.scheduleKey || SCHEDULE_KEY } },
        })
      : null;
    const effective = automatic ? await this.effectiveSchedule(payload.orgId, member.id) : null;
    const automationEnabled = !automatic || (!!(schedule?.value as any)?.enabled && effective?.key === ((source?.meta as any)?.scheduleKey || SCHEDULE_KEY));
    const needed = automationEnabled && (!!requested || !['PENDING', 'VERIFIED'].includes(this.status(member.kycDocuments)));
    const attempt = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kyc-delivery:${payload.requestId}:${member.id}:${payload.channel}`}))`;
      const previous = await tx.auditLog.findFirst({
        where: {
          action: 'kyc.reminder.delivery',
          entity: 'User',
          entityId: member.id,
          organizationId: payload.orgId,
          AND: [{ meta: { path: ['previewId'], equals: payload.requestId } }, { meta: { path: ['channel'], equals: payload.channel } }],
        },
        select: { id: true },
      });
      if (previous) return null;
      return tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          organizationId: payload.orgId,
          action: 'kyc.reminder.delivery',
          entity: 'User',
          entityId: member.id,
          meta: {
            channel: payload.channel,
            status: needed ? 'STARTED' : 'SKIPPED',
            previewId: payload.requestId,
            message: needed ? 'Delivery started; no automatic replay.' : 'KYC has since been submitted or verified.',
          },
        },
      });
    });
    if (!needed || !attempt) return;
    try {
      if (payload.channel === 'PUSH') await this.notifications.dispatchSaved(note, 'mobile');
      const text = `BrokerIQ: ${requested ? 'आपसे KYC documents दोबारा माँगे गए हैं।' : 'कृपया अपना KYC पूरा करें।'} ${env().PUBLIC_WEB_URL.replace(/\/$/, '')}/broker/kyc?view=mine`;
      if (payload.channel === 'EMAIL') {
        if (!member.email) throw new BadRequestException('Member email unavailable');
        await this.mail.send({ to: member.email, subject: 'BrokerIQ — KYC reminder', text, html: `<p>${text}</p>` });
      }
      if (payload.channel === 'WHATSAPP') {
        if (!member.phone) throw new BadRequestException('Member WhatsApp number unavailable');
        await this.wa.send(
          payload.orgId,
          member.phone,
          { type: 'text', text },
          { userId: actor.id, ownNumberOnly: true, meta: { kycReminderId: payload.requestId } },
        );
      }
      await this.db.auditLog.update({
        where: { id: attempt.id },
        data: {
          meta: {
            channel: payload.channel,
            status: 'ACCEPTED',
            previewId: payload.requestId,
            message: 'Accepted by the delivery service. Recipient delivery is not guaranteed.',
          },
        },
      });
    } catch {
      await this.db.auditLog.update({
        where: { id: attempt.id },
        data: {
          meta: {
            channel: payload.channel,
            status: 'UNCONFIRMED',
            previewId: payload.requestId,
            message: 'Delivery was not confirmed. Check channel setup and provider status before sending again; no automatic replay.',
          },
        },
      });
      throw new Error('KYC reminder delivery unconfirmed; inspect channel status before retrying');
    }
  }

  private async runCycle(payload: any, jobId: string) {
    const row = await this.db.orgSetting.findUnique({
      where: { organizationId_key: { organizationId: payload.orgId, key: payload.scheduleKey || SCHEDULE_KEY } },
    });
    const settings = row?.value as any;
    const parsed = kycReminderScheduleSchema.safeParse(settings);
    if (!parsed.success || !parsed.data.enabled || settings.actorId !== payload.actorId || JSON.stringify(parsed.data) !== payload.scheduleToken) return;
    const actor = await this.actorFromId(payload.actorId);
    if (actor.orgId !== payload.orgId || actor.delegatedActor) throw new ForbiddenException('Schedule owner changed');
    await this.modules.assertPath('/broker/team/agent-kyc/workflow', actor.role);
    for (let index = payload.cursor || 0; index < payload.memberIds.length; index++) {
      const memberId = payload.memberIds[index];
      try {
        const effective = await this.effectiveSchedule(payload.orgId, memberId);
        if (!effective.enabled || effective.key !== (payload.scheduleKey || SCHEDULE_KEY)) continue;
        if (!payload.previewId) {
          const preview = await this.preview(
            actor,
            { memberIds: [memberId], channels: parsed.data.channels, mode: 'REMIND', reason: '' },
            true,
            payload.scheduleKey || SCHEDULE_KEY,
          );
          payload = { ...payload, cursor: index, previewId: preview.id };
          await this.db.job.update({ where: { id: jobId }, data: { payload } });
        }
        await this.confirm(actor, payload.previewId);
      } catch (error) {
        // A moved/deleted member or changed submission must never be messaged from a stale cycle.
        if (!(error instanceof NotFoundException) && !(error instanceof ConflictException)) throw error;
      }
      payload = { ...payload, cursor: index + 1, previewId: null };
      await this.db.job.update({ where: { id: jobId }, data: { payload } });
    }
  }

  @Interval(60_000)
  async scheduledReminders() {
    if (!env().JOBS_ENABLED) return;
    await this.queueDueSchedules();
  }

  private async queueDueSchedules() {
    if (this.scheduling) return;
    this.scheduling = true;
    try {
      const rows = await this.db.orgSetting.findMany({
        where: { OR: [{ key: SCHEDULE_KEY }, { key: { startsWith: SCHEDULE_KEY + '.member.' } }], organization: { status: 'ACTIVE' } },
      });
      for (const row of rows) {
        const schedule = kycReminderScheduleSchema.safeParse(row.value),
          stored = row.value as any;
        if (!schedule.success || !schedule.data.enabled || !stored.nextRunAt || new Date(stored.nextRunAt).getTime() > Date.now()) continue;
        try {
          const actor = await this.actorFromId(stored.actorId);
          if (actor.orgId !== row.organizationId || actor.delegatedActor) continue;
          await this.modules.assertPath('/broker/team/agent-kyc/workflow', actor.role);
          const members = await this.db.user.findMany({
            where: {
              organizationId: row.organizationId,
              role: { in: ['BROKER_AGENT', 'SUB_BROKER_ADMIN'] },
              status: 'ACTIVE',
              deletedAt: null,
              id: stored.memberId ? { equals: stored.memberId, not: actor.id } : { not: actor.id },
            },
            select: { id: true },
            orderBy: { id: 'asc' },
          });
          await this.db.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "OrgSetting" WHERE id=${row.id} FOR UPDATE`;
            const current = await tx.orgSetting.findUniqueOrThrow({ where: { id: row.id } });
            if (JSON.stringify(current.value) !== JSON.stringify(row.value)) return;
            const nextRunAt = kycReminderNextAt(schedule.data.frequency).toISOString();
            // Advance the clock and durably queue the cycle together. No external send happens here.
            await tx.job.create({
              data: {
                type: 'kyc.reminder.cycle',
                key: `kyc-cycle:${row.organizationId}:${row.key}:${stored.nextRunAt}`,
                payload: {
                  orgId: row.organizationId,
                  scheduleKey: row.key,
                  actorId: actor.id,
                  memberIds: members.map((member) => member.id),
                  cursor: 0,
                  previewId: null,
                  scheduleToken: JSON.stringify(schedule.data),
                },
                maxAttempts: 3,
              },
            });
            await tx.orgSetting.update({ where: { id: row.id }, data: { value: { ...stored, nextRunAt } } });
          });
        } catch {
          this.logger.warn('KYC reminder cycle stopped. Review the schedule owner, module access and integration settings.');
        }
      }
    } finally {
      this.scheduling = false;
    }
  }
}
