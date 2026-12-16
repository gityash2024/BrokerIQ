import { SocialProviderService } from './social-provider.service';
import { BufferConnectionService } from './buffer-connection.service';
import { SocialConnectionController } from './social-connection.controller';
import { SocialPublishingController } from './social-publishing.controller';
import { SocialPublishingService } from './social-publishing.service';
import { SocialActorService } from './social-actor.service';
import { SocialSourceService } from './social-source.service';
import { MetricoolProviderService } from './metricool-provider.service';
import { LeadsModule } from '../leads/leads.module';
import { OwnersModule } from '../owners/owners.module';
import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module';
import { MediaModule } from '../media/media.module';
import { GrowthController } from './growth.controller';
import { BrokerCardController, CardController } from './card.controller';
import { SocialService } from './social.service';
import { ComparisonService } from './comparison.service';
import { ReportsService } from './reports.service';
import { OwnerReportService } from './owner-report.service';

/** Broker growth tools (v4): visiting card, photo branding settings, social auto-post, comparison PDF, reports, owner reports. */
@Module({
  imports: [ListingsModule, MediaModule, OwnersModule, LeadsModule],
  controllers: [SocialConnectionController, SocialPublishingController, GrowthController, CardController, BrokerCardController],
  providers: [
    SocialProviderService,
    BufferConnectionService,
    SocialPublishingService,
    SocialActorService,
    SocialSourceService,
    MetricoolProviderService,
    SocialService,
    ComparisonService,
    ReportsService,
    OwnerReportService,
  ],
})
export class GrowthModule {}
