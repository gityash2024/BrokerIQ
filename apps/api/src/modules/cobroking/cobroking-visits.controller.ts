import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { CoBrokingVisitsService } from './cobroking-visits.service';
const money = z.number().int().min(0).max(2_000_000_000),
  id = z.string().min(1).max(64),
  revision = z.number().int().min(1),
  priority = z.enum(['NORMAL', 'URGENT', 'EMERGENCY']);
const terms = z.object({ payoutPaise: money, payerOrgId: id, terms: z.string().trim().max(1000), clientContactApproved: z.boolean() });
const create = terms
  .extend({
    clientMutationId: z.string().uuid(),
    requestId: id,
    leadId: id,
    scheduledAt: z.string().datetime({ offset: true }),
    durationMinutes: z.number().int().min(15).max(240),
    priority,
    dispatchMode: z.enum(['ASSISTED', 'FULL_AUTO']),
  })
  .strict();
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Feature('cobroking')
@Controller('cobroking/visits')
export class CoBrokingVisitsController {
  constructor(private readonly svc: CoBrokingVisitsService) {}
  @Post() create(@CurrentUser() user: RequestUser, @Body(new ZodPipe(create)) input: z.infer<typeof create>) {
    return this.svc.create(user, input);
  }
  @Get() list(@CurrentUser() user: RequestUser, @Query(new ZodPipe(z.object({ networkId: id }))) query: { networkId: string }) {
    return this.svc.list(user, query.networkId);
  }
  @Get(':id') detail(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.detail(user, id);
  }
  @Post(':id/approve-terms') approve(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ expectedRevision: revision }).strict())) input: { expectedRevision: number },
  ) {
    return this.svc.approve(user, id, input.expectedRevision);
  }
  @Post(':id/terms') revise(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(terms.extend({ expectedRevision: revision }).strict())) input: z.infer<typeof terms> & { expectedRevision: number },
  ) {
    const { expectedRevision, ...patch } = input;
    return this.svc.revise(user, id, expectedRevision, patch);
  }
  @Post(':id/reschedule') reschedule(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ expectedRevision: revision, scheduledAt: z.string().datetime({ offset: true }), priority }).strict()))
    input: { expectedRevision: number; scheduledAt: string; priority: z.infer<typeof priority> },
  ) {
    return this.svc.reschedule(user, id, input.expectedRevision, input.scheduledAt, input.priority);
  }
  @Post(':id/cancel') cancel(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ reason: z.string().trim().min(5).max(1000) }).strict())) input: { reason: string },
  ) {
    return this.svc.cancel(user, id, input.reason);
  }
}
