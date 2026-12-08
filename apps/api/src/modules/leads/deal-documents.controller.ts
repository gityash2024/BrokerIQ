import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { dealDocumentCreateSchema, dealDocumentUploadSchema } from '@brokeriq/shared';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { renderKyc } from '../../core/media/kyc-render';
import { DealDocumentsService } from './deal-documents.service';

const options = z.object({
  search: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
const history = z.object({ cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) });
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Controller('deals')
export class DealDocumentsController {
  constructor(private readonly service: DealDocumentsService) {}
  @Get('property-options')
  propertyOptions(@CurrentUser() user: RequestUser, @Query(new ZodPipe(options)) query: z.infer<typeof options>) {
    return this.service.propertyOptions(user, query.search, query.page, query.pageSize);
  }
  @Get(':id/documents')
  list(@CurrentUser() user: RequestUser, @Param('id') id: string, @Query(new ZodPipe(history)) query: z.infer<typeof history>) {
    return this.service.list(user, id, query.cursor, query.limit);
  }
  @Post(':id/documents/upload')
  upload(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(dealDocumentUploadSchema)) body: z.infer<typeof dealDocumentUploadSchema>,
  ) {
    return this.service.upload(user, id, body.contentType);
  }
  @Post(':id/documents')
  create(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(dealDocumentCreateSchema)) body: z.infer<typeof dealDocumentCreateSchema>,
  ) {
    return this.service.create(user, id, body);
  }
  @Get(':id/documents/:documentId/preview')
  async preview(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Query('render') render: string | undefined,
    @Query('page') page: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.service.preview(user, id, documentId);
    response.setHeader('Cache-Control', 'private, no-store');
    if (render === 'page') return response.json(await renderKyc(file, page));
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Length', file.body.length);
    response.setHeader('Content-Disposition', 'inline');
    response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return response.end(file.body);
  }
}
