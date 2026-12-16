import { Module } from '@nestjs/common';
import { CommunityController } from './community.controller';
import { FlatmatesService } from './flatmates.service';
import { CommunityService } from './community.service';

@Module({ controllers: [CommunityController], providers: [CommunityService, FlatmatesService], exports: [CommunityService] })
export class CommunityModule {}
