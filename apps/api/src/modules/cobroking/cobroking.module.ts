import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { CoBrokingCompletionController } from './cobroking-completion.controller';
import { CoBrokingCompletionService } from './cobroking-completion.service';
import { CoBrokingDispatchController } from './cobroking-dispatch.controller';
import { CoBrokingDispatchService } from './cobroking-dispatch.service';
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
  imports: [WhatsAppModule],
  controllers: [
    CoBrokingCompletionController,
    CoBrokingDispatchController,
    CoBrokingVisitsController,
    CoBrokingShortlistsController,
    CoBrokingPublicShortlistsController,
    CoBrokingController,
    CoBrokingNetworksController,
  ],
  providers: [
    CoBrokingCompletionService,
    CoBrokingDispatchService,
    CoBrokingVisitsService,
    CoBrokingActorService,
    CoBrokingShortlistsService,
    CoBrokingService,
    CoBrokingNetworksService,
  ],
  exports: [CoBrokingService],
})
export class CoBrokingModule {}
