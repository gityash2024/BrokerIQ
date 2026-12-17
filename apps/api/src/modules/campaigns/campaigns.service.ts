import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma, type Campaign } from '@prisma/client';
import {
  hasDelegatedAccess,
  storedRolePermissions,
  featureDefault,
  planIncludesModule,
  type CampaignApprovalInput,
  type CampaignInput,
  type CampaignSegment,
} from '@brokeriq/shared';
import { AccessService } from '../../core/access/access.service';
import { ModulesService } from '../../core/features/modules.service';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JobsService } from '../../core/jobs/jobs.service';
import { MailService } from '../../core/mail/mail.service';
import { SettingsService } from '../../core/settings/settings.service';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { InventoryClientLinksService } from '../inventory/inventory-client-links.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { istDay, paginate, paged, signId, verifySignedId } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';

/** Recipients handled per job run; the job re-queues itself, so a big campaign never blocks the queue. */
const BATCH = 20;
const BATCH_GAP_MS = 6_000;
/** Campaign emails go through the platform SMTP (free tiers ~300/day), so each firm gets a daily share. */
const EMAIL_DAILY_CAP = 200;
const MAX_RECIPIENTS = 5_000;
const UNSUBSCRIBE = 'unsub';
const clearedAgentGrant = { agentGrantById: null, agentEmailSender: null, agentWaSender: null };

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const fill = (text: string, name: string) => text.replace(/\{name\}/gi, firstName(name));
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

@Injectable()
export class CampaignsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
    private readonly wa: WhatsAppService,
    private readonly access: AccessService,
    private readonly modules: ModulesService,
    private readonly subscriptions: SubscriptionAccessService,
    private readonly clientLinks: InventoryClientLinksService,
  ) {}

  onModuleInit() {
    this.jobs.register('campaign.batch', (p) => this.runBatch(p.campaignId));
  }

  // ------------------------------------------------------------------ audience
  audienceWhere(orgId: string, s: CampaignSegment): Prisma.LeadWhereInput {
    const req: Prisma.LeadRequirementWhereInput = {};
    if (s.bedrooms?.length) req.bedrooms = { hasSome: s.bedrooms };
    if (s.localityIds?.length) req.localityIds = { hasSome: s.localityIds };
    // Budget overlap: the lead's range touches the chosen range.
    if (s.minBudget != null) req.OR = [{ maxBudget: null }, { maxBudget: { gte: s.minBudget } }];
    if (s.maxBudget != null) req.AND = [{ OR: [{ minBudget: null }, { minBudget: { lte: s.maxBudget } }] }];
    return {
      organizationId: orgId,
      deletedAt: null,
      optedOutAt: null,
      ...(s.stages?.length ? { stage: { in: s.stages } } : {}),
      ...(s.sources?.length ? { source: { in: s.sources } } : {}),
      ...(s.temperatures?.length ? { temperature: { in: s.temperatures } } : {}),
      ...(s.tags?.length ? { tags: { hasSome: s.tags } } : {}),
      ...(Object.keys(req).length ? { requirement: req } : {}),
      ...(s.activeWithinDays ? { lastActivityAt: { gte: new Date(Date.now() - s.activeWithinDays * 86_400_000) } } : {}),
    };
  }

  async preview(orgId: string, segment: CampaignSegment, user?: RequestUser, campaignId?: string) {
    let scopeOwner = user?.role === 'BROKER_AGENT' ? user.id : null;
    if (campaignId) {
      const campaign = await this.prisma.campaign.findFirst({
        where: { id: campaignId, organizationId: orgId, ...(user?.role === 'BROKER_AGENT' ? { createdById: user.id } : {}) },
      });
      if (!campaign) throw new NotFoundException('Campaign नहीं मिला');
      scopeOwner = campaign.audienceOwnerId ?? scopeOwner;
    }
    const where = { ...this.audienceWhere(orgId, segment), ...(scopeOwner ? { assignedToId: scopeOwner } : {}) };
    const [total, withEmail, optedOut, withPhone] = await Promise.all([
      this.prisma.lead.count({ where }),
      this.prisma.lead.count({ where: { ...where, email: { not: null, notIn: [''] } } }),
      this.prisma.lead.count({ where: { ...where, optedOutAt: { not: null } } }),
      this.prisma.lead.count({ where: { ...where, phone: { notIn: [''] } } }),
    ]);
    const sample = await this.prisma.lead.findMany({ where, take: 5, orderBy: { score: 'desc' }, select: { id: true, name: true, stage: true } });
    return { total, withPhone, withEmail, optedOut, sample, whatsappConnected: !!(await this.settings.resolve('whatsapp', orgId)) };
  }

  // ------------------------------------------------------------------ CRUD
  list(orgId: string, user?: RequestUser) {
    return this.prisma.campaign.findMany({
      where: { organizationId: orgId, ...(user?.role === 'BROKER_AGENT' ? { createdById: user.id } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async get(orgId: string | null, id: string, page = 1, user?: RequestUser) {
    const c = await this.prisma.campaign.findFirst({
      where: { id, ...(orgId ? { organizationId: orgId } : {}), ...(user?.role === 'BROKER_AGENT' ? { createdById: user.id } : {}) },
    });
    if (!c) throw new NotFoundException('Campaign नहीं मिला');
    const { skip, take } = paginate(page, 50);
    const recipientWhere = {
      campaignId: id,
      ...(user?.role === 'BROKER_AGENT' ? { lead: { assignedToId: user.id, organizationId: orgId!, deletedAt: null } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.campaignRecipient.findMany({ where: recipientWhere, orderBy: [{ status: 'asc' }, { name: 'asc' }], skip, take }),
      this.prisma.campaignRecipient.count({ where: recipientWhere }),
    ]);
    return { ...c, recipients: paged(items, total, page, take) };
  }

  async create(orgId: string, userId: string, input: CampaignInput, _user?: RequestUser) {
    const creator = await this.prisma.user.findFirst({
      where: { id: userId, organizationId: orgId, status: 'ACTIVE', deletedAt: null },
      select: { role: true },
    });
    if (!creator) throw new ForbiddenException('Current campaign author is required');
    if (input.clientLinkId) await this.selection(input.clientLinkId, userId, orgId);
    return this.prisma.campaign.create({
      data: {
        organizationId: orgId,
        createdById: userId,
        audienceOwnerId: creator.role === 'BROKER_AGENT' ? userId : null,
        name: input.name,
        channel: input.channel,
        segment: input.segment as Prisma.InputJsonValue,
        templateName: input.templateName || null,
        templateLanguage: input.templateLanguage || null,
        params: input.params,
        emailSubject: input.emailSubject || null,
        emailBody: input.emailBody || null,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        clientLinkId: input.clientLinkId || null,
        recipientLimit: input.recipientLimit ?? 5000,
        paidBudgetPaise: input.paidBudgetPaise ?? null,
        paidUnitPaise: input.paidUnitPaise ?? null,
      },
    });
  }

  private selection(id: string, userId: string, orgId: string) {
    if (!userId) throw new ForbiddenException('Current property-link access is required');
    return this.clientLinks.campaignSelection(id, { id: userId, role: 'BROKER_ADMIN', orgId, email: '' });
  }
  previewPropertyLink(id: string, user: RequestUser) {
    return this.selection(id, user.id, user.orgId!);
  }
  private async locked<T>(id: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`campaign:${id}`}))`;
        return work(tx);
      },
      { timeout: 30000 },
    );
  }
  private async draft(orgId: string, id: string, tx: Prisma.TransactionClient = this.prisma) {
    const c = await tx.campaign.findFirst({ where: { id, organizationId: orgId } });
    if (!c) throw new NotFoundException('Campaign नहीं मिला');
    if (c.status !== 'DRAFT') throw new BadRequestException('भेजा जा चुका campaign बदला नहीं जा सकता — नया बनाएँ');
    return c;
  }
  update(orgId: string, id: string, input: CampaignInput, actorId?: string) {
    return this.locked(id, async (tx) => {
      const previous = await this.draft(orgId, id, tx);
      if (actorId) {
        const caller = await tx.user.findUnique({ where: { id: actorId }, select: { role: true } });
        if (caller?.role === 'BROKER_AGENT' && previous.createdById !== actorId) throw new NotFoundException('Campaign नहीं मिला');
      }
      if (input.expectedUpdatedAt && previous.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString())
        throw new ConflictException('Campaign draft changed; reopen it before saving');
      if (input.clientLinkId) await this.selection(input.clientLinkId, actorId!, orgId);
      return tx.campaign.update({
        where: { id },
        data: {
          ...clearedAgentGrant,
          name: input.name,
          channel: input.channel,
          segment: input.segment as Prisma.InputJsonValue,
          templateName: input.templateName || null,
          templateLanguage: input.templateLanguage || null,
          params: input.params,
          emailSubject: input.emailSubject || null,
          emailBody: input.emailBody || null,
          scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
          clientLinkId: input.clientLinkId || null,
          recipientLimit: input.recipientLimit ?? 5000,
          paidBudgetPaise: input.paidBudgetPaise ?? null,
          paidUnitPaise: input.paidUnitPaise ?? null,
        },
      });
    });
  }
  remove(orgId: string, id: string, user?: RequestUser) {
    return this.locked(id, async (tx) => {
      const draft = await this.draft(orgId, id, tx);
      if (user?.role === 'BROKER_AGENT' && draft.createdById !== user.id) throw new NotFoundException('Campaign नहीं मिला');
      await tx.campaign.delete({ where: { id } });
      return { ok: true };
    });
  }

  /** Queued work must still belong to an active, authorized creator at dispatch time. */
  private async authorizeSender(c: Campaign, actorId = c.approvedById ?? c.createdById, dispatch = true, draftAuthor = false) {
    const u = actorId
      ? await this.prisma.user.findFirst({
          where: { id: actorId, organizationId: c.organizationId, status: 'ACTIVE', deletedAt: null },
          include: { organization: true },
        })
      : null;
    if (
      !u ||
      u.organization?.status !== 'ACTIVE' ||
      !(draftAuthor ? ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] : ['BROKER_ADMIN', 'SUB_BROKER_ADMIN']).includes(u.role) ||
      !hasDelegatedAccess(
        { role: u.role, delegatedPermissions: u.delegatedPermissions, rolePermissions: storedRolePermissions(u.role, u.delegatedPermissions) },
        'campaigns',
        'view',
        'create',
      )
    )
      throw new ForbiddenException('Campaign sender no longer has firm campaign access');
    if (draftAuthor) await this.modules.assertPath('/broker/campaigns', u.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : u.role);
    if (!dispatch) return u;
    const user: RequestUser = { id: u.id, email: u.email ?? '', orgId: u.organizationId, role: u.role };
    await this.access.assertAllowed(user, 'campaigns');
    await this.modules.assertPath('campaign.batch', 'BROKER_ADMIN', 'job');
    const flag = await this.prisma.featureFlag.findUnique({ where: { key: 'campaigns' } });
    if (!(flag?.enabled ?? featureDefault('campaigns'))) throw new ForbiddenException('Campaigns are disabled');
    if (
      (await this.modules.enabled('billing')) &&
      !(await this.settings.getAppConfig()).monetization.freeMode &&
      !planIncludesModule((await this.subscriptions.resolve(c.organizationId)).plan.code, 'campaigns')
    )
      throw new ForbiddenException('Campaign plan access is no longer available');
    return u;
  }

  private checkRevision(c: Campaign, updatedAt: string | undefined, required = false) {
    if (updatedAt ? new Date(updatedAt).toISOString() !== c.updatedAt.toISOString() : required)
      throw new ConflictException('Campaign changed; review the latest draft before approval');
  }

  private async senderIdentities(c: Campaign) {
    const [agentEmailSender, agentWaSender] = await Promise.all([
      c.channel === 'WHATSAPP' ? null : this.mail.senderIdentity(),
      c.channel === 'EMAIL' ? null : this.wa.organizationSenderIdentity(c.organizationId),
    ]);
    return { agentEmailSender, agentWaSender };
  }

  private async authorizeGrantAdmin(c: Campaign, actorId: string, dispatch = true) {
    if ((await this.authorizeSender(c, actorId, dispatch)).role !== 'BROKER_ADMIN')
      throw new ForbiddenException('The firm Broker Admin must approve agent campaign sending');
  }

  private async authorizeAgentGrant(c: Campaign, agentId: string | null) {
    if (!c.agentGrantById || !agentId || agentId !== c.audienceOwnerId || agentId !== c.createdById)
      throw new ForbiddenException('Broker Admin permission is required for this agent campaign');
    await this.authorizeGrantAdmin(c, c.agentGrantById);
    if ((await this.authorizeSender(c, agentId, false, true)).role !== 'BROKER_AGENT')
      throw new ForbiddenException('Campaign author must remain an active Agent');
    const sender = await this.senderIdentities(c);
    if (sender.agentEmailSender !== c.agentEmailSender || sender.agentWaSender !== c.agentWaSender)
      throw new ConflictException('Campaign sender changed; Broker Admin must review it again');
  }

  private async authorizeDispatch(c: Campaign) {
    if (c.agentDispatched) {
      await this.authorizeAgentGrant(c, c.createdById);
      return;
    }
    await this.authorizeSender(c);
    await this.authorizeSender(c, c.createdById, false, true);
  }

  async grantAgentSend(orgId: string, id: string, user: RequestUser, approval: CampaignApprovalInput) {
    await this.locked(id, async (tx) => {
      const c = await this.draft(orgId, id, tx);
      await this.authorizeGrantAdmin(c, user.id);
      this.checkRevision(c, approval.expectedUpdatedAt, true);
      if (!c.audienceOwnerId || c.audienceOwnerId !== c.createdById || (await this.authorizeSender(c, c.createdById, false, true)).role !== 'BROKER_AGENT')
        throw new BadRequestException('Only a draft from an active Agent can receive this permission');
      const { language } = await this.reviewDraft(tx, c, approval);
      const sender = await this.senderIdentities(c);
      await tx.campaign.update({ where: { id }, data: { agentGrantById: user.id, templateLanguage: language, ...sender } });
      await this.auditAgentGrant(tx, c, user.id, 'campaign.agent_grant');
    });
    return this.get(orgId, id);
  }

  async revokeAgentSend(orgId: string, id: string, user: RequestUser) {
    return this.locked(id, async (tx) => {
      const c = await tx.campaign.findFirst({ where: { id, organizationId: orgId } });
      if (!c) throw new NotFoundException('Campaign नहीं मिला');
      await this.authorizeGrantAdmin(c, user.id, false);
      if (!c.agentGrantById || ['DONE', 'CANCELLED'].includes(c.status)) return c;
      const stop = c.agentDispatched && ['RUNNING', 'SCHEDULED', 'PAUSED'].includes(c.status);
      if (stop) await tx.job.deleteMany({ where: { type: 'campaign.batch', status: 'PENDING', payload: { path: ['campaignId'], equals: id } } });
      await this.auditAgentGrant(tx, c, user.id, 'campaign.agent_revoke');
      return tx.campaign.update({
        where: { id },
        data: {
          ...clearedAgentGrant,
          ...(stop
            ? { status: 'PAUSED', pausedAt: new Date(), pauseReason: 'Agent permission revoked. Cancel remaining sends and review a fresh draft.' }
            : {}),
        },
      });
    });
  }

  private auditAgentGrant(tx: Prisma.TransactionClient, c: Campaign, actorId: string, action: string) {
    return tx.auditLog.create({
      data: {
        actorId,
        actorRole: 'BROKER_ADMIN',
        organizationId: c.organizationId,
        action,
        entity: 'Campaign',
        entityId: c.id,
        meta: {
          agentId: c.audienceOwnerId,
          draftRevision: c.updatedAt.toISOString(),
          channel: c.channel,
          paidBudgetPaise: c.paidBudgetPaise,
          paidUnitPaise: c.paidUnitPaise,
        },
      },
    });
  }

  private async reviewDraft(tx: Prisma.TransactionClient, c: Campaign, approval: Partial<CampaignApprovalInput>) {
    const orgId = c.organizationId;
    if (c.clientLinkId) {
      const link = await this.selection(c.clientLinkId, c.createdById!, c.organizationId);
      if (c.scheduledAt && new Date(link.expiresAt) <= c.scheduledAt) throw new BadRequestException('Client link expires before the campaign schedule');
      if (c.channel !== 'EMAIL' && !c.params.some((p) => p.includes('{properties}')))
        throw new BadRequestException('Add {properties} to an approved template parameter to include the selected properties');
    }
    let language = c.templateLanguage;
    if (c.channel !== 'EMAIL') {
      if (!(await this.settings.resolve('whatsapp', orgId)))
        throw new IntegrationNotConfiguredException('whatsapp', 'Campaign आपके अपने WhatsApp Business number से जाते हैं — Connectors में अपना number जोड़ें।');
      const tpl = await tx.whatsAppTemplate.findFirst({
        where: { organizationId: orgId, name: c.templateName ?? '', ...(language ? { language } : {}), status: 'APPROVED' },
      });
      if (!tpl) throw new BadRequestException('Approved WhatsApp template चुनें — Inbox → Templates में Sync करें');
      language = tpl.language;
      const slots = new Set(tpl.body?.match(/\{\{\d+\}\}/g) ?? []).size;
      if (c.params.length !== slots || c.params.some((p) => !p.trim())) throw new BadRequestException(`Template के ${slots} parameters भरें`);
    }
    if (c.channel !== 'WHATSAPP') await this.mail.configuration();
    if (c.channel !== 'WHATSAPP') await this.mail.configuration();
    const leads = await tx.lead.findMany({
      where: { ...this.audienceWhere(orgId, c.segment as CampaignSegment), ...(c.audienceOwnerId ? { assignedToId: c.audienceOwnerId } : {}) },
      select: { id: true, name: true, phone: true, email: true },
      orderBy: [{ score: 'desc' }, { id: 'asc' }],
      take: Math.min(MAX_RECIPIENTS, c.recipientLimit),
    });
    if (!leads.length) throw new BadRequestException('इस segment में कोई lead नहीं है (STOP वाले leads हटते हैं)');
    if (
      c.channel !== 'EMAIL' &&
      (!approval.paidBudgetConfirmed || !c.paidBudgetPaise || !c.paidUnitPaise || leads.length * c.paidUnitPaise > c.paidBudgetPaise)
    )
      throw new BadRequestException(
        'Approve a WhatsApp budget and per-attempt allowance sufficient for the reviewed recipient count; provider prices remain separate',
      );
    return { language, leads };
  }

  // ------------------------------------------------------------------ sending
  async start(user: RequestUser, orgId: string, id: string, approval: Partial<CampaignApprovalInput> = {}) {
    await this.locked(id, async (tx) => {
      const c = await tx.campaign.findFirst({ where: { id, organizationId: orgId } });
      if (!c) throw new NotFoundException('Campaign नहीं मिला');
      const asAgent = user.role === 'BROKER_AGENT';
      if (asAgent) await this.authorizeAgentGrant(c, user.id);
      else await this.authorizeSender(c, user.id);
      if (c.status === 'RUNNING' || c.status === 'SCHEDULED') return false;
      if (c.status !== 'DRAFT') throw new BadRequestException('Only a draft can be started');
      this.checkRevision(c, approval.expectedUpdatedAt, asAgent);
      await this.authorizeSender(c, c.createdById, false, true);
      const { language, leads } = await this.reviewDraft(tx, c, approval);
      const scheduled = !!c.scheduledAt && c.scheduledAt > new Date();
      await tx.campaignRecipient.createMany({ data: leads.map((l) => ({ campaignId: id, leadId: l.id, name: l.name, phone: l.phone, email: l.email })) });
      await tx.campaign.update({
        where: { id },
        data: {
          status: scheduled ? 'SCHEDULED' : 'RUNNING',
          approvedById: asAgent ? c.agentGrantById : user.id,
          agentDispatched: asAgent,
          ...(asAgent ? {} : clearedAgentGrant),
          approvedAt: new Date(),
          startedAt: scheduled ? null : new Date(),
          templateLanguage: language,
          total: leads.length,
        },
      });
      await tx.job.create({
        data: { type: 'campaign.batch', payload: { campaignId: id }, key: `campaign:${id}`, runAt: scheduled ? c.scheduledAt! : new Date(), maxAttempts: 3 },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: orgId,
          action: 'campaign.start',
          entity: 'Campaign',
          entityId: id,
          meta: {
            total: leads.length,
            ...(asAgent ? { agentGrantById: c.agentGrantById } : {}),
            channel: c.channel,
            scheduled,
            paidBudgetConfirmed: c.channel !== 'EMAIL',
            paidBudgetPaise: c.paidBudgetPaise,
            paidUnitPaise: c.paidUnitPaise,
          },
        },
      });
      return true;
    });
    return this.get(orgId, id, 1, user);
  }

  async cancel(orgId: string | null, id: string, user: RequestUser) {
    return this.locked(id, async (tx) => {
      const c = await tx.campaign.findFirst({ where: { id, ...(orgId ? { organizationId: orgId } : {}) } });
      if (!c) throw new NotFoundException('Campaign नहीं मिला');
      if (orgId) await this.authorizeSender(c, user.id, false);
      if (['DONE', 'CANCELLED'].includes(c.status)) return c;
      await tx.campaignRecipient.updateMany({ where: { campaignId: id, status: 'PENDING' }, data: { status: 'SKIPPED', error: 'Cancelled' } });
      await tx.job.deleteMany({ where: { type: 'campaign.batch', status: 'PENDING', payload: { path: ['campaignId'], equals: id } } });
      await tx.campaign.update({ where: { id }, data: { status: 'CANCELLED', finishedAt: new Date() } });
      await this.recount(tx, id);
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: c.organizationId,
          action: 'campaign.cancel',
          entity: 'Campaign',
          entityId: id,
        },
      });
      return tx.campaign.findUniqueOrThrow({ where: { id } });
    });
  }

  async pause(orgId: string, id: string, user: RequestUser) {
    return this.locked(id, async (tx) => {
      const c = await tx.campaign.findFirst({ where: { id, organizationId: orgId } });
      if (!c) throw new NotFoundException('Campaign नहीं मिला');
      await this.authorizeSender(c, user.id, false);
      if (c.status === 'PAUSED') return c;
      if (!['RUNNING', 'SCHEDULED'].includes(c.status)) throw new BadRequestException('Only active campaigns can be paused');
      await tx.job.deleteMany({ where: { type: 'campaign.batch', status: 'PENDING', payload: { path: ['campaignId'], equals: id } } });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: orgId,
          action: 'campaign.pause',
          entity: 'Campaign',
          entityId: id,
        },
      });
      return tx.campaign.update({ where: { id }, data: { status: 'PAUSED', pausedAt: new Date(), pauseReason: 'Paused by firm admin' } });
    });
  }
  async resume(orgId: string, id: string, user: RequestUser) {
    return this.locked(id, async (tx) => {
      const c = await tx.campaign.findFirst({ where: { id, organizationId: orgId } });
      if (!c) throw new NotFoundException('Campaign नहीं मिला');
      await this.authorizeSender(c, user.id);
      if (['RUNNING', 'SCHEDULED'].includes(c.status)) return c;
      if (c.status !== 'PAUSED') throw new BadRequestException('Only paused campaigns can resume');
      await this.authorizeDispatch(c);
      if (c.clientLinkId) {
        const link = await this.selection(c.clientLinkId, c.createdById!, c.organizationId);
        if (c.scheduledAt && new Date(link.expiresAt) <= c.scheduledAt) throw new BadRequestException('Client link expires before the campaign schedule');
      }
      const scheduled = !!c.scheduledAt && c.scheduledAt > new Date();
      await tx.job.create({ data: { type: 'campaign.batch', payload: { campaignId: id }, runAt: scheduled ? c.scheduledAt! : new Date(), maxAttempts: 3 } });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: orgId,
          action: 'campaign.resume',
          entity: 'Campaign',
          entityId: id,
        },
      });
      return tx.campaign.update({
        where: { id },
        data: { status: scheduled ? 'SCHEDULED' : 'RUNNING', pausedAt: null, pauseReason: null, startedAt: c.startedAt ?? (scheduled ? null : new Date()) },
      });
    });
  }
  private async recount(tx: Prisma.TransactionClient, id: string) {
    const counts = await tx.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: id }, _count: { _all: true } });
    const count = (status: string) => counts.find((c) => c.status === status)?._count._all ?? 0;
    await tx.campaign.update({ where: { id }, data: { sent: count('SENT'), failed: count('FAILED') + count('REVIEW'), skipped: count('SKIPPED') } });
    return { pending: count('PENDING'), sending: count('SENDING') };
  }

  /** Durable per-recipient claims prevent duplicate outbound sends across workers/retries. */
  async runBatch(campaignId: string) {
    await this.prisma.campaign.updateMany({
      where: { id: campaignId, status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      data: { status: 'RUNNING', startedAt: new Date() },
    });
    const c = await this.prisma.campaign.findUnique({ where: { id: campaignId }, include: { organization: { select: { name: true, status: true } } } });
    if (!c || c.status !== 'RUNNING') return;
    try {
      await this.authorizeDispatch(c);
    } catch {
      await this.prisma.campaign.updateMany({
        where: { id: campaignId, status: 'RUNNING' },
        data: { status: 'PAUSED', pausedAt: new Date(), pauseReason: 'Sender, firm, module or plan access changed; review before resuming' },
      });
      return;
    }
    // A prior worker may have reached the provider. Never automatically resend an ambiguous claim.
    await this.prisma.campaignRecipient.updateMany({
      where: { campaignId, status: 'SENDING', claimedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
      data: { status: 'REVIEW', error: 'Delivery may have reached provider; inspect provider receipt before any manual follow-up' },
    });
    const batch = await this.prisma.campaignRecipient.findMany({ where: { campaignId, status: 'PENDING' }, take: BATCH, orderBy: { id: 'asc' } });
    for (const row of batch) {
      const claimed = await this.locked(campaignId, async (tx) => {
        const live = await tx.campaign.findUnique({ where: { id: campaignId } });
        if (live?.status !== 'RUNNING') return false;
        return (
          (await tx.campaignRecipient.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'SENDING', claimedAt: new Date() } })).count === 1
        );
      });
      if (!claimed) continue;
      const result = await this.deliver(c, row).catch((e: Error) => ({ status: 'FAILED' as const, error: e.message.slice(0, 300), channel: null }));
      await this.locked(campaignId, async (tx) => {
        const latest = await tx.campaign.findUnique({ where: { id: campaignId } });
        if (result.status === 'SKIPPED' && !result.channel && latest?.status === 'PAUSED') {
          await tx.campaignRecipient.updateMany({ where: { id: row.id, status: 'SENDING' }, data: { status: 'PENDING', claimedAt: null } });
          return;
        }
        const settled = await tx.campaignRecipient.updateMany({
          where: { id: row.id, status: 'SENDING' },
          data: {
            status: result.status,
            error: result.error?.slice(0, 300) ?? null,
            channel: result.channel,
            sentAt: result.status === 'SENT' ? new Date() : null,
          },
        });
        if (
          settled.count &&
          result.status === 'SENT' &&
          row.leadId &&
          (await tx.lead.findFirst({ where: { id: row.leadId, organizationId: c.organizationId } }))
        )
          await tx.activity.create({
            data: {
              organizationId: c.organizationId,
              leadId: row.leadId,
              type: 'SYSTEM',
              content: 'Campaign sent: ' + c.name,
              meta: { campaignId: c.id, recipientId: row.id, channel: result.channel, clientLinkId: c.clientLinkId },
            },
          });
        await this.recount(tx, campaignId);
      });
    }
    await this.locked(campaignId, async (tx) => {
      const live = await tx.campaign.findUnique({ where: { id: campaignId } });
      if (live?.status !== 'RUNNING') return;
      const counts = await this.recount(tx, campaignId);
      if (!counts.pending && !counts.sending) await tx.campaign.update({ where: { id: campaignId }, data: { status: 'DONE', finishedAt: new Date() } });
      else if (counts.pending || counts.sending)
        await tx.job.create({
          data: {
            type: 'campaign.batch',
            payload: { campaignId },
            runAt: new Date(Date.now() + (counts.pending ? BATCH_GAP_MS : 10 * 60_000)),
            maxAttempts: 3,
          },
        });
    });
  }

  private async deliver(
    c: Campaign & { organization: { name: string } },
    r: { id: string; name: string; phone: string | null; email: string | null; leadId: string | null },
  ): Promise<{ status: 'SENT' | 'FAILED' | 'SKIPPED'; error?: string; channel: string | null }> {
    let propertyUrl = '';
    const permitted = async (contact?: 'phone' | 'email') => {
      const current = await this.prisma.campaign.findUnique({ where: { id: c.id } });
      if (current?.status !== 'RUNNING') return false;
      try {
        await this.authorizeDispatch(current);
      } catch {
        await this.prisma.campaign.updateMany({
          where: { id: c.id, status: 'RUNNING' },
          data: { status: 'PAUSED', pausedAt: new Date(), pauseReason: 'Sender or campaign access changed; review before resuming' },
        });
        return false;
      }
      if (c.clientLinkId) {
        try {
          propertyUrl = (await this.selection(c.clientLinkId, c.createdById!, c.organizationId)).url;
        } catch {
          await this.prisma.campaign.updateMany({
            where: { id: c.id, status: 'RUNNING' },
            data: {
              status: 'PAUSED',
              pausedAt: new Date(),
              pauseReason: 'Selected property link expired, was revoked or lost access; cancel and review a fresh draft',
            },
          });
          return false;
        }
      }
      return !!(
        r.leadId &&
        (await this.prisma.lead.findFirst({
          where: {
            id: r.leadId,
            organizationId: c.organizationId,
            deletedAt: null,
            optedOutAt: null,
            ...(contact ? { [contact]: r[contact] } : {}),
            ...(c.audienceOwnerId ? { assignedToId: c.audienceOwnerId } : {}),
          },
        }))
      );
    };
    if (!(await permitted())) return { status: 'SKIPPED', error: 'Campaign paused/cancelled, lead removed or STOP received', channel: null };
    const channels: string[] = [];
    const errors: string[] = [];
    if (c.channel !== 'EMAIL' && r.phone && c.templateName && (await permitted('phone'))) {
      const reserved = await this.locked(c.id, async (tx) => {
        const live = await tx.campaign.findUnique({ where: { id: c.id } });
        if (!live || live.status !== 'RUNNING') return false;
        // Old already-started rows retain their existing flow. New approvals require an explicit allowance.
        if (!live.approvedAt && live.paidBudgetPaise == null && live.paidUnitPaise == null) return true;
        if (!live.paidBudgetPaise || !live.paidUnitPaise || live.paidReservedPaise + live.paidUnitPaise > live.paidBudgetPaise) {
          await tx.campaign.update({
            where: { id: c.id },
            data: { status: 'PAUSED', pausedAt: new Date(), pauseReason: 'Approved WhatsApp attempt allowance is exhausted; review pending work' },
          });
          return false;
        }
        await tx.campaign.update({ where: { id: c.id }, data: { paidReservedPaise: { increment: live.paidUnitPaise } } });
        return true;
      });
      if (!reserved) return { status: 'SKIPPED', error: 'WhatsApp allowance paused; no new provider request was made', channel: null };
      try {
        if (
          !(await this.prisma.whatsAppTemplate.findFirst({
            where: { organizationId: c.organizationId, name: c.templateName, language: c.templateLanguage ?? 'en', status: 'APPROVED' },
          }))
        )
          throw new Error('Template approval changed; sync and review the template');
        if (await permitted('phone')) {
          await this.wa.send(
            c.organizationId,
            r.phone,
            {
              type: 'template',
              name: c.templateName,
              language: c.templateLanguage ?? 'en',
              params: c.params.map((p) => fill(p, r.name).replace(/\{properties\}/gi, propertyUrl)),
            },
            {
              leadId: r.leadId!,
              contactName: r.name,
              meta: { campaignId: c.id },
              ownNumberOnly: true,
              expectedSender: c.agentDispatched ? c.agentWaSender! : undefined,
            },
          );
          channels.push('WHATSAPP');
        }
      } catch (e) {
        errors.push(`WhatsApp: ${(e as Error).message}`);
      }
    }
    if (c.channel !== 'WHATSAPP' && r.email && c.emailSubject && c.emailBody && (await permitted('email'))) {
      const day = istDay();
      const reserved = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`campaign-email:${c.organizationId}:${day}`}))`;
        const where = { organizationId_metric_period: { organizationId: c.organizationId, metric: 'campaign-email-day', period: day } };
        const counter = await tx.usageCounter.findUnique({ where });
        if ((counter?.count ?? 0) >= EMAIL_DAILY_CAP) return false;
        await tx.usageCounter.upsert({
          where,
          create: { organizationId: c.organizationId, metric: 'campaign-email-day', period: day, count: 1 },
          update: { count: { increment: 1 } },
        });
        return true;
      });
      if (!reserved) {
        errors.push(`Email: आज की email limit (${EMAIL_DAILY_CAP}) पूरी — बाकी कल भेजें`);
      } else if (await permitted('email')) {
        try {
          const unsub = `${env().PUBLIC_API_URL}/api/public/unsubscribe/${signId(UNSUBSCRIBE, r.leadId!)}`;
          let text = fill(c.emailBody, r.name).replace(/\{properties\}/gi, propertyUrl);
          if (propertyUrl && !text.includes(propertyUrl)) text += '\n\nSelected properties: ' + propertyUrl;
          const body = escapeHtml(text).replace(/\n/g, '<br>');
          await this.mail.send(
            {
              to: r.email,
              subject: fill(c.emailSubject, r.name).replace(/\{properties\}/gi, propertyUrl),
              html: `<p>${body}</p><p style="color:#64748b;font-size:12px;margin-top:24px">— ${escapeHtml(c.organization.name)}<br><a href="${unsub}">ऐसे emails बंद करें (unsubscribe)</a></p>`,
            },
            c.agentDispatched ? c.agentEmailSender! : undefined,
          );
          // The daily attempt was reserved before transport; ambiguous failures never refund or retry automatically.
          channels.push('EMAIL');
        } catch (e) {
          errors.push(`Email: ${(e as Error).message}`);
        }
      }
    }
    if (channels.length) return { status: 'SENT', channel: channels.join('+'), error: errors.join(' · ') || undefined };
    if (errors.length) return { status: 'FAILED', error: errors.join(' · '), channel: null };
    return { status: 'SKIPPED', error: 'No approved contact remains eligible', channel: null };
  }

  /** Public unsubscribe link from campaign emails. */
  async unsubscribe(token: string) {
    const leadId = verifySignedId(UNSUBSCRIBE, token);
    if (!leadId) throw new NotFoundException('Link गलत या पुराना है');
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId }, include: { organization: { select: { name: true } } } });
    if (!lead) throw new NotFoundException('Link गलत या पुराना है');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.lead.updateMany({ where: { id: leadId, optedOutAt: null }, data: { optedOutAt: new Date() } });
      if (changed.count)
        await tx.activity.create({
          data: { organizationId: lead.organizationId, leadId, type: 'SYSTEM', content: '🔕 Lead ने campaign emails unsubscribe किए' },
        });
    });
    return lead.organization.name;
  }

  // ------------------------------------------------------------------ BrokerIQ team (kill switch)
  adminList(status?: string) {
    return this.prisma.campaign.findMany({
      where: status ? { status: status as Campaign['status'] } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { organization: { select: { id: true, name: true, slug: true } } },
    });
  }
}
