import { Body, Controller, Get, Header, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, Feature, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { CoBrokingShortlistsService } from './cobroking-shortlists.service';

const create = z
  .object({
    clientMutationId: z.string().uuid(),
    networkId: z.string().min(1).max(64),
    leadId: z.string().min(1).max(64),
    title: z.string().trim().min(1).max(100),
    listingIds: z.array(z.string().min(1).max(64)).min(1).max(30),
    validityDays: z.number().int().min(1).max(30).default(7),
  })
  .strict();
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Feature('cobroking')
@Controller('cobroking/shortlists')
export class CoBrokingShortlistsController {
  constructor(private readonly svc: CoBrokingShortlistsService) {}
  @Post() create(@CurrentUser() user: RequestUser, @Body(new ZodPipe(create)) body: z.infer<typeof create>) {
    return this.svc.create(user, body);
  }
  @Get() list(@CurrentUser() user: RequestUser, @Query(new ZodPipe(z.object({ networkId: z.string().min(1).max(64) }))) query: { networkId: string }) {
    return this.svc.list(user, query.networkId);
  }
  @Get(':id') detail(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.detail(user, id);
  }
  @Post(':id/revoke') revoke(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.revoke(user, id);
  }
}
@Public()
@Controller('public/cobroking-options')
export class CoBrokingPublicShortlistsController {
  constructor(private readonly svc: CoBrokingShortlistsService) {}
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get(':token')
  read(@Param('token') token: string) {
    return this.svc.publicRead(token);
  }
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post(':token/choices')
  select(
    @Param('token') token: string,
    @Body(new ZodPipe(z.object({ keys: z.array(z.string().min(1).max(64)).max(30), expectedRevision: z.string().datetime() }).strict()))
    body: { keys: string[]; expectedRevision: string },
  ) {
    return this.svc.select(token, body);
  }
}
