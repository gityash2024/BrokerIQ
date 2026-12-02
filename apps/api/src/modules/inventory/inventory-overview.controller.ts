import { Controller, Get, Header, Query } from '@nestjs/common';
import { inventoryOverviewQuerySchema } from '@brokeriq/shared';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import type { InventoryFilterQuery } from './inventory.dto';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { InventoryService } from './inventory.service';
@Controller('broker/inventory-overview')
@Roles('BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT')
export class InventoryOverviewController {
  constructor(private readonly inventory: InventoryService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  overview(
    @CurrentUser() user: RequestUser,
    @Query(new ZodPipe(inventoryOverviewQuerySchema))
    filters: Pick<InventoryFilterQuery, 'minBudget' | 'maxBudget' | 'propertyType' | 'furnishing' | 'floor' | 'minArea' | 'maxArea' | 'areaUnit'>,
  ) {
    return this.inventory.firmAvailableOverview(user, filters);
  }
}
