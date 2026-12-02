import { Module } from '@nestjs/common';
import { InboxFoldersController } from './inbox-folders.controller';
import { InboxFoldersService } from './inbox-folders.service';
@Module({ controllers: [InboxFoldersController], providers: [InboxFoldersService], exports: [InboxFoldersService] })
export class InboxFoldersModule {}
