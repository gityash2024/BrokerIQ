import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CryptoService } from './settings/crypto.service';
import { FirmWorkflowService } from './settings/firm-workflow.service';
import { SettingsService } from './settings/settings.service';
import { AuditService } from './audit/audit.service';
import { JobsService } from './jobs/jobs.service';
import { ZohoMailService } from './mail/zoho-mail.service';
import { MailService } from './mail/mail.service';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { NotificationsService } from './notifications/notifications.service';
import { NotificationImageService } from './notifications/notification-image.service';
import { NotificationImageController } from './notifications/notification-image.controller';
import { WebPushService } from './notifications/web-push.service';
import { AiService } from './ai/ai.service';
import { MediaService } from './media/media.service';
import { PropertyPhotoService } from './media/property-photo.service';
import { LocalStorageService } from './media/local-storage.service';
import { KycService } from './media/kyc.service';
import { EventsService } from './events/events.service';
import { UsageService } from './usage/usage.service';
import { SubscriptionAccessService } from './usage/subscription-access.service';
import { FeaturesService } from './features/features.service';
import { ModulesService } from './features/modules.service';
import { MonitoringService } from './monitoring/monitoring.service';
import { AccessService } from './access/access.service';
import { env } from '../config/env';

const services = [
  CryptoService,
  SettingsService,
  FirmWorkflowService,
  AuditService,
  JobsService,
  MailService,
  ZohoMailService,
  RealtimeGateway,
  NotificationsService,
  NotificationImageService,
  WebPushService,
  AiService,
  LocalStorageService,
  MediaService,
  PropertyPhotoService,
  KycService,
  EventsService,
  UsageService,
  SubscriptionAccessService,
  FeaturesService,
  ModulesService,
  MonitoringService,
  AccessService,
];

@Global()
@Module({
  imports: [JwtModule.register({ global: true, secret: env().JWT_ACCESS_SECRET, signOptions: { expiresIn: env().JWT_ACCESS_TTL as any } })],
  controllers: [NotificationImageController],
  providers: services,
  exports: services,
})
export class CoreModule {}
