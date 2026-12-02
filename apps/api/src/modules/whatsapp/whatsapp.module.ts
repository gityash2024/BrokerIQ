import { Module } from '@nestjs/common';
import { WhatsAppController } from './whatsapp.controller';
import { WhatsAppBroadcastController } from './whatsapp-broadcast.controller';
import { WhatsAppBroadcastService } from './whatsapp-broadcast.service';
import { WhatsAppService } from './whatsapp.service';
import { LeadsModule } from '../leads/leads.module';
import { InboxFoldersModule } from '../inbox-folders/inbox-folders.module';

@Module({
  imports: [LeadsModule, InboxFoldersModule],
  controllers: [WhatsAppController, WhatsAppBroadcastController],
  providers: [WhatsAppService, WhatsAppBroadcastService],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
