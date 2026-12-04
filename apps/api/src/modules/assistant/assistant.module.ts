import { Module } from '@nestjs/common';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { InboxAssistService } from './inbox-assist.service';

@Module({ controllers: [AssistantController], providers: [AssistantService, InboxAssistService] })
export class AssistantModule {}
