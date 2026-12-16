import { OwnersModule } from '../owners/owners.module';
import { Module } from '@nestjs/common';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { CommunityModule } from '../community/community.module';
import { RentalsController } from './rentals.controller';
import { RentProofsService } from './rent-proofs.service';
import { RentProofsController } from './rent-proofs.controller';
import { RentService } from './rent.service';
import { InspectionService } from './inspection.service';
import { EsignService } from './esign.service';
import { FairRentService } from './fair-rent.service';
import { ShortlistService } from './shortlist.service';

/** Tenant & owner tools (v4). */
@Module({
  imports: [WhatsAppModule, CommunityModule, OwnersModule],
  controllers: [RentalsController, RentProofsController],
  providers: [RentService, RentProofsService, InspectionService, EsignService, FairRentService, ShortlistService],
})
export class RentalsModule {}
