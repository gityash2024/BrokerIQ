import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Headers, HttpCode, Ip, NotFoundException, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { normalizeIndianPhone } from '@brokeriq/shared';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Public } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { env } from '../../config/env';
import { AccessService } from '../../core/access/access.service';
import { RealtimeGateway } from '../../core/realtime/realtime.gateway';
import { PrismaService } from '../../prisma/prisma.service';

const enquiry = z.strictObject({
  requestId: z.uuid(),
  kind: z.enum(['enquiry', 'visit']),
  name: z.string().trim().min(2).max(100),
  phone: z.string().regex(/^(?:91)?[6-9][0-9]{9}$/),
  email: z.union([z.email().max(160), z.literal('')]),
  intent: z.enum(['Buy', 'Rent', 'Sell', 'General enquiry']),
  locality: z.string().trim().max(120),
  property: z.string().regex(/^[a-z0-9-]{0,80}$/),
  message: z.string().trim().max(1200),
  visitDate: z.union([z.iso.date(), z.literal('')]),
  consent: z.literal(true),
  fax: z.string().max(160),
}).refine((value) => value.kind === 'visit' || value.message.length > 0);

@Controller('public')
export class PersonalWebsiteEnquiriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly realtime: RealtimeGateway,
  ) {}

  @Public()
  @Post('personal-website-enquiries')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  async receive(
    @Headers('origin') origin: string | undefined,
    @Ip() ip: string | undefined,
    @Body(new ZodPipe(enquiry)) input: z.infer<typeof enquiry>,
  ) {
    const { PERSONAL_WEBSITE_INBOX_ORG_SLUG: slug, PERSONAL_WEBSITE_INBOX_ORIGIN: allowedOrigin } = env();
    if (!slug || !allowedOrigin) throw new NotFoundException();
    if (origin !== allowedOrigin) throw new ForbiddenException();
    if (input.fax) throw new BadRequestException('Invalid form submission.');

    const phone = normalizeIndianPhone(input.phone);
    if (!phone) throw new BadRequestException('Enter a valid mobile number.');
    await this.access.assertNotBlocked({ phone, email: input.email, ip });
    const org = await this.prisma.organization.findFirst({ where: { slug, status: 'ACTIVE' }, select: { id: true, restrictions: true } });
    if (!org || org.restrictions.includes('chat')) throw new NotFoundException();

    const contactKey = 'personal-website:' + phone;
    const heading = input.kind === 'visit' ? 'Site visit request' : 'Property enquiry';
    const body = [
      'Personal Website · ' + heading,
      'Name: ' + input.name,
      'Phone: ' + phone,
      input.email && 'Email: ' + input.email,
      'Intent: ' + input.intent,
      input.property && 'Property: ' + input.property.replaceAll('-', ' '),
      input.locality && 'Locality: ' + input.locality,
      input.visitDate && 'Preferred visit date: ' + input.visitDate,
      input.message && '\n' + input.message,
    ].filter(Boolean).join('\n');
    const requestKey = createHash('sha256').update('personal-website:' + org.id + ':' + input.requestId).digest('hex');
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${requestKey}))`;
      const existing = await tx.message.findUnique({ where: { requestKey }, include: { conversation: { select: { contactKey: true } } } });
      if (existing) {
        if (existing.conversation.contactKey !== contactKey || existing.body !== body) throw new ConflictException();
        return null;
      }

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${org.id + ':' + contactKey}))`;
      const thread = await tx.conversation.upsert({
        where: { organizationId_channel_contactKey: { organizationId: org.id, channel: 'CHAT', contactKey } },
        create: { organizationId: org.id, channel: 'CHAT', contactKey, contactName: input.name, contactPhone: phone },
        update: {},
      });
      if (thread.blockedAt) throw new ForbiddenException();
      const message = await tx.message.create({
        data: {
          conversationId: thread.id, body, requestKey, direction: 'INBOUND', status: 'RECEIVED',
          meta: { source: 'PERSONAL_WEBSITE', tag: 'Personal Website', kind: input.kind },
        },
      });
      const update = await tx.conversation.updateMany({
        where: { id: thread.id, blockedAt: null },
        data: {
          lastMessageAt: message.createdAt, lastInboundAt: message.createdAt,
          lastPreview: 'Personal Website · ' + heading, unreadCount: { increment: 1 },
        },
      });
      if (!update.count) throw new ForbiddenException();
      return message;
    });

    if (saved) {
      // Persist the submission before the best-effort realtime notice. All inboxes can refresh the durable row.
      await this.realtime.toConversation(org.id, saved.conversationId, 'chat:message', {
        conversationId: saved.conversationId, message: saved,
      }).catch(() => undefined);
    }
    return { ok: true };
  }
}
