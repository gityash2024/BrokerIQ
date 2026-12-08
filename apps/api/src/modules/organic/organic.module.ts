import { Body, Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import {
  organicDeliveryInput,
  organicKind,
  organicQuery,
  organicSourceInput,
  organicStatus,
  organicTarget,
  type OrganicDeliveryInput,
  type OrganicQuery,
  type OrganicSourceInput,
} from '@brokeriq/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { OrganicDeliveryService } from './organic-delivery.service';
import { OrganicExecutionsService } from './organic-executions.service';
import { OrganicWebSearchService } from './organic-web-search.service';
import { OrganicService } from './organic.service';

const transferInput = z
  .object({
    ids: z.array(z.string().min(1).max(80)).min(1).max(1000).optional(),
    query: organicQuery.optional(),
    targets: z.array(organicTarget).min(1).max(10),
  })
  .refine((input) => Boolean(input.ids) !== Boolean(input.query), 'Choose either records or filtered selection');
const time = organicDeliveryInput.shape.time;
const workflowInput = z
  .object({
    revision: z.number().int().min(0).max(2_000_000_000),
    sourceIds: z.array(z.string().min(1).max(80)).max(100).nullable(),
    useAi: z.boolean(),
    searchWeb: z.boolean().optional(),
  })
  .strict();
const schedule = z
  .object({ enabled: z.boolean(), time, enrichTime: time.optional(), resultsTime: time.optional(), notifyTime: time })
  .refine(
    ({ time, enrichTime, resultsTime, notifyTime }) =>
      (!enrichTime && !resultsTime) || (!!enrichTime && !!resultsTime && time < enrichTime && enrichTime < resultsTime && resultsTime < notifyTime),
    'Set discovery, classification, results and notification in order within the same IST day',
  );

@Roles('SUPER_ADMIN')
@Controller('admin/organic')
class OrganicController {
  constructor(
    private readonly records: OrganicService,
    private readonly delivery: OrganicDeliveryService,
    private readonly executions: OrganicExecutionsService,
  ) {}

  @Get('executions')
  workflowExecutions() {
    return this.executions.snapshot();
  }

  @Get('sector-coverage')
  sectorCoverage(@Query('kind', new ZodPipe(organicKind)) kind: 'SUPPLY' | 'DEMAND') {
    return this.executions.sectorCoverage(kind);
  }

  @Get('firm-intake')
  firmIntake() {
    return this.executions.firmIntake();
  }

  @Get('executions/:id/search-evidence')
  searchEvidence(@Param('id') id: string) {
    return this.executions.searchEvidence(id);
  }

  @Patch('workflows/:kind')
  saveWorkflow(
    @CurrentUser() user: RequestUser,
    @Param('kind', new ZodPipe(organicKind)) kind: 'SUPPLY' | 'DEMAND',
    @Body(new ZodPipe(workflowInput)) input: z.infer<typeof workflowInput>,
  ) {
    return this.records.saveWorkflow(kind, input, user.id);
  }

  @Post('executions/steps/:id/retry')
  retryStep(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.executions.retryJob(id, user.id);
  }

  @Get('records')
  list(@Query(new ZodPipe(organicQuery)) query: OrganicQuery) {
    return this.records.list(query);
  }

  @Get('records/:id')
  detail(@Param('id') id: string) {
    return this.records.detail(id);
  }

  @Patch('records/:id')
  review(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ status: organicStatus }))) input: { status: string }) {
    return this.records.review(id, input.status, user.id);
  }

  @Get('sources')
  sources() {
    return this.records.sources();
  }

  @Post('sources')
  createSource(@CurrentUser() user: RequestUser, @Body(new ZodPipe(organicSourceInput)) input: OrganicSourceInput) {
    return this.records.saveSource(input, user.id);
  }

  @Patch('sources/:id')
  updateSource(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(organicSourceInput)) input: OrganicSourceInput) {
    return this.records.saveSource(input, user.id, id);
  }

  @Post('discover')
  discover(
    @Body(new ZodPipe(z.object({ kind: organicKind, sourceId: z.string().max(80).optional() }))) input: { kind: 'SUPPLY' | 'DEMAND'; sourceId?: string },
  ) {
    return this.records.runNow(input.kind, input.sourceId);
  }

  @Patch('discovery/:kind')
  discovery(
    @CurrentUser() user: RequestUser,
    @Param('kind', new ZodPipe(organicKind)) kind: 'SUPPLY' | 'DEMAND',
    @Body(new ZodPipe(schedule)) input: z.infer<typeof schedule>,
  ) {
    return this.records.updateSettings(kind, input, user.id);
  }

  @Get('targets')
  targets() {
    return this.delivery.targets();
  }

  @Post('transfer/preview')
  async preview(@Body(new ZodPipe(transferInput)) input: z.infer<typeof transferInput>) {
    const ids = await this.records.selectedIds(input.ids, input.query);
    return { ids, firms: await this.delivery.previewTransfer(ids, input.targets) };
  }

  @Post('transfer')
  async transfer(@CurrentUser() user: RequestUser, @Body(new ZodPipe(transferInput)) input: z.infer<typeof transferInput>) {
    return this.delivery.queueTransfer(await this.records.selectedIds(input.ids, input.query), input.targets, user.id);
  }

  @Get('delivery')
  rules() {
    return this.delivery.schedules();
  }

  @Post('delivery/preview')
  deliveryPreview(@Body(new ZodPipe(organicDeliveryInput)) input: OrganicDeliveryInput) {
    return this.delivery.preview(input);
  }

  @Post('delivery')
  deliverySave(@CurrentUser() user: RequestUser, @Body(new ZodPipe(organicDeliveryInput)) input: OrganicDeliveryInput) {
    return this.delivery.save(input, user.id);
  }

  @Post('delivery/runs/:id/retry')
  deliveryRetry(@Param('id') id: string) {
    return this.delivery.retry(id);
  }
}

@Module({ controllers: [OrganicController], providers: [OrganicService, OrganicDeliveryService, OrganicExecutionsService, OrganicWebSearchService] })
export class OrganicModule {}
