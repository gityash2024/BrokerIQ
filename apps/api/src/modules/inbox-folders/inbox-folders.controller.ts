import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { inboxFolderAssignmentsSchema, inboxFolderInputSchema, inboxFolderMoveSchema, inboxFolderQuerySchema, inboxFolderUpdateSchema } from '@brokeriq/shared';
import { CurrentUser, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { InboxFoldersService } from './inbox-folders.service';

/** Both entry points use the exact same private records; each retains its existing module gate. */
@Controller(['messaging/folders', 'chat/folders'])
export class InboxFoldersController {
  constructor(private readonly folders: InboxFoldersService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: RequestUser, @Query(new ZodPipe(inboxFolderQuerySchema)) query: z.infer<typeof inboxFolderQuerySchema>) {
    return this.folders.list(actor, query.scope, query.channel);
  }
  @Post() create(@CurrentUser() actor: RequestUser, @Body(new ZodPipe(inboxFolderInputSchema)) body: z.infer<typeof inboxFolderInputSchema>) {
    return this.folders.create(actor, body);
  }
  @Patch(':id') update(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(inboxFolderUpdateSchema)) body: z.infer<typeof inboxFolderUpdateSchema>,
  ) {
    return this.folders.update(actor, id, body);
  }
  @Delete(':id') archive(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ revision: z.number().int().positive() }))) body: { revision: number },
  ) {
    return this.folders.archive(actor, id, body.revision);
  }
  @Post('assignments') assignments(
    @CurrentUser() actor: RequestUser,
    @Body(new ZodPipe(inboxFolderAssignmentsSchema)) body: z.infer<typeof inboxFolderAssignmentsSchema>,
  ) {
    return this.folders.assignments(actor, body.scope, body.conversationIds);
  }
  @Post('move') move(@CurrentUser() actor: RequestUser, @Body(new ZodPipe(inboxFolderMoveSchema)) body: z.infer<typeof inboxFolderMoveSchema>) {
    return this.folders.move(actor, body);
  }
}
