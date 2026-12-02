import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { contentReportSchema } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../core/realtime/realtime.gateway';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { LeadsService } from '../leads/leads.service';
import { CurrentUser, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AccessService } from '../../core/access/access.service';
import { InboxFoldersService, personalInboxFolderWhere } from '../inbox-folders/inbox-folders.service';

const startSchema = z.object({ organizationId: z.string(), listingId: z.string().optional(), message: z.string().min(1).max(2000) });
const msgSchema = z.object({ text: z.string().min(1).max(4000) });

/** In-app chat between a user (buyer/tenant) and a broker firm. */
@ApiTags('chat')
@Controller('chat')
export class ChatController {
  constructor(
    private readonly accessCtl: AccessService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly notifications: NotificationsService,
    private readonly leads: LeadsService,
    private readonly folders: InboxFoldersService,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('start')
  async start(@CurrentUser() user: RequestUser, @Body(new ZodPipe(startSchema)) body: z.infer<typeof startSchema>) {
    if (user.orgId === body.organizationId) throw new BadRequestException('अपनी firm से chat नहीं कर सकते');
    const org = await this.prisma.organization.findFirst({ where: { id: body.organizationId, status: 'ACTIVE' } });
    if (!org) throw new NotFoundException('Broker नहीं मिला');
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    let leadId: string | null = null;
    if (me.phone) {
      const listing = body.listingId ? await this.prisma.listing.findUnique({ where: { id: body.listingId }, select: { id: true, title: true } }) : null;
      const { lead } = await this.leads.ingest({
        orgId: org.id,
        name: me.name,
        phone: me.phone,
        email: me.email,
        source: 'WEBSITE',
        sourceDetail: listing ? `Chat: ${listing.title}` : 'In-app chat',
        listingId: listing?.id,
        message: body.message,
      });
      leadId = lead.id;
    }
    const conv = await this.prisma.conversation.upsert({
      where: { organizationId_channel_contactKey: { organizationId: org.id, channel: 'CHAT', contactKey: user.id } },
      create: { organizationId: org.id, channel: 'CHAT', contactKey: user.id, userId: user.id, contactName: me.name, contactPhone: me.phone, leadId },
      update: { ...(leadId ? { leadId } : {}) },
    });
    await this.post(conv.id, user, body.message);
    return conv;
  }

  @Get('threads')
  async threads(@CurrentUser() user: RequestUser, @Query(new ZodPipe(z.object({ folder: z.string().max(100).optional() }))) query: { folder?: string } = {}) {
    await this.folders.assertOwned(user.id, query.folder);
    return this.prisma.conversation.findMany({
      where: { channel: 'CHAT', userId: user.id, ...personalInboxFolderWhere(user.id, query.folder) },
      orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
      include: { organization: { select: { id: true, name: true, slug: true, logoUrl: true, verification: true } } },
    });
  }

  private async access(id: string, user: RequestUser) {
    const c = await this.prisma.conversation.findFirst({
      where: { id, channel: 'CHAT' },
      include: { organization: { select: { id: true, name: true, slug: true, logoUrl: true } }, lead: { select: { assignedToId: true } } },
    });
    if (!c) throw new NotFoundException();
    const isUser = c.userId === user.id;
    const isOrg =
      !!user.orgId && c.organizationId === user.orgId && (user.role === 'BROKER_ADMIN' || (user.role === 'BROKER_AGENT' && c.lead?.assignedToId === user.id));
    const isSuper = user.role === 'SUPER_ADMIN';
    if (!isUser && !isOrg && !isSuper) throw new ForbiddenException();
    return { c, isUser };
  }

  @Get('threads/:id')
  async messages(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    const { c, isUser } = await this.access(id, user);
    const items = await this.prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
      take: 300,
      include: { sender: { select: { id: true, name: true } } },
    });
    if (!isUser && (!user.delegatedActor || user.delegatedPermissions?.includes('inbox:edit'))) {
      await this.prisma.conversation.update({ where: { id }, data: { unreadCount: 0 } });
      if (c.organizationId) {
        this.realtime.toOrg(c.organizationId, 'chat:read', { conversationId: id, userId: user.id });
      }
    }
    return { conversation: c, items };
  }

  @Delete('threads/:id')
  async deleteThread(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    const { c } = await this.access(id, user);
    await this.prisma.conversation.delete({ where: { id } });
    if (c.organizationId) {
      this.realtime.toOrg(c.organizationId, 'chat:conversation_deleted', { conversationId: id, leadId: c.leadId });
    }
    return { ok: true, deletedConversationId: id };
  }

  @Post('threads/:id')
  async send(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(msgSchema)) body: z.infer<typeof msgSchema>) {
    await this.accessCtl.assertAllowed(user, 'chat');
    return this.post(id, user, body.text);
  }

  /** Either side can report a chat; staff review it under Admin → Chat reports. One open report per person per chat. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('threads/:id/report')
  async report(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(contentReportSchema)) body: z.infer<typeof contentReportSchema>) {
    await this.access(id, user);
    const open = await this.prisma.contentReport.findFirst({ where: { type: 'CHAT', targetId: id, reporterId: user.id, status: 'OPEN' } });
    if (open) await this.prisma.contentReport.update({ where: { id: open.id }, data: { reason: body.reason, details: body.details ?? null } });
    else
      await this.prisma.contentReport.create({ data: { type: 'CHAT', targetId: id, reporterId: user.id, reason: body.reason, details: body.details ?? null } });
    return { ok: true };
  }

  private async post(id: string, user: RequestUser, text: string) {
    const { c, isUser } = await this.access(id, user);
    if (c.blockedAt) throw new ForbiddenException('यह chat BrokerIQ team ने बंद कर दी है');
    const msg = await this.prisma.message.create({
      data: {
        conversationId: id,
        direction: isUser ? 'INBOUND' : 'OUTBOUND',
        type: 'TEXT',
        body: text,
        status: isUser ? 'RECEIVED' : 'SENT',
        senderUserId: user.id,
      },
      include: { sender: { select: { id: true, name: true } } },
    });
    await this.prisma.conversation.update({
      where: { id },
      data: { lastMessageAt: new Date(), lastPreview: text.slice(0, 140), ...(isUser ? { lastInboundAt: new Date(), unreadCount: { increment: 1 } } : {}) },
    });
    if (c.organizationId) void this.realtime.toConversation(c.organizationId, id, 'chat:message', { conversationId: id, message: msg });
    if (c.userId) this.realtime.toUser(c.userId, 'chat:message', { conversationId: id, message: msg });
    if (isUser && c.organizationId) {
      const lead = c.leadId ? await this.prisma.lead.findUnique({ where: { id: c.leadId } }) : null;
      const input = { kind: 'NEW_MESSAGE', title: `💬 ${c.contactName ?? 'User'}: ${text.slice(0, 60)}`, link: `/broker/inbox?channel=CHAT&c=${id}` };
      if (lead?.assignedToId && lead.assignedToId !== user.id) await this.notifications.notify(lead.assignedToId, input);
      else await this.notifications.notifyOrg(c.organizationId, input, { adminsOnly: true, excludeUserId: user.id });
      if (lead)
        await this.prisma.activity.create({
          data: { organizationId: c.organizationId, leadId: lead.id, type: 'NOTE', content: `💬 Chat: ${text.slice(0, 300)}` },
        });
    } else if (!isUser && c.userId && c.userId !== user.id) {
      await this.notifications.notify(c.userId, {
        kind: 'NEW_MESSAGE',
        title: `💬 ${c.organization?.name}: ${text.slice(0, 60)}`,
        link: `/account/messages?c=${id}`,
      });
    }
    return msg;
  }
}
