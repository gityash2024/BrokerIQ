import {
  Body,
  Controller,
  Delete,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma, type Deal } from '@prisma/client';
import {
  dealInputSchema,
  followUpInputSchema,
  followUpQuerySchema,
  hasDelegatedAccess,
  LEAD_STAGE_LABELS,
  followUpIstDayEnd,
  type FollowUpQuery,
  visitInputSchema,
  visitUpdateSchema,
  visitShortlistSchema,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LeadsService } from './leads.service';
import { EventsService } from '../../core/events/events.service';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg } from '../../common/utils';
import { VisitsService } from './visits.service';
import { FeaturesService } from '../../core/features/features.service';
import { DealDocumentsService } from './deal-documents.service';

const followUpUpdate = z.object({
  expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
  status: z.enum(['PENDING', 'DONE', 'MISSED', 'CANCELLED']).optional(),
  dueAt: z.string().datetime({ offset: true }).optional(),
  note: z.string().max(1000).nullable().optional(),
  outcomeNote: z.string().max(1000).optional(),
});

const dealStatusSchema = z.enum(['OPEN', 'CLOSED', 'CANCELLED']);
const dealQuerySchema = z.object({ status: z.preprocess((value) => (value === '' ? undefined : value), dealStatusSchema.optional()) });
const dealUpdateSchema = dealInputSchema.partial().extend({
  status: dealStatusSchema.optional(),
  correctionReason: z.string().trim().min(2).max(1000).optional().nullable(),
  expectedUpdatedAt: z.string().datetime().optional(),
});

@ApiTags('crm')
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Controller()
export class TasksController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leads: LeadsService,
    private readonly events: EventsService,
    private readonly features: FeaturesService,
    private readonly visitService: VisitsService,
    private readonly documents: DealDocumentsService,
  ) {}

  private mineFilter(user: RequestUser) {
    return user.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {};
  }

  private async taskAssignee(user: RequestUser, organizationId: string, requested: string | null | undefined, fallback: string | null) {
    const assignedToId = requested ?? fallback ?? user.id;
    if (user.role === 'BROKER_AGENT' && assignedToId !== user.id) throw new ForbiddenException('सिर्फ admin दूसरे सदस्य को काम assign कर सकते हैं');
    await this.leads.assertMember(organizationId, assignedToId);
    return assignedToId;
  }

  // ------------------------------------------------------------------ follow-ups
  @Get('follow-ups')
  async followUps(@CurrentUser() user: RequestUser, @Query(new ZodPipe(followUpQuerySchema)) q: FollowUpQuery) {
    const where = this.followUpFilter(user, q);
    const include = {
      lead: { select: { id: true, name: true, phone: true, email: true, stage: true, source: true } },
      assignedTo: { select: { id: true, name: true } },
    };
    const orderBy: Prisma.FollowUpOrderByWithRelationInput[] = [
      q.sortBy === 'completedAt' ? { completedAt: { sort: q.sortOrder, nulls: 'last' } } : { [q.sortBy]: q.sortOrder },
      { id: q.sortOrder },
    ];
    // Preserve the response shape for older installed clients. Upgraded clients always paginate.
    if (q.paginated !== 'true') return this.prisma.followUp.findMany({ where, include, orderBy, take: 500 });
    const [items, total] = await this.prisma.$transaction(
      [this.prisma.followUp.findMany({ where, include, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.followUp.count({ where })],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { items, total, page: q.page, pageSize: q.pageSize, totalPages: Math.ceil(total / q.pageSize) };
  }

  @Get('follow-ups/summary')
  async followUpSummary(@CurrentUser() user: RequestUser, @Query(new ZodPipe(followUpQuerySchema)) q: FollowUpQuery) {
    const now = new Date();
    const [today, overdue] = await this.prisma.$transaction(
      [
        this.prisma.followUp.count({ where: this.followUpFilter(user, { ...q, status: 'PENDING', view: 'today' }, now) }),
        this.prisma.followUp.count({ where: this.followUpFilter(user, { ...q, status: 'PENDING', view: 'overdue' }, now) }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { today, overdue };
  }

  private followUpFilter(user: RequestUser, q: FollowUpQuery, now = new Date()): Prisma.FollowUpWhereInput {
    const orgId = requireOrg(user);
    const conditions: Prisma.FollowUpWhereInput[] = [this.mineFilter(user)];
    if (q.assignedToId) conditions.push({ assignedToId: q.assignedToId });
    if (q.status) conditions.push({ status: q.status });
    if (q.from || q.to) conditions.push({ dueAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } });
    if (q.view === 'overdue') conditions.push({ status: 'PENDING', dueAt: { lt: now } });
    if (q.view === 'today') conditions.push({ status: 'PENDING', dueAt: { lte: followUpIstDayEnd(now) } });
    if (q.view === 'upcoming') conditions.push({ status: 'PENDING', dueAt: { gt: followUpIstDayEnd(now) } });
    if (q.search)
      conditions.push({
        OR: [
          { note: { contains: q.search, mode: 'insensitive' } },
          { lead: { OR: ['name', 'phone', 'email'].map((field) => ({ [field]: { contains: q.search, mode: 'insensitive' } })) } },
        ],
      });
    return {
      organizationId: orgId,
      AND: conditions,
      lead: { organizationId: orgId, deletedAt: null, ...this.mineFilter(user) },
    };
  }

  @Post('follow-ups')
  async createFollowUp(@CurrentUser() user: RequestUser, @Body(new ZodPipe(followUpInputSchema)) body: z.infer<typeof followUpInputSchema>) {
    const organizationId = requireOrg(user);
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          actorId: user.id,
          leadId: body.leadId,
          type: body.type,
          dueAt: new Date(body.dueAt).toISOString(),
          note: body.note ?? null,
          assignedToId: body.assignedToId ?? null,
          ...(body.advanceStage ? { advanceStage: true } : {}),
        }),
      )
      .digest('hex');
    const result = await this.prisma.$transaction(async (tx) => {
      if (body.clientMutationId)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`followup-submission:${organizationId}:${body.clientMutationId}`}))`;
      // Serialize with assignment, completion and snooze; check current ownership after acquiring the lock.
      await tx.$queryRaw`SELECT id FROM "Lead" WHERE id=${body.leadId} FOR UPDATE`;
      const lead = await tx.lead.findFirst({ where: { id: body.leadId, organizationId, deletedAt: null, ...this.mineFilter(user) } });
      if (!lead) throw new NotFoundException('Lead not found');
      if (body.clientMutationId) {
        const previous = await tx.followUp.findUnique({
          where: { organizationId_clientMutationId: { organizationId, clientMutationId: body.clientMutationId } },
        });
        if (previous) {
          if (previous.requestHash !== requestHash) throw new ConflictException('Submission already used for a different follow-up');
          return { followUp: previous, from: lead.stage, changed: false };
        }
      }
      const assignedToId = body.assignedToId ?? lead.assignedToId ?? user.id;
      if (user.role === 'BROKER_AGENT' && assignedToId !== user.id) throw new ForbiddenException('Only Admin can assign another member');
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${assignedToId} FOR UPDATE`;
      const assignee = await tx.user.findFirst({
        where: { id: assignedToId, organizationId, status: 'ACTIVE', deletedAt: null, role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] } },
      });
      if (!assignee) throw new BadRequestException('Assignee must be an active firm member');
      if (assignee.role === 'BROKER_AGENT' && lead.assignedToId !== assignee.id)
        throw new BadRequestException('पहले lead इस Agent को assign करें, फिर उसका follow-up बनाएँ।');
      const fu = await tx.followUp.create({
        data: {
          organizationId,
          leadId: lead.id,
          type: body.type,
          dueAt: new Date(body.dueAt),
          note: body.note,
          assignedToId,
          createdById: user.id,
          clientMutationId: body.clientMutationId,
          requestHash,
        },
      });
      await tx.activity.create({
        data: {
          organizationId,
          leadId: lead.id,
          userId: user.id,
          type: 'FOLLOW_UP',
          content: `Follow-up scheduled: ${new Date(body.dueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}${body.note ? ` — ${body.note}` : ''}`,
          meta: { followUpId: fu.id },
        },
      });
      await this.refreshFollowUp(tx, lead.id);
      const actor = { ...user, role: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role };
      const changed = !!body.advanceStage && ['NEW', 'CONTACTED', 'INTERESTED'].includes(lead.stage) && hasDelegatedAccess(actor, 'leads', 'edit');
      if (changed) {
        await tx.lead.update({
          where: { id: lead.id },
          data: { stage: 'FOLLOW_UP', stageChangedAt: new Date(), lastActivityAt: new Date(), firstResponseAt: lead.firstResponseAt ?? new Date() },
        });
        await tx.activity.create({
          data: {
            organizationId,
            leadId: lead.id,
            userId: user.id,
            type: 'STAGE_CHANGE',
            content: LEAD_STAGE_LABELS[lead.stage] + ' → ' + LEAD_STAGE_LABELS.FOLLOW_UP,
            meta: { from: lead.stage, to: 'FOLLOW_UP' },
          },
        });
      }
      return { followUp: fu, from: lead.stage, changed };
    });
    if (result.changed)
      this.events.emit('lead.stage_changed', { leadId: body.leadId, orgId: organizationId, from: result.from, to: 'FOLLOW_UP', userId: user.id });
    return result.followUp;
  }

  @Patch('follow-ups/:id')
  async updateFollowUp(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(followUpUpdate)) body: z.infer<typeof followUpUpdate>) {
    return this.prisma.$transaction(async (tx) => {
      const fu = await this.lockFollowUp(tx, user, id);
      if (body.expectedUpdatedAt && new Date(body.expectedUpdatedAt).getTime() !== fu.updatedAt.getTime())
        throw new ConflictException('Follow-up changed. Refresh before saving.');
      const updated = await tx.followUp.update({
        where: { id },
        data: {
          status: body.status,
          dueAt: body.dueAt ? new Date(body.dueAt) : undefined,
          note: body.note,
          completedAt: body.status === 'DONE' ? (fu.completedAt ?? new Date()) : body.status === 'PENDING' ? null : undefined,
          reminderSentAt: body.dueAt || body.status === 'PENDING' ? null : undefined,
        },
      });
      if (body.status === 'DONE' && fu.status !== 'DONE') {
        await tx.activity.create({
          data: {
            organizationId: fu.organizationId,
            leadId: fu.leadId,
            userId: user.id,
            type: 'FOLLOW_UP',
            content: `Follow-up done${body.outcomeNote ? `: ${body.outcomeNote}` : ''}`,
          },
        });
        await tx.lead.update({ where: { id: fu.leadId }, data: { lastActivityAt: new Date() } });
      }
      await this.refreshFollowUp(tx, fu.leadId);
      return updated;
    });
  }

  private async lockFollowUp(tx: Prisma.TransactionClient, user: RequestUser, id: string) {
    const candidate = await tx.followUp.findFirst({ where: { id, organizationId: requireOrg(user) }, select: { leadId: true } });
    if (!candidate) throw new NotFoundException();
    // Lead assignment writes acquire the same PostgreSQL row lock before updating tasks.
    await tx.$queryRaw`SELECT id FROM "Lead" WHERE id=${candidate.leadId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "FollowUp" WHERE id=${id} FOR UPDATE`;
    const fu = await tx.followUp.findFirst({
      where: {
        id,
        organizationId: requireOrg(user),
        ...this.mineFilter(user),
        lead: { organizationId: requireOrg(user), deletedAt: null, ...this.mineFilter(user) },
      },
    });
    if (!fu) throw new NotFoundException();
    return fu;
  }

  private async refreshFollowUp(tx: Prisma.TransactionClient, leadId: string) {
    const next = await tx.followUp.findFirst({ where: { leadId, status: 'PENDING' }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }] });
    await tx.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: next?.dueAt ?? null } });
  }

  @Delete('follow-ups/:id')
  async deleteFollowUp(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.prisma.$transaction(async (tx) => {
      const fu = await this.lockFollowUp(tx, user, id);
      await tx.followUp.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: fu.organizationId,
          action: 'follow-up.delete',
          entity: 'FollowUp',
          entityId: id,
          meta: { leadId: fu.leadId, status: fu.status, dueAt: fu.dueAt.toISOString() },
        },
      });
      await this.refreshFollowUp(tx, fu.leadId);
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------ site visits
  @Get('visits')
  visits(@CurrentUser() user: RequestUser, @Query() q: Record<string, string>) {
    return this.visitService.list(user, q);
  }
  @Feature('video_visits')
  @Get('visits/:id/video')
  @Header('Cache-Control', 'private, no-store')
  videoVisit(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.visitService.videoAccess(user, id);
  }
  @Post('visits')
  createVisit(@CurrentUser() user: RequestUser, @Body(new ZodPipe(visitInputSchema)) body: z.infer<typeof visitInputSchema>) {
    return this.visitService.create(user, body);
  }
  @Patch('visits/:id/shortlist')
  shortlistVisit(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(visitShortlistSchema)) body: z.infer<typeof visitShortlistSchema>,
  ) {
    return this.visitService.shortlist(user, id, body);
  }

  @Patch('visits/:id')
  updateVisit(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(visitUpdateSchema)) body: z.infer<typeof visitUpdateSchema>) {
    return this.visitService.update(user, id, body);
  }

  @Delete('visits/:id')
  cancelVisit(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.visitService.update(user, id, { status: 'CANCELLED' });
  }

  // ------------------------------------------------------------------ deals
  @Get('deals')
  async deals(@CurrentUser() user: RequestUser, @Query(new ZodPipe(dealQuerySchema)) q: z.infer<typeof dealQuerySchema>) {
    const rows = await this.prisma.deal.findMany({
      where: {
        organizationId: requireOrg(user),
        ...(user.role === 'BROKER_AGENT' ? { agentId: user.id } : {}),
        ...(q.status ? { status: q.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        lead: { select: { id: true, name: true, phone: true } },
        listing: { select: { id: true, title: true, slug: true } },
        agent: { select: { id: true, name: true } },
      },
    });
    const inventory = await this.documents.inventorySummaries(
      rows.flatMap((row) => (row.inventoryId ? [row.inventoryId] : [])),
      user,
    );
    return (await this.documents.presentDeals(rows, user)).map((row) => ({
      ...row,
      inventory: row.inventoryId ? (inventory.get(row.inventoryId) ?? null) : null,
    }));
  }

  @Post('deals')
  async createDeal(@CurrentUser() user: RequestUser, @Body(new ZodPipe(dealInputSchema)) body: z.infer<typeof dealInputSchema>) {
    const organizationId = requireOrg(user);
    const closedAt = this.dealClosedAt(body.closedAt);
    const commissionAmount = body.commissionAmount ?? (body.commissionPct ? (body.dealValue * body.commissionPct) / 100 : null);
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Lead" WHERE id=${body.leadId} AND "organizationId"=${organizationId} FOR UPDATE`;
      const lead = await tx.lead.findFirst({ where: { id: body.leadId, ...this.leads.scope(user) } });
      if (!lead) throw new NotFoundException('Lead नहीं मिली');
      if (body.listingId != null) {
        const [listing] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Listing" WHERE id=${body.listingId}
          AND "organizationId"=${lead.organizationId} AND "deletedAt" IS NULL ${closedAt ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`;
        if (!listing) throw new NotFoundException('Listing not found');
      }
      if (body.inventoryId) {
        const inventory = await this.documents.assertInventoryLink(body.inventoryId, user, tx);
        if (body.listingId && inventory.publishedListingId !== body.listingId)
          throw new BadRequestException('Inventory and listing must refer to the same property');
      }
      const created = await tx.deal.create({
        data: {
          organizationId: lead.organizationId,
          leadId: lead.id,
          listingId: body.listingId,
          inventoryId: body.inventoryId,
          privacyInventoryIds: await this.documents.scopeIds(
            { organizationId: lead.organizationId, inventoryId: body.inventoryId ?? null, listingId: body.listingId ?? null },
            tx,
          ),
          agentId: lead.assignedToId ?? user.id,
          title: body.title,
          dealValue: body.dealValue,
          commissionPct: body.commissionPct,
          commissionAmount,
          agentSharePct: body.agentSharePct,
          commissionReceived: body.commissionReceived ?? 0,
          notes: body.notes,
          status: closedAt ? 'CLOSED' : 'OPEN',
          closedAt: closedAt ?? null,
        },
      });
      const stage = closedAt ? await this.closeDealInTransaction(tx, created, user) : null;
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: lead.organizationId,
          action: 'deal.create',
          entity: 'Deal',
          entityId: created.id,
          meta: { after: this.dealSnapshot(created), reasonSource: 'INITIAL_RECORD' },
        },
      });
      return { deal: created, stage };
    });
    this.emitDealClosed(result.deal, result.stage, user);
    return this.documents.presentDeal(result.deal, user);
  }

  @Patch('deals/:id')
  async updateDeal(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(dealUpdateSchema)) body: z.infer<typeof dealUpdateSchema>) {
    const organizationId = requireOrg(user);
    const closedAt = this.dealClosedAt(body.closedAt);
    if (body.status === 'CANCELLED') {
      const { leadId, closedAt: _closedAt, correctionReason, expectedUpdatedAt, ...patch } = body;
      void leadId;
      return this.documents.presentDeal(
        await this.cancelScopedDeal(
          user,
          id,
          { ...patch, commissionReceived: patch.commissionReceived ?? undefined, ...(closedAt ? { closedAt } : {}) },
          correctionReason,
          expectedUpdatedAt,
        ),
        user,
      );
    }
    const closeReference =
      body.status === 'CLOSED'
        ? await this.prisma.deal.findFirst({
            where: { id, organizationId, ...(user.role === 'BROKER_AGENT' ? { agentId: user.id } : {}) },
            select: { leadId: true },
          })
        : null;
    if (body.status === 'CLOSED' && !closeReference) throw new NotFoundException();
    const result = await this.prisma.$transaction(async (tx) => {
      // Invoice creation also locks Lead before Deal: retain one order across both workflows.
      if (closeReference) await tx.$queryRaw`SELECT id FROM "Lead" WHERE id=${closeReference.leadId} AND "organizationId"=${organizationId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Deal" WHERE id=${id} AND "organizationId"=${organizationId} FOR UPDATE`;
      const current = await tx.deal.findFirst({ where: { id, organizationId, ...(user.role === 'BROKER_AGENT' ? { agentId: user.id } : {}) } });
      if (!current) throw new NotFoundException();
      if (body.expectedUpdatedAt && current.updatedAt.toISOString() !== body.expectedUpdatedAt)
        throw new ConflictException('Deal changed; refresh before saving so newer collections are preserved');
      if (closeReference && current.leadId !== closeReference.leadId) throw new ConflictException('Deal changed; refresh before closing');
      const closing = body.status === 'CLOSED' && current.status !== 'CLOSED';
      const projectBooking = await tx.projectReservation.findUnique({
        where: { dealId: id },
        select: { id: true, unitId: true },
      });
      if (projectBooking) {
        if (user.role !== 'BROKER_ADMIN' || user.delegatedActor || user.rolePermissions)
          throw new ForbiddenException('Full Broker Admin access is required for a project sale.');
        if (body.listingId || body.inventoryId || (body.status === 'OPEN' && current.status === 'CLOSED'))
          throw new ConflictException('Keep the sale deal linked to its original project unit.');
        if (closing) {
          const scope = 'project-unit:' + projectBooking.unitId;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))`;
          const updated = await tx.projectReservation.updateMany({
            where: { id: projectBooking.id, status: 'BOOKED', bookingPayments: { some: { status: 'PAID' } } },
            data: { status: 'SOLD' },
          });
          if (!updated.count) throw new ConflictException('Resolve the booking payment before confirming this sale.');
        }
      }
      if (body.listingId != null) {
        const [listing] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Listing" WHERE id=${body.listingId} AND "organizationId"=${organizationId} AND "deletedAt" IS NULL ${closing ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`;
        if (!listing) throw new NotFoundException('Listing not found');
      }
      const effectiveInventoryId = body.inventoryId === undefined ? current.inventoryId : body.inventoryId;
      if (effectiveInventoryId && (body.inventoryId !== undefined || body.listingId !== undefined)) {
        const inventory = await this.documents.assertInventoryLink(effectiveInventoryId, user, tx);
        const listingId = body.listingId === undefined ? current.listingId : body.listingId;
        if (listingId && inventory.publishedListingId !== listingId) throw new BadRequestException('Inventory and listing must refer to the same property');
      }
      const { leadId, closedAt: _closedAt, correctionReason, expectedUpdatedAt: _expectedUpdatedAt, ...rest } = body;
      void leadId; // Installed clients cannot move an existing deal to another lead.
      const privacyInventoryIds = [
        ...new Set([
          ...(await this.documents.scopeIds(current, tx)),
          ...(await this.documents.scopeIds(
            { ...current, inventoryId: effectiveInventoryId ?? null, listingId: body.listingId === undefined ? current.listingId : body.listingId },
            tx,
          )),
        ]),
      ];
      // Installed full-form clients may echo the masked title/null notes. Never erase originals.
      if (await this.documents.privacyRestricted({ ...current, privacyInventoryIds }, user, tx)) {
        delete rest.title;
        delete rest.notes;
      }
      const updated = await tx.deal.update({
        where: { id },
        data: {
          ...rest,
          privacyInventoryIds,
          commissionReceived: rest.commissionReceived ?? undefined,
          closedAt: closedAt ?? (rest.status === 'CLOSED' && !current.closedAt ? new Date() : undefined),
        },
      });
      const stage = closing ? await this.closeDealInTransaction(tx, updated, user) : null;
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId,
          action: closing ? 'deal.close' : 'deal.update',
          entity: 'Deal',
          entityId: id,
          meta: {
            before: this.dealSnapshot(current),
            after: this.dealSnapshot(updated),
            correctionReason: correctionReason ?? null,
            reasonSource: correctionReason ? 'USER_PROVIDED' : 'LEGACY_CLIENT_NO_REASON',
          },
        },
      });
      return { deal: updated, stage };
    });
    this.emitDealClosed(result.deal, result.stage, user);
    return this.documents.presentDeal(result.deal, user);
  }

  private dealClosedAt(value?: string | null) {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Deal close date is invalid');
    return date;
  }

  private dealSnapshot(deal: Deal): Prisma.InputJsonObject {
    return {
      leadId: deal.leadId,
      listingId: deal.listingId,
      inventoryId: deal.inventoryId,
      agentId: deal.agentId,
      title: deal.title,
      dealValue: deal.dealValue,
      commissionPct: deal.commissionPct,
      commissionAmount: deal.commissionAmount,
      agentSharePct: deal.agentSharePct,
      commissionReceived: deal.commissionReceived,
      status: deal.status,
      closedAt: deal.closedAt?.toISOString() ?? null,
      notes: deal.notes,
    };
  }

  private async closeDealInTransaction(tx: Prisma.TransactionClient, deal: Deal, user: RequestUser) {
    const stage = await this.leads.changeStageInTransaction(tx, deal.leadId, 'WON', user);
    if (deal.listingId) {
      const [listing] = await tx.$queryRaw<{ id: string; purpose: string }[]>`
        SELECT id, purpose FROM "Listing" WHERE id=${deal.listingId} AND "organizationId"=${deal.organizationId}
        AND "deletedAt" IS NULL FOR UPDATE`;
      if (!listing) throw new NotFoundException('Listing not found');
      await tx.listing.update({ where: { id: listing.id }, data: { status: listing.purpose === 'RENT' ? 'RENTED' : 'SOLD' } });
    }
    // Durable outbox commits with the deal; a crash after commit cannot lose tenancy creation.
    await tx.job.createMany({
      data: [
        {
          type: 'deal.closed',
          key: `deal.closed:${deal.id}:${deal.updatedAt.getTime()}`,
          payload: { dealId: deal.id, orgId: deal.organizationId, userId: user.id },
          maxAttempts: 10,
        },
      ],
      skipDuplicates: true,
    });
    return stage;
  }

  private emitDealClosed(deal: Deal, stage: Awaited<ReturnType<LeadsService['changeStageInTransaction']>> | null, user: RequestUser) {
    if (!stage) return;
    if (stage.changed)
      this.events.emit('lead.stage_changed', { leadId: deal.leadId, orgId: deal.organizationId, from: stage.from, to: 'WON', userId: user.id });
    this.events.emit('deal.closed', { dealId: deal.id, orgId: deal.organizationId, userId: user.id });
  }

  @Delete('deals/:id')
  async cancelDeal(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    await this.cancelScopedDeal(user, id);
    return { ok: true };
  }

  /** Both installed-client cancellation routes preserve the same history and authorization. */
  private async cancelScopedDeal(
    user: RequestUser,
    id: string,
    patch: Prisma.DealUncheckedUpdateInput = {},
    correctionReason?: string | null,
    expectedUpdatedAt?: string,
  ) {
    const actor = { ...user, role: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role };
    if (!hasDelegatedAccess(actor, 'deals', 'delete')) throw new ForbiddenException('Deal cancellation requires delete permission');
    const organizationId = requireOrg(user);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Deal" WHERE id=${id} AND "organizationId"=${organizationId} FOR UPDATE`;
      const deal = await tx.deal.findFirst({
        where: { id, organizationId, ...(user.role === 'BROKER_AGENT' ? { agentId: user.id } : {}) },
        include: { _count: { select: { invoices: true, tenancies: true, documents: true } } },
      });
      if (!deal) throw new NotFoundException('Deal not found');
      const { _count, ...current } = deal;
      if (deal.status === 'CANCELLED') return current;
      if (expectedUpdatedAt && deal.updatedAt.toISOString() !== expectedUpdatedAt) throw new ConflictException('Deal changed; refresh before cancelling');
      if (await tx.projectReservation.count({ where: { dealId: id } }))
        throw new ConflictException('Resolve the project booking and its payment before cancelling this deal.');
      const closedHistory =
        !!deal.closedAt ||
        (await tx.auditLog.count({
          where: {
            organizationId,
            entity: 'Deal',
            entityId: id,
            OR: [
              { action: 'deal.close' },
              { meta: { path: ['before', 'status'], equals: 'CLOSED' } },
              { meta: { path: ['after', 'status'], equals: 'CLOSED' } },
            ],
          },
        }));
      if (deal.status !== 'OPEN' || closedHistory || deal._count.invoices || deal._count.tenancies || deal._count.documents)
        throw new ConflictException('This deal has closed or has linked documents');
      if (typeof patch.listingId === 'string') {
        const [listing] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Listing" WHERE id=${patch.listingId}
          AND "organizationId"=${organizationId} AND "deletedAt" IS NULL FOR SHARE`;
        if (!listing) throw new NotFoundException('Listing not found');
      }
      const effectiveInventoryId = patch.inventoryId === undefined ? deal.inventoryId : patch.inventoryId;
      if (typeof effectiveInventoryId === 'string' && (patch.inventoryId !== undefined || patch.listingId !== undefined)) {
        const inventory = await this.documents.assertInventoryLink(effectiveInventoryId, user, tx);
        const listingId = patch.listingId === undefined ? deal.listingId : patch.listingId;
        if (typeof listingId === 'string' && inventory.publishedListingId !== listingId)
          throw new BadRequestException('Inventory and listing must refer to the same property');
      }
      const privacyInventoryIds = [
        ...new Set([
          ...(await this.documents.scopeIds(deal, tx)),
          ...(await this.documents.scopeIds(
            {
              ...deal,
              inventoryId: typeof effectiveInventoryId === 'string' ? effectiveInventoryId : null,
              listingId: typeof patch.listingId === 'string' || patch.listingId === null ? patch.listingId : deal.listingId,
            },
            tx,
          )),
        ]),
      ];
      if (await this.documents.privacyRestricted({ ...deal, privacyInventoryIds }, user, tx)) {
        delete patch.title;
        delete patch.notes;
      }
      const updated = await tx.deal.update({ where: { id }, data: { ...patch, privacyInventoryIds, status: 'CANCELLED' } });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId,
          action: 'deal.cancel',
          entity: 'Deal',
          entityId: id,
          meta: {
            previousStatus: deal.status,
            status: updated.status,
            updatedFields: Object.entries(patch)
              .filter(([key, value]) => key !== 'status' && value !== undefined)
              .map(([key]) => key),
            before: this.dealSnapshot(deal),
            after: this.dealSnapshot(updated),
            correctionReason: correctionReason ?? null,
            reasonSource: correctionReason ? 'USER_PROVIDED' : 'LEGACY_CLIENT_NO_REASON',
          },
        },
      });
      return updated;
    });
  }
}
