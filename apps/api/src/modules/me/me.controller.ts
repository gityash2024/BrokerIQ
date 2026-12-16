import { presentNotification } from '../../core/notifications/notification-presentation';
import { canUseBrokerChat, hasDelegatedAccess, pushDevicePlatform } from '@brokeriq/shared';
import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { normalizeIndianPhone, pushTokenSchema, savedSearchSchema, updateProfileSchema } from '@brokeriq/shared';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { CurrentUser, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { MediaService, type UploadKind } from '../../core/media/media.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { WebPushService } from '../../core/notifications/web-push.service';
import type { z } from 'zod';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly media: MediaService,
    private readonly notices: NotificationsService,
    private readonly webPush: WebPushService,
  ) {}

  @Patch()
  async update(@CurrentUser() user: RequestUser, @Body(new ZodPipe(updateProfileSchema)) body: z.infer<typeof updateProfileSchema>) {
    if (body.phone) body.phone = normalizeIndianPhone(body.phone) ?? body.phone;
    await this.prisma.user.update({ where: { id: user.id }, data: body });
    return this.auth.me(user.id);
  }

  @Post('push-tokens')
  async addPush(
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(pushTokenSchema)) body: z.infer<typeof pushTokenSchema>,
    @Req() req: { sessionId?: string } = {},
  ) {
    if (body.platform === 'web') return this.webPush.enroll(user.id, req.sessionId, body.token);
    const platform = pushDevicePlatform(body.platform, body.capabilities, req.sessionId);
    await this.prisma.pushToken.upsert({
      where: { token: body.token },
      create: { token: body.token, platform, userId: user.id },
      update: { userId: user.id, platform },
    });
    if (/^(Exponent|Expo)PushToken\[[^\]]+\]$/.test(body.token)) await this.notices.resumeAssignmentPush(user.id);
    return { ok: true };
  }

  @Get('push-tokens/web-state')
  @Header('Cache-Control', 'private, no-store')
  webPushState(@CurrentUser() user: RequestUser, @Req() req: { sessionId?: string }) {
    return this.webPush.state(user.id, req.sessionId);
  }

  @Delete('push-tokens/web-state')
  disableWebPush(@CurrentUser() user: RequestUser, @Req() req: { sessionId?: string }) {
    return this.webPush.disable(user.id, req.sessionId);
  }

  @Delete('push-tokens/:token')
  async removePush(@CurrentUser() user: RequestUser, @Param('token') token: string) {
    await this.prisma.pushToken.deleteMany({ where: { token, userId: user.id } });
    return { ok: true };
  }

  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  async notifications(@CurrentUser() user: RequestUser, @Query('unread') unread?: string, @Query('cursor') cursor?: string) {
    const hidden = await this.notices.hiddenLeadNotifications(user.id);
    const visible = { userId: user.id, id: { notIn: hidden } };
    // An opaque cursor must belong to the same account, including when read state changes.
    if (cursor && (hidden.includes(cursor) || !(await this.prisma.notification.findFirst({ where: { id: cursor, userId: user.id }, select: { id: true } }))))
      throw new BadRequestException('Invalid notification cursor');
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { ...visible, ...(unread === 'true' ? { readAt: null } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 51,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      this.prisma.notification.count({ where: { ...visible, readAt: null } }),
    ]);
    return { items: items.slice(0, 50).map(presentNotification), unreadCount, nextCursor: items.length > 50 ? items[49].id : null };
  }

  @Post('notifications/read')
  async markRead(@CurrentUser() user: RequestUser, @Body() body: { ids?: string[] }) {
    if (body?.ids !== undefined && (!Array.isArray(body.ids) || body.ids.length > 200 || body.ids.some((id) => typeof id !== 'string' || id.length > 128)))
      throw new BadRequestException('Invalid notification ids');
    await this.prisma.notification.updateMany({
      where: { userId: user.id, readAt: null, ...(body?.ids !== undefined ? { id: { in: body.ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }

  @Post('notifications/:id/open')
  @Header('Cache-Control', 'private, no-store')
  async openNotification(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    if ((await this.notices.hiddenLeadNotifications(user.id)).includes(id)) throw new NotFoundException('Notification unavailable for this account');
    const item = await this.prisma.notification.findFirst({ where: { id, userId: user.id } });
    if (!item) throw new NotFoundException('Notification unavailable for this account');
    await this.prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return presentNotification(item);
  }

  /** Signed direct upload (Cloudinary / S3). */
  @Post('uploads/sign')
  sign(@CurrentUser() user: RequestUser, @Body() body: { kind?: UploadKind; contentType?: string }) {
    if (body?.kind === 'whatsappattachment') {
      if (
        !user.orgId ||
        !['BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role) ||
        !canUseBrokerChat(user) ||
        !hasDelegatedAccess(user.delegatedActor ? { ...user, role: 'SUB_BROKER_ADMIN' } : user, 'inbox', 'view', 'send')
      )
        throw new BadRequestException('WhatsApp attachment permission is required');
      return this.media.sign('whatsappattachment', body.contentType ?? '', user.id);
    }
    const kind = (['listing', 'avatar', 'logo', 'kyc', 'project', 'cms', 'scan', 'chat', 'inspection'] as const).includes(body?.kind as any)
      ? body.kind!
      : 'listing';
    if (user.role === 'PROPERTY_OWNER') {
      const contentType = body?.contentType;
      if (kind !== 'listing' || !contentType || !/^(image\/(?:jpeg|png|webp|gif|heic|heif|avif)|video\/[a-z0-9.+-]+)$/i.test(contentType))
        throw new BadRequestException('Choose a property photo or video');
      return this.media.sign('listing', contentType, user.id);
    }
    return this.media.sign(kind, body?.contentType ?? 'image/jpeg', kind === 'kyc' ? user.id : (user.orgId ?? user.id));
  }

  @Get('saved-searches')
  savedSearches(@CurrentUser() user: RequestUser) {
    return this.prisma.savedSearch.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } });
  }

  @Post('saved-searches')
  async createSavedSearch(@CurrentUser() user: RequestUser, @Body(new ZodPipe(savedSearchSchema)) body: z.infer<typeof savedSearchSchema>) {
    const count = await this.prisma.savedSearch.count({ where: { userId: user.id } });
    if (count >= 20) throw new NotFoundException('ज़्यादा से ज़्यादा 20 saved searches');
    return this.prisma.savedSearch.create({
      data: { userId: user.id, name: body.name, filters: body.filters as Prisma.InputJsonValue, alertsEnabled: body.alertsEnabled, lastNotifiedAt: new Date() },
    });
  }

  @Patch('saved-searches/:id')
  async updateSavedSearch(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(savedSearchSchema.partial())) body: any) {
    const s = await this.prisma.savedSearch.findFirst({ where: { id, userId: user.id } });
    if (!s) throw new NotFoundException();
    return this.prisma.savedSearch.update({ where: { id }, data: { ...body, filters: body.filters as Prisma.InputJsonValue | undefined } });
  }

  @Delete('saved-searches/:id')
  async deleteSavedSearch(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    await this.prisma.savedSearch.deleteMany({ where: { id, userId: user.id } });
    return { ok: true };
  }

  @Delete()
  /**
   * Deletes the account (Play Store / DPDP): personal data, saved items, requirements, location/contacts,
   * push tokens and KYC files are removed; the user's own (owner) listings are archived; the user row is
   * kept anonymised so enquiries, deals and invoices of brokers stay consistent.
   */
  async deleteAccount(@CurrentUser() user: RequestUser) {
    await this.auth.deleteAccount(user.id);
    return { ok: true };
  }
}
