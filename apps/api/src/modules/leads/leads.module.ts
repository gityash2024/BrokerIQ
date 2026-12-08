import { InventoryModule } from '../inventory/inventory.module';
import { DealDocumentsController } from './deal-documents.controller';
import { DealDocumentsService } from './deal-documents.service';
import { VisitsService } from './visits.service';
import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller';
import { TasksController } from './tasks.controller';
import { LeadsService } from './leads.service';
import { LeadScoringService } from './lead-scoring.service';

@Module({
  imports: [InventoryModule],
  controllers: [DealDocumentsController, LeadsController, TasksController],
  providers: [LeadsService, LeadScoringService, VisitsService, DealDocumentsService],
  exports: [LeadsService, LeadScoringService, DealDocumentsService],
})
export class LeadsModule {}
