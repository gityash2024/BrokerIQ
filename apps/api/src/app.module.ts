import { MessagingModule } from './modules/messaging/messaging.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { FeatureGuard } from './common/guards/feature.guard';
import { PlanGuard } from './common/guards/plan.guard';
import { ModuleGuard } from './common/guards/module.guard';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.service';
import { CoreModule } from './core/core.module';
import { JwtAuthGuard, RolesGuard } from './common/guards/auth.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AuthModule } from './modules/auth/auth.module';
import { MeModule } from './modules/me/me.module';
import { HealthModule } from './modules/health/health.module';
import { ListingsModule } from './modules/listings/listings.module';
import { LeadsModule } from './modules/leads/leads.module';
import { EnquiriesModule } from './modules/enquiries/enquiries.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PublicModule } from './modules/public/public.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { AdminModule } from './modules/admin/admin.module';
import { WhatsAppModule } from './modules/whatsapp/whatsapp.module';
import { ConnectorsModule } from './modules/connectors/connectors.module';
import { AutomationModule } from './modules/automation/automation.module';
import { BillingModule } from './modules/billing/billing.module';
import { InsightsModule } from './modules/insights/insights.module';
import { AiModule } from './modules/ai/ai.module';
import { ChatModule } from './modules/chat/chat.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { MediaModule } from './modules/media/media.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { AssistantModule } from './modules/assistant/assistant.module';
import { CoBrokingModule } from './modules/cobroking/cobroking.module';
import { RequirementsModule } from './modules/requirements/requirements.module';
import { OwnersModule } from './modules/owners/owners.module';
import { CallsModule } from './modules/calls/calls.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { TrustModule } from './modules/trust/trust.module';
import { CommunityModule } from './modules/community/community.module';
import { WaBotModule } from './modules/wabot/wabot.module';
import { CampaignsModule } from './modules/campaigns/campaigns.module';
import { GrowthModule } from './modules/growth/growth.module';
import { RentalsModule } from './modules/rentals/rentals.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { DirectoryModule } from './modules/directory/directory.module';
import { ImportsModule } from './modules/imports/imports.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OrganicModule } from './modules/organic/organic.module';
import { ConnectModule } from './modules/connect/connect.module';
import { TimeLoggingModule } from './modules/time-logging/time-logging.module';
import { isInternalCall } from './common/internal';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }], skipIf: (ctx) => isInternalCall(ctx.switchToHttp().getRequest()) }),
    PrismaModule,
    CoreModule,
    DashboardModule,
    AuthModule,
    MeModule,
    HealthModule,
    ListingsModule,
    LeadsModule,
    EnquiriesModule,
    OrganizationsModule,
    PublicModule,
    IntegrationsModule,
    AdminModule,
    WhatsAppModule,
    MessagingModule,
    ConnectorsModule,
    AutomationModule,
    BillingModule,
    InsightsModule,
    AiModule,
    ChatModule,
    MaintenanceModule,
    FeedbackModule,
    MediaModule,
    PrivacyModule,
    AssistantModule,
    CoBrokingModule,
    RequirementsModule,
    OwnersModule,
    CallsModule,
    InvoicesModule,
    TrustModule,
    CommunityModule,
    WaBotModule,
    CampaignsModule,
    GrowthModule,
    RentalsModule,
    ProjectsModule,
    ReferralsModule,
    InventoryModule,
    ImportsModule,
    OrganicModule,
    ConnectModule,
    DirectoryModule,
    TimeLoggingModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ModuleGuard },
    { provide: APP_GUARD, useClass: FeatureGuard },
    { provide: APP_GUARD, useClass: PlanGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
