import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { leaseOperationInputSchema, leaseOperationPatchSchema, type LeaseOperationInput, type LeaseOperationPatch } from '@brokeriq/shared';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { LeaseOperationsService } from './lease-operations.service';

@Controller()
export class LeaseOperationsController {
  constructor(private readonly operations: LeaseOperationsService) {}

  @Roles('PROPERTY_OWNER')
  @Get('owner/leases')
  mine(@CurrentUser() user: RequestUser) {
    return this.operations.mine(user);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/tenancies/:id/operations')
  brokerList(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.operations.list(user, id);
  }

  @Roles('PROPERTY_OWNER')
  @Get('owner/leases/:id/operations')
  ownerList(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.operations.list(user, id);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('broker/tenancies/:id/operations')
  brokerCreate(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(leaseOperationInputSchema)) body: LeaseOperationInput) {
    return this.operations.create(user, id, body);
  }

  @Roles('PROPERTY_OWNER')
  @Post('owner/leases/:id/operations')
  ownerCreate(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(leaseOperationInputSchema)) body: LeaseOperationInput) {
    return this.operations.create(user, id, body);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Patch('broker/tenancies/:id/operations/:operationId')
  brokerUpdate(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('operationId') operationId: string,
    @Body(new ZodPipe(leaseOperationPatchSchema)) body: LeaseOperationPatch,
  ) {
    return this.operations.update(user, id, operationId, body);
  }

  @Roles('PROPERTY_OWNER')
  @Patch('owner/leases/:id/operations/:operationId')
  ownerUpdate(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('operationId') operationId: string,
    @Body(new ZodPipe(leaseOperationPatchSchema)) body: LeaseOperationPatch,
  ) {
    return this.operations.update(user, id, operationId, body);
  }
}
