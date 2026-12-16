import { Module } from '@nestjs/common';
import { CommunityController } from './community.controller';
import { FlatmatesService } from './flatmates.service';
import { MoveInServicesService } from './move-in-services.service';
import { CommunityService } from './community.service';

@Module({
  controllers: [CommunityController],
  providers: [CommunityService, FlatmatesService, MoveInServicesService],
  exports: [CommunityService, MoveInServicesService],
})
export class CommunityModule {}
