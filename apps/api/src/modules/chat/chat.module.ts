import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { LeadsModule } from '../leads/leads.module';
import { InboxFoldersModule } from '../inbox-folders/inbox-folders.module';
@Module({ imports: [LeadsModule, InboxFoldersModule], controllers: [ChatController] })
export class ChatModule {}
