import { Module } from '@nestjs/common';
import { OrganizationsController } from './organizations.controller';
import { AuthModule } from '../auth/auth.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { KycWorkflowController } from './kyc-workflow.controller';
import { KycWorkflowService } from './kyc-workflow.service';

@Module({ imports: [AuthModule, WhatsAppModule], controllers: [OrganizationsController, KycWorkflowController], providers: [KycWorkflowService] })
export class OrganizationsModule {}
