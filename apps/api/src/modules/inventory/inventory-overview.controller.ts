import { Controller, Get, Header } from '@nestjs/common';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { InventoryService } from './inventory.service';
@Controller('broker/inventory-overview')
@Roles('BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT')
export class InventoryOverviewController {
  constructor(private readonly inventory: InventoryService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  overview(@CurrentUser() user: RequestUser) {
    return this.inventory.firmAvailableOverview(user);
  }
}
