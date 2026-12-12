import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  ownerInputSchema,
  ownerPatchSchema,
  leaseInputSchema,
  leasePatchSchema,
  leaseStatusSchema,
  type OwnerInput,
  type OwnerPatch,
  type LeaseInput,
  type LeasePatch,
} from '@brokeriq/shared';
import { OwnersService } from './owners.service';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg } from '../../common/utils';

const searchSchema = z.object({ q: z.string().trim().max(160).optional() });
const propertySearch = z.object({ search: z.string().trim().max(160).default(''), ownerId: z.string().min(1).max(100).optional() });
const leaseSearch = z.object({
  status: leaseStatusSchema.optional(),
  q: z.string().trim().max(160).optional(),
  endingWithinDays: z.coerce.number().int().min(1).max(365).optional(),
});

@ApiTags('owners')
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Controller('broker')
export class OwnersController {
  constructor(private readonly svc: OwnersService) {}

  @Get('owners')
  list(@CurrentUser() user: RequestUser, @Query(new ZodPipe(searchSchema)) query: z.infer<typeof searchSchema>) {
    return this.svc.list(requireOrg(user), query.q, user);
  }
  @Get('owners/overview')
  overview(@CurrentUser() user: RequestUser) {
    return this.svc.overview(requireOrg(user), user);
  }
  @Get('owners/properties')
  properties(@CurrentUser() user: RequestUser, @Query(new ZodPipe(propertySearch)) query: z.infer<typeof propertySearch>) {
    return this.svc.propertyOptions(requireOrg(user), query.search, query.ownerId, user);
  }
  @Get('owners/:id')
  get(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.get(requireOrg(user), id, user);
  }
  @Post('owners')
  create(@CurrentUser() user: RequestUser, @Body(new ZodPipe(ownerInputSchema)) body: OwnerInput) {
    return this.svc.create(requireOrg(user), body, user);
  }
  @Patch('owners/:id')
  update(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(ownerPatchSchema)) body: OwnerPatch) {
    return this.svc.update(requireOrg(user), id, body, user);
  }
  @Roles('BROKER_ADMIN')
  @Delete('owners/:id')
  remove(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.remove(requireOrg(user), id, user);
  }
  @Post('owners/:id/listings/:listingId')
  link(@CurrentUser() user: RequestUser, @Param('id') id: string, @Param('listingId') listingId: string) {
    return this.svc.linkListing(requireOrg(user), id, listingId, user);
  }
  @Post('owners/:id/inventory/:inventoryId')
  linkInventory(@CurrentUser() user: RequestUser, @Param('id') id: string, @Param('inventoryId') inventoryId: string) {
    return this.svc.linkInventory(requireOrg(user), id, inventoryId, user);
  }

  @Get('tenancies')
  tenancies(@CurrentUser() user: RequestUser, @Query(new ZodPipe(leaseSearch)) query: z.infer<typeof leaseSearch>) {
    return this.svc.tenancies(requireOrg(user), query.status, user, query);
  }
  @Get('tenancies/:id')
  tenancy(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.getTenancy(requireOrg(user), id, user);
  }
  @Post('tenancies')
  createTenancy(@CurrentUser() user: RequestUser, @Body(new ZodPipe(leaseInputSchema)) body: LeaseInput) {
    return this.svc.createTenancy(requireOrg(user), body, user);
  }
  @Patch('tenancies/:id')
  updateTenancy(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(leasePatchSchema)) body: LeasePatch) {
    return this.svc.updateTenancy(requireOrg(user), id, body, user);
  }
}
