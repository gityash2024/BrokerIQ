import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { CoBrokingDispatchService, dispatchPolicySchema, dutySchema } from './cobroking-dispatch.service';
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Feature('cobroking')
@Controller('cobroking/dispatch')
export class CoBrokingDispatchController {
  constructor(private readonly svc: CoBrokingDispatchService) {}
  @Get(':networkId/policy') policy(@CurrentUser() u: RequestUser, @Param('networkId') id: string) {
    return this.svc.policy(u, id);
  }
  @Post(':networkId/policy') savePolicy(
    @CurrentUser() u: RequestUser,
    @Param('networkId') id: string,
    @Body(new ZodPipe(dispatchPolicySchema)) b: z.infer<typeof dispatchPolicySchema>,
  ) {
    return this.svc.policy(u, id, b);
  }
  @Get(':networkId/duty') duty(@CurrentUser() u: RequestUser, @Param('networkId') id: string) {
    return this.svc.duty(u, id);
  }
  @Post(':networkId/duty') saveDuty(
    @CurrentUser() u: RequestUser,
    @Param('networkId') id: string,
    @Body(new ZodPipe(dutySchema)) b: z.infer<typeof dutySchema>,
  ) {
    return this.svc.duty(u, id, b);
  }
  @Get(':networkId/offers') offers(@CurrentUser() u: RequestUser, @Param('networkId') id: string) {
    return this.svc.offers(u, id);
  }
  @Post('offers/:id/respond') respond(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ action: z.enum(['accept', 'decline']) }).strict())) b: { action: 'accept' | 'decline' },
  ) {
    return this.svc.accept(u, id, b.action);
  }
}
