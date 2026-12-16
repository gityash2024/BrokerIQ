import { Module } from '@nestjs/common';
import { OwnersController } from './owners.controller';
import { OwnersService } from './owners.service';
import { LeaseOperationsController } from './lease-operations.controller';
import { LeaseOperationsService } from './lease-operations.service';

@Module({
  controllers: [OwnersController, LeaseOperationsController],
  providers: [OwnersService, LeaseOperationsService],
  exports: [OwnersService, LeaseOperationsService],
})
export class OwnersModule {}
