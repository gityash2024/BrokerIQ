import { BadRequestException, Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  inventoryInputSchema,
  propertyGradeSchema,
  createInventoryFolderSchema,
  inventoryUnitBatchSchema,
  inventoryUnitAppendSchema,
  type InventoryUnitAppend,
  inventoryFilterSchema,
  inventoryBulkPreview,
  inventoryBulkApply,
  type InventoryBulkPreviewInput,
  type InventoryBulkApplyInput,
  availabilitySchema,
  inventoryPublishSchema,
  surveyPhotoInputSchema,
  surveyPhoneInputSchema,
  surveyUnitsInputSchema,
  surveyCallInputSchema,
  surveyPropertyLookupSchema,
  surveyReopenInputSchema,
  type SurveyUnitsInput,
  type InventoryUnitBatch,
  type SurveyCallInput,
  type SurveyPhoneInput,
  type InventoryPublishInput,
  type SurveyPhotoInput,
  type SurveyPropertyLookup,
  type SurveyReopenInput,
  inventoryAccessGrantSchema,
  inventoryAccessCapabilitiesSchema,
  inventoryAccessReviewSchema,
  inventorySectorAccessPreviewSchema,
  inventorySectorAccessGrantSchema,
  inventorySectorAccessChangeSchema,
  type InventorySectorAccessScope,
  type InventorySectorAccessChange,
  type InventoryAccessGrant,
  type InventoryAccessReview,
  type InventorySectorAccessGrant,
} from '@brokeriq/shared';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { requireOrg } from '../../common/utils';
import { InventoryAccessService } from './inventory-access.service';
import { InventoryService } from './inventory.service';
import type { CreateInventoryItemDto, InventoryFilterQuery, UpdateInventoryItemDto } from './inventory.dto';

@ApiTags('inventory')
@Roles('SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly prisma: PrismaService,
    private readonly access: InventoryAccessService,
  ) {}
  @Roles('BROKER_ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @Get('assignees')
  async assignees(@CurrentUser() user: RequestUser) {
    const members = await this.prisma.user.findMany({
      where: { organizationId: requireOrg(user), deletedAt: null, status: 'ACTIVE', role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] } },
      select: { id: true, name: true, role: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return { members };
  }
  @Header('Cache-Control', 'private, no-store')
  @Get()
  findAll(@Query(new ZodPipe(inventoryFilterSchema)) query: InventoryFilterQuery, @CurrentUser() user: RequestUser) {
    return this.inventory.findAll(query, user);
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Header('Cache-Control', 'private, no-store')
  @Get('sharing-context')
  sharingContext(
    @Query(
      new ZodPipe(
        z.object({
          conversationId: z.string().min(1).max(100),
          ids: z
            .string()
            .min(1)
            .max(12000)
            .transform((value) => [...new Set(value.split(',').filter(Boolean))])
            .refine((ids) => ids.length > 0 && ids.length <= 100 && ids.every((id) => /^[A-Za-z0-9_-]{1,100}$/.test(id)), 'Select up to 100 properties'),
        }),
      ),
    )
    query: { conversationId: string; ids: string[] },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.sharingContext(query.conversationId, query.ids, user);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('export')
  async exportCsv(
    @Query(new ZodPipe(inventoryFilterSchema.extend({ ids: z.string().max(200000).optional() }))) q: InventoryFilterQuery & { ids?: string },
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const ids = q.ids === undefined ? undefined : q.ids.split(',').filter(Boolean);
    if (ids && (ids.length === 0 || ids.length > 2000)) throw new BadRequestException('Select between 1 and 2,000 records');
    const csv = await this.inventory.exportCsv(q, user, ids);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="brokeriq-inventory.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(csv);
  }
  @Roles('SUPER_ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @Get('hierarchy/:kind')
  hierarchy(
    @Param('kind', new ZodPipe(z.enum(['organizations', 'members']))) kind: 'organizations' | 'members',
    @Query(
      new ZodPipe(
        z.object({
          search: z.string().max(200).optional(),
          organizationId: z.string().min(1).max(100).optional(),
          page: z.coerce.number().int().positive().default(1),
        }),
      ),
    )
    q: { search?: string; organizationId?: string; page: number },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.hierarchy(kind, q, user);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('folders')
  getFolders(@Query(new ZodPipe(inventoryFilterSchema)) query: InventoryFilterQuery, @CurrentUser() user: RequestUser) {
    return this.inventory.getFolders(query, user);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('folder-definitions')
  folderDefinitions(@CurrentUser() user: RequestUser) {
    return this.inventory.folderDefinitions(user);
  }
  @Post('folder-definitions')
  createFolder(@Body(new ZodPipe(createInventoryFolderSchema)) input: z.infer<typeof createInventoryFolderSchema>, @CurrentUser() user: RequestUser) {
    return this.inventory.createFolder(input, user);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('stats')
  getStats(@Query('organizationId') orgId: string, @CurrentUser() user: RequestUser) {
    return this.inventory.getStats(user, orgId);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('sectors')
  getSectors(@Query('organizationId') orgId: string, @Query('folderMode') folderMode: string, @CurrentUser() user: RequestUser) {
    return this.inventory.getSectors(user, orgId, folderMode === 'SURVEY');
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Header('Cache-Control', 'private, no-store')
  @Get('survey-property-matches')
  async surveyPropertyMatches(@Query(new ZodPipe(surveyPropertyLookupSchema)) input: SurveyPropertyLookup, @CurrentUser() user: RequestUser) {
    const result = await this.inventory.surveyPropertyMatches(input, user);
    return input.includeRestrictedNotice === 'true' ? result : result.items;
  }
  @Header('Cache-Control', 'private, no-store')
  @Get(':id/access')
  detailAccess(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.access.requests(id, user);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('access/capabilities')
  sharingCapabilities() {
    return inventoryAccessCapabilitiesSchema.parse({ version: 1, accessModes: ['FULL', 'HALF'], sectorMode: 'FULL', halfMediaReview: true });
  }

  @Roles('BROKER_ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @Get('access/sector-preview')
  sectorAccessPreview(
    @Query(new ZodPipe(inventorySectorAccessPreviewSchema)) input: { sector: string; scope: InventorySectorAccessScope; durationHours: number },
    @CurrentUser() user: RequestUser,
  ) {
    return this.access.sectorPreview(input.sector, user, input.scope, input.durationHours);
  }

  @Roles('BROKER_ADMIN')
  @Post('access/sector-grant')
  grantSectorAccess(@Body(new ZodPipe(inventorySectorAccessGrantSchema)) input: InventorySectorAccessGrant, @CurrentUser() user: RequestUser) {
    return this.access.grantSector(input, user);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('access/sector-delegations')
  sectorDelegations(@CurrentUser() user: RequestUser, @Query('sector') sector?: string) {
    return this.access.sectorDelegations(user, sector);
  }

  @Roles('BROKER_ADMIN')
  @Post('access/sector-delegations/:id/review')
  reviewSectorDelegation(
    @Param('id') id: string,
    @Body(new ZodPipe(inventorySectorAccessChangeSchema)) input: InventorySectorAccessChange,
    @CurrentUser() user: RequestUser,
  ) {
    return this.access.changeSectorDelegation(id, input, user);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/access/agents')
  detailAccessAgents(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.access.agents(id, user);
  }

  @Post(':id/access/grant')
  grantDetailAccess(@Param('id') id: string, @CurrentUser() user: RequestUser, @Body(new ZodPipe(inventoryAccessGrantSchema)) body: InventoryAccessGrant) {
    return this.access.grant(id, body.agentIds, user, body);
  }

  @Post(':id/access/request')
  requestDetailAccess(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.access.request(id, user);
  }

  @Post(':id/access/:agentId/review')
  reviewDetailAccess(
    @Param('id') id: string,
    @Param('agentId') agentId: string,
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(inventoryAccessReviewSchema)) body: InventoryAccessReview,
  ) {
    return this.access.review(id, agentId, body, user);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.inventory.get(id, user);
  }
  @Post() create(@Body(new ZodPipe(inventoryInputSchema)) dto: CreateInventoryItemDto, @CurrentUser() user: RequestUser) {
    return this.inventory.create(dto, user);
  }
  @Post('units')
  createUnits(@Body(new ZodPipe(inventoryUnitBatchSchema)) dto: InventoryUnitBatch, @CurrentUser() user: RequestUser) {
    return this.inventory.createUnits(dto, user);
  }
  @Post(':id/units')
  appendUnits(@Param('id') id: string, @Body(new ZodPipe(inventoryUnitAppendSchema)) dto: InventoryUnitAppend, @CurrentUser() user: RequestUser) {
    return this.inventory.appendUnits(id, dto, user);
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('survey-photo')
  surveyPhoto(@Body(new ZodPipe(surveyPhotoInputSchema)) dto: SurveyPhotoInput, @CurrentUser() user: RequestUser) {
    return this.inventory.createSurveyPhoto(dto, user);
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('survey-phone')
  surveyPhone(@Body(new ZodPipe(surveyPhoneInputSchema)) dto: SurveyPhoneInput, @CurrentUser() user: RequestUser) {
    return this.inventory.createSurveyPhone(dto, user);
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('survey-units')
  surveyUnits(@Body(new ZodPipe(surveyUnitsInputSchema)) dto: SurveyUnitsInput, @CurrentUser() user: RequestUser) {
    return this.inventory.createSurveyUnits(dto, user);
  }
  @Roles('SUPER_ADMIN', 'BROKER_ADMIN')
  @Patch(':id/grade')
  updateGrade(
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ grade: propertyGradeSchema.nullable(), expectedRevision: z.number().int().nonnegative() }).strict()))
    body: { grade: string | null; expectedRevision: number },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.update(
      id,
      {
        details: { propertyGrade: body.grade },
        ...(body.grade === null ? { gradeClearConfirmed: true as const } : {}),
        expectedRevision: body.expectedRevision,
      },
      user,
    );
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Patch(':id/survey-call')
  surveyCall(@Param('id') id: string, @Body(new ZodPipe(surveyCallInputSchema)) dto: SurveyCallInput, @CurrentUser() user: RequestUser) {
    return this.inventory.recordSurveyNoAnswer(id, dto, user);
  }
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Patch(':id/reopen-survey')
  reopenSurvey(@Param('id') id: string, @Body(new ZodPipe(surveyReopenInputSchema)) input: SurveyReopenInput, @CurrentUser() user: RequestUser) {
    return this.inventory.reopenSurvey(id, input, user);
  }
  @Post('bulk/preview')
  previewBulk(@Body(new ZodPipe(inventoryBulkPreview)) input: InventoryBulkPreviewInput, @CurrentUser() user: RequestUser) {
    return this.inventory.previewBulk(input, user);
  }

  @Patch('bulk/apply')
  applyBulk(@Body(new ZodPipe(inventoryBulkApply)) input: InventoryBulkApplyInput, @CurrentUser() user: RequestUser) {
    return this.inventory.applyBulk(input, user);
  }

  @Patch('bulk/update') bulkUpdate(
    @Body(
      new ZodPipe(
        z.object({
          ids: z.array(z.string().min(1)).min(1).max(2000),
          data: z
            .object({ status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE', 'RENTED']).optional(), availability: availabilitySchema.optional() })
            .refine((d) => d.status || d.availability, 'Select a change'),
        }),
      ),
    )
    body: { ids: string[]; data: UpdateInventoryItemDto },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.bulkUpdate(body.ids, body.data, user);
  }
  @Patch(':id') update(@Param('id') id: string, @Body(new ZodPipe(inventoryInputSchema)) dto: UpdateInventoryItemDto, @CurrentUser() user: RequestUser) {
    return this.inventory.update(id, dto, user);
  }
  @Patch(':id/photos') addPhoto(
    @Param('id') id: string,
    @Body(
      new ZodPipe(
        z.union([
          z.object({ url: inventoryInputSchema.shape.photoUrls.unwrap().element }),
          z.object({ urls: inventoryInputSchema.shape.photoUrls.unwrap().min(1) }),
        ]),
      ),
    )
    body: { url: string } | { urls: string[] },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.addPhotos(id, 'urls' in body ? body.urls : [body.url], user);
  }
  @Roles('SUPER_ADMIN', 'BROKER_ADMIN')
  @Patch(':id/agent-cover-photo')
  setAgentCoverPhoto(
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ url: inventoryInputSchema.shape.photoUrls.unwrap().element.nullable(), expectedRevision: z.number().int().positive() })))
    body: { url: string | null; expectedRevision: number },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.setAgentCoverPhoto(id, body, user);
  }
  @Delete(':id') delete(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.inventory.delete(id, user);
  }
  @Roles('SUPER_ADMIN', 'BROKER_ADMIN')
  @Post(':id/restore')
  restore(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.inventory.restore(id, user);
  }
  @Post(':id/publish') publish(
    @Param('id') id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(inventoryPublishSchema)) body: InventoryPublishInput,
  ) {
    return this.inventory.publishToListing(id, body, user);
  }
  @Post(':id/publication/review') reviewPublication(
    @Param('id') id: string,
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(z.object({ action: z.enum(['approve', 'reject']), reason: z.string().trim().max(500).optional(), expectedUpdatedAt: z.string().datetime() })),
    )
    body: { action: 'approve' | 'reject'; reason?: string; expectedUpdatedAt: string },
  ) {
    return this.inventory.reviewPublication(id, body, user);
  }
  @Post(':id/publication/withdraw') withdrawPublication(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.inventory.withdrawPublication(id, user);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('publications/queue')
  publicationQueue(
    @CurrentUser() user: RequestUser,
    @Query(new ZodPipe(z.object({ page: z.coerce.number().int().positive().default(1) }))) query: { page: number },
  ) {
    return this.inventory.publicationQueue(user, query.page);
  }
  @Post('publications/:id/review') reviewListingPublication(
    @Param('id') id: string,
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(z.object({ action: z.enum(['approve', 'reject']), reason: z.string().trim().max(500).optional(), expectedUpdatedAt: z.string().datetime() })),
    )
    body: { action: 'approve' | 'reject'; reason?: string; expectedUpdatedAt: string },
  ) {
    return this.inventory.reviewListingPublication(id, body, user);
  }
  @Post('bulk') bulk(
    @Body(new ZodPipe(z.object({ items: z.array(inventoryInputSchema).min(1).max(500) }))) body: { items: CreateInventoryItemDto[] },
    @CurrentUser() user: RequestUser,
  ) {
    return this.inventory.bulkCreate(body.items, user);
  }
}
