import { InventoryClientLinksService } from './inventory-client-links.service';
import { InventoryClientLinksController, PublicInventoryClientLinksController } from './inventory-client-links.controller';
import { InventoryGalleryPreviewService } from './inventory-gallery-preview.service';
import { InventoryOverviewController } from './inventory-overview.controller';
import { Module } from '@nestjs/common';
import { TodayController } from './today.controller';
import { BrokerRequirementsController } from './requirements.controller';
import { InventoryController } from './inventory.controller';
import { InventoryGalleryController, PublicInventoryGalleryController } from './inventory-gallery.controller';
import { InventoryHalfMediaController } from './inventory-half-media.controller';
import { InventoryHalfMediaService } from './inventory-half-media.service';
import { InventoryAccessService } from './inventory-access.service';
import { InventoryOwnerController, OwnerPropertiesController } from './inventory-owner.controller';
import { InventoryOwnerService } from './inventory-owner.service';
import { InventoryService } from './inventory.service';
import { SurveyWhatsAppService } from './survey-whatsapp.service';
import { PrismaModule } from '../../prisma/prisma.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    InventoryClientLinksController,
    PublicInventoryClientLinksController,
    InventoryHalfMediaController,
    InventoryOverviewController,
    InventoryOwnerController,
    OwnerPropertiesController,
    InventoryController,
    BrokerRequirementsController,
    TodayController,
    InventoryGalleryController,
    PublicInventoryGalleryController,
  ],
  providers: [
    InventoryClientLinksService,
    InventoryGalleryPreviewService,
    InventoryHalfMediaService,
    InventoryService,
    InventoryAccessService,
    InventoryOwnerService,
    SurveyWhatsAppService,
  ],
  exports: [InventoryService, InventoryAccessService, InventoryClientLinksService],
})
export class InventoryModule {}
