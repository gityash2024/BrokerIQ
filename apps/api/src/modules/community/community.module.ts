import { Module } from '@nestjs/common';
import { CommunityController } from './community.controller';
import { FlatmatesService } from './flatmates.service';
import { MoveInServicesService } from './move-in-services.service';
import { CommunityService } from './community.service';
import { AgreementDigitalService } from '../rentals/agreement-digital.service';

@Module({
  controllers: [CommunityController],
  providers: [CommunityService, FlatmatesService, MoveInServicesService, AgreementDigitalService],
  exports: [CommunityService, MoveInServicesService, AgreementDigitalService],
})
export class CommunityModule {}
