import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { CoBrokingNetworksService } from './cobroking-networks.service';
const name = z.object({ name: z.string().trim().min(2).max(100) });
const invite = z.object({ firmSlug: z.string().trim().min(1).max(150) });
const membership = z.object({ action: z.enum(['accept', 'decline', 'leave', 'revoke', 'freeze']), memberId: z.string().min(1).max(64).optional() });
const submission = z.object({ listingId: z.string().min(1).max(64) });
const review = z.object({ action: z.enum(['approve', 'reject', 'withdraw']) });
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Feature('cobroking')
@Controller('cobroking/circles')
export class CoBrokingNetworksController {
  constructor(private readonly svc: CoBrokingNetworksService) {}
  @Get() list(@CurrentUser() user: RequestUser) {
    return this.svc.list(user);
  }
  @Roles('BROKER_ADMIN') @Post() create(@CurrentUser() user: RequestUser, @Body(new ZodPipe(name)) body: z.infer<typeof name>) {
    return this.svc.create(user, body.name);
  }
  @Get(':id') detail(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.detail(user, id);
  }
  @Roles('BROKER_ADMIN') @Post(':id/invitations') invite(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(invite)) body: z.infer<typeof invite>,
  ) {
    return this.svc.invite(user, id, body.firmSlug);
  }
  @Roles('BROKER_ADMIN') @Post(':id/membership') membership(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(membership)) body: z.infer<typeof membership>,
  ) {
    return this.svc.membership(user, id, body.action, body.memberId);
  }
  @Get(':id/marketplace') marketplace(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query(new ZodPipe(z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) }))) query: { page: number },
  ) {
    return this.svc.marketplace(user, id, query.page);
  }
  @Get(':id/submissions') submissions(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.submissions(user, id);
  }
  @Roles('BROKER_ADMIN') @Get(':id/listing-options') options(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query(new ZodPipe(z.object({ q: z.string().max(200).optional() }))) query: { q?: string },
  ) {
    return this.svc.listingOptions(user, id, query.q);
  }
  @Roles('BROKER_ADMIN') @Post(':id/submissions') submit(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(submission)) body: z.infer<typeof submission>,
  ) {
    return this.svc.submit(user, id, body.listingId);
  }
  @Roles('BROKER_ADMIN') @Post(':id/submissions/:submissionId/review') review(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('submissionId') submissionId: string,
    @Body(new ZodPipe(review)) body: z.infer<typeof review>,
  ) {
    return this.svc.review(user, id, submissionId, body.action);
  }
}
