import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { WaBotService } from './wabot.service';
import { WaBotController } from './wabot.controller';

@Module({ imports: [ListingsModule, WhatsAppModule], controllers: [WaBotController], providers: [WaBotService], exports: [WaBotService] })
export class WaBotModule {}
