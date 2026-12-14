import { CoBrokingVisitsController } from './cobroking-visits.controller';
import { CoBrokingVisitsService } from './cobroking-visits.service';
import { CoBrokingActorService } from './cobroking-actor.service';
import { CoBrokingShortlistsService } from './cobroking-shortlists.service';
import { CoBrokingShortlistsController, CoBrokingPublicShortlistsController } from './cobroking-shortlists.controller';
import { Module } from '@nestjs/common';
import { CoBrokingController } from './cobroking.controller';
import { CoBrokingService } from './cobroking.service';
import { CoBrokingNetworksService } from './cobroking-networks.service';
import { CoBrokingNetworksController } from './cobroking-networks.controller';

@Module({
  controllers: [
    CoBrokingVisitsController,
    CoBrokingShortlistsController,
    CoBrokingPublicShortlistsController,
    CoBrokingController,
    CoBrokingNetworksController,
  ],
  providers: [CoBrokingVisitsService, CoBrokingActorService, CoBrokingShortlistsService, CoBrokingService, CoBrokingNetworksService],
  exports: [CoBrokingService],
})
export class CoBrokingModule {}
