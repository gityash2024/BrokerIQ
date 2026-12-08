import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { kycReminderPreviewSchema, kycReminderScheduleSchema } from '@brokeriq/shared';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { KycWorkflowService } from './kyc-workflow.service';

@Controller('broker/team/agent-kyc/workflow')
export class KycWorkflowController {
  constructor(private readonly workflow: KycWorkflowService) {}
  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('mine')
  mine(@CurrentUser() actor: RequestUser) {
    return this.workflow.mine(actor);
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN')
  @Get('history/:id')
  history(@CurrentUser() actor: RequestUser, @Param('id') id: string, @Query('cursor') cursor?: string) {
    return this.workflow.history(actor, id, cursor);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('status/:id')
  memberStatus(@CurrentUser() actor: RequestUser, @Param('id') id: string) {
    return this.workflow.memberStatus(actor, id);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('schedule/:id')
  memberSchedule(@CurrentUser() actor: RequestUser, @Param('id') id: string) {
    return this.workflow.schedule(actor, id);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('schedule/:id')
  saveMemberSchedule(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(kycReminderScheduleSchema)) body: z.infer<typeof kycReminderScheduleSchema>,
  ) {
    return this.workflow.saveSchedule(actor, body, id);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Get('schedule')
  schedule(@CurrentUser() actor: RequestUser) {
    return this.workflow.schedule(actor);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('schedule')
  saveSchedule(@CurrentUser() actor: RequestUser, @Body(new ZodPipe(kycReminderScheduleSchema)) body: z.infer<typeof kycReminderScheduleSchema>) {
    return this.workflow.saveSchedule(actor, body);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('preview')
  preview(@CurrentUser() actor: RequestUser, @Body(new ZodPipe(kycReminderPreviewSchema)) body: z.infer<typeof kycReminderPreviewSchema>) {
    return this.workflow.preview(actor, body);
  }
  @Roles('BROKER_ADMIN', 'SUPER_ADMIN')
  @Post('confirm')
  confirm(@CurrentUser() actor: RequestUser, @Body(new ZodPipe(z.object({ previewId: z.string().min(1) }))) body: { previewId: string }) {
    return this.workflow.confirm(actor, body.previewId);
  }
}
