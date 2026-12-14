import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { ApiTags } from '@nestjs/swagger';
import {
  socialBrandUpdateSchema,
  socialDraftSchema,
  socialGrantSchema,
  socialRevisionSchema,
  type SocialDraftInput,
  type SocialGrantInput,
} from '@brokeriq/shared';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { SocialPublishingService } from './social-publishing.service';
@ApiTags('social-publishing')
@Roles('BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT')
@Feature('social_autopost')
@Controller('broker/social')
export class SocialPublishingController {
  constructor(private readonly social: SocialPublishingService) {}
  @Get('brands') brands(@CurrentUser() u: RequestUser) {
    return this.social.brands(u);
  }
  @Post('brands/verify') verify(
    @CurrentUser() u: RequestUser,
    @Body(new ZodPipe(z.object({ provider: z.enum(['buffer', 'metricool']).default('buffer') }))) b: { provider: 'buffer' | 'metricool' },
  ) {
    return this.social.discover(u, b.provider);
  }
  @Put('brands/:id') brand(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(socialBrandUpdateSchema)) b: { expectedRevision: number; enabled: boolean },
  ) {
    return this.social.setBrand(u, id, b.expectedRevision, b.enabled);
  }
  @Get('brands/:id/grants') grants(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.social.grants(u, id);
  }
  @Put('brands/:id/grants') grant(@CurrentUser() u: RequestUser, @Param('id') id: string, @Body(new ZodPipe(socialGrantSchema)) b: SocialGrantInput) {
    return this.social.grant(u, id, b);
  }
  @Get('properties') properties(@CurrentUser() u: RequestUser, @Query('q') q?: string) {
    return this.social.properties(u, (q ?? '').slice(0, 100));
  }
  @Get('properties/:id') property(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.social.property(u, id);
  }
  @Get('posts') list(@CurrentUser() u: RequestUser) {
    return this.social.list(u);
  }
  @Get('posts/:id') get(@CurrentUser() u: RequestUser, @Param('id') id: string) {
    return this.social.get(u, id);
  }
  @Post('posts') create(@CurrentUser() u: RequestUser, @Body(new ZodPipe(socialDraftSchema)) b: SocialDraftInput) {
    return this.social.save(u, b);
  }
  @Put('posts/:id') edit(@CurrentUser() u: RequestUser, @Param('id') id: string, @Body(new ZodPipe(socialDraftSchema)) b: SocialDraftInput) {
    return this.social.save(u, b, id);
  }
  @Post('posts/:id/submit') submit(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(socialRevisionSchema)) b: { expectedRevision: number },
  ) {
    return this.social.transition(u, id, b.expectedRevision, 'submit');
  }
  @Post('posts/:id/approve') approve(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(socialRevisionSchema)) b: { expectedRevision: number },
  ) {
    return this.social.transition(u, id, b.expectedRevision, 'approve');
  }
  @Post('posts/:id/queue') queue(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(socialRevisionSchema)) b: { expectedRevision: number },
  ) {
    return this.social.transition(u, id, b.expectedRevision, 'queue');
  }
  @Post('posts/:id/cancel') cancel(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(socialRevisionSchema)) b: { expectedRevision: number },
  ) {
    return this.social.transition(u, id, b.expectedRevision, 'cancel');
  }
  @Post('posts/:id/refresh') refresh(
    @CurrentUser() u: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(socialRevisionSchema)) b: { expectedRevision: number },
  ) {
    return this.social.refresh(u, id, b.expectedRevision);
  }
}
