import { Module } from '@nestjs/common';
import { CoBrokingController } from './cobroking.controller';
import { CoBrokingService } from './cobroking.service';
import { CoBrokingNetworksService } from './cobroking-networks.service';
import { CoBrokingNetworksController } from './cobroking-networks.controller';

@Module({
  controllers: [CoBrokingController, CoBrokingNetworksController],
  providers: [CoBrokingService, CoBrokingNetworksService],
  exports: [CoBrokingService],
})
export class CoBrokingModule {}
