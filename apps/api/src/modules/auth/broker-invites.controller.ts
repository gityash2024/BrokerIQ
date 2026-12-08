import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { BrokerInvitesService } from './broker-invites.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../core/settings/settings.service';
import { BrokerFirmInvitesService } from './broker-firm-invites.service';
import {
  brokerFirmInviteInputSchema,
  brokerFirmInviteUpdateSchema,
  adminBrokerFirmInviteInputSchema,
  adminBrokerFirmInviteUpdateSchema,
  brokerFirmInviteSendSchema,
  brokerFirmInviteDeliveryReviewSchema,
} from '@brokeriq/shared';
import { CurrentUser, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg } from '../../common/utils';

@ApiTags('broker-invites')
@Controller()
export class BrokerInvitesController {
  constructor(
    private readonly invites: BrokerInvitesService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly firms: BrokerFirmInvitesService,
  ) {}

  /** Lets signup screens show whether signup is open and what an invite code grants. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('broker-invites/check/:code')
  async check(@Param('code') code: string) {
    const app = await this.settings.getAppConfig();
    try {
      const invite = await this.invites.validate(code);
      const plan = invite.grantPlanCode
        ? await this.prisma.plan.findUnique({ where: { code: invite.grantPlanCode }, select: { code: true, name: true } })
        : null;
      const by = invite.createdByOrgId ? await this.prisma.organization.findUnique({ where: { id: invite.createdByOrgId }, select: { name: true } }) : null;
      return {
        valid: true,
        openSignup: app.auth.allowBrokerSignup,
        plan,
        months: invite.grantMonths,
        days: invite.grantDays,
        expiresAt: invite.expiresAt,
        invitedBy: by?.name ?? null,
      };
    } catch (e) {
      return { valid: false, openSignup: app.auth.allowBrokerSignup, message: (e as Error).message };
    }
  }

  @Public()
  @Get('broker-invites/status')
  async status() {
    const app = await this.settings.getAppConfig();
    return { openSignup: app.auth.allowBrokerSignup };
  }

  // ------------------------------------------------------------------ broker: refer other brokers
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/referrals')
  referrals(@CurrentUser() user: RequestUser) {
    return this.invites.myReferrals(requireOrg(user), user.id);
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/invites')
  firmList(@CurrentUser() user: RequestUser) {
    return this.firms.list(user);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/invites')
  firmCreate(@CurrentUser() user: RequestUser, @Body(new ZodPipe(brokerFirmInviteInputSchema)) body: z.infer<typeof brokerFirmInviteInputSchema>) {
    return this.firms.create(user, body);
  }

  @Roles('BROKER_ADMIN')
  @Patch('broker/invites/:id')
  firmUpdate(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(brokerFirmInviteUpdateSchema)) body: z.infer<typeof brokerFirmInviteUpdateSchema>,
  ) {
    return this.firms.update(user, id, body);
  }

  @Roles('BROKER_ADMIN')
  @Delete('broker/invites/:id')
  firmRevoke(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.firms.revoke(user, id);
  }

  @Roles('BROKER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('broker/invites/:id/send')
  firmSend(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(brokerFirmInviteSendSchema)) body: z.infer<typeof brokerFirmInviteSendSchema>,
  ) {
    return this.firms.send(user, id, body.idempotencyKey);
  }

  @Roles('BROKER_ADMIN')
  @Post('broker/invites/:id/delivery-review')
  firmReview(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(brokerFirmInviteDeliveryReviewSchema)) body: z.infer<typeof brokerFirmInviteDeliveryReviewSchema>,
  ) {
    return this.firms.reviewDelivery(user, id, body);
  }

  @Roles('SUPER_ADMIN')
  @Get('admin/broker-invites')
  list(@CurrentUser() user: RequestUser) {
    return this.firms.list(user);
  }

  @Roles('SUPER_ADMIN')
  @Post('admin/broker-invites')
  create(@CurrentUser() user: RequestUser, @Body(new ZodPipe(adminBrokerFirmInviteInputSchema)) body: z.infer<typeof adminBrokerFirmInviteInputSchema>) {
    return this.firms.create(user, body);
  }

  @Roles('SUPER_ADMIN')
  @Patch('admin/broker-invites/:id')
  update(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(adminBrokerFirmInviteUpdateSchema)) body: z.infer<typeof adminBrokerFirmInviteUpdateSchema>,
  ) {
    return this.firms.update(user, id, body);
  }

  @Roles('SUPER_ADMIN')
  @Delete('admin/broker-invites/:id')
  remove(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.firms.revoke(user, id);
  }

  @Roles('SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('admin/broker-invites/:id/send')
  send(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(brokerFirmInviteSendSchema)) body: z.infer<typeof brokerFirmInviteSendSchema>,
  ) {
    return this.firms.send(user, id, body.idempotencyKey);
  }

  @Roles('SUPER_ADMIN')
  @Post('admin/broker-invites/:id/delivery-review')
  review(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(brokerFirmInviteDeliveryReviewSchema)) body: z.infer<typeof brokerFirmInviteDeliveryReviewSchema>,
  ) {
    return this.firms.reviewDelivery(user, id, body);
  }
}
