import { Body, Controller, ForbiddenException, Get, Header, Param, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, Feature, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg } from '../../common/utils';
import { AuditService } from '../../core/audit/audit.service';
import { WaBotService } from './wabot.service';

const querySchema = z.object({ q: z.string().trim().max(100).default(''), page: z.coerce.number().int().min(1).max(1000).default(1) });
const selection = z.object({ enabled: z.boolean() });

@Controller()
@Feature('whatsapp_bot')
export class WaBotController {
  constructor(
    private readonly bot: WaBotService,
    private readonly audit: AuditService,
  ) {}

  private admin(user: RequestUser) {
    if (user.role !== 'BROKER_ADMIN' || user.rolePermissions || user.delegatedActor) throw new ForbiddenException('Broker Admin access required');
    return requireOrg(user);
  }

  @Roles('BROKER_ADMIN')
  @Get('broker/whatsapp-search/listings')
  @Header('Cache-Control', 'private, no-store')
  listings(@CurrentUser() user: RequestUser, @Query(new ZodPipe(querySchema)) query: z.infer<typeof querySchema>) {
    return this.bot.firmListings(this.admin(user), query.q, query.page);
  }

  @Roles('BROKER_ADMIN')
  @Put('broker/whatsapp-search/listings/:id')
  async setListing(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(selection)) body: z.infer<typeof selection>) {
    const result = await this.bot.enableFirmListing(this.admin(user), id, body.enabled);
    await this.audit.log(user, 'whatsapp_search.listing.update', 'Listing', id, { enabled: result.enabled });
    return result;
  }

  @Public()
  @Get('public/wabot/properties/:token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  property(@Param('token') token: string) {
    return this.bot.firmProperty(token);
  }
}
