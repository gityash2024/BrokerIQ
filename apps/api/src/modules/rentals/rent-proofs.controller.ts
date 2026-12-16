import { Body, Controller, Get, Header, Param, Post, Put, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import {
  invoicePaymentProofUploadSchema,
  rentOpeningSchema,
  rentProofAttachSchema,
  rentProofDraftSchema,
  rentProofReviewSchema,
  type RentProofDraft,
  type RentProofReview,
} from '@brokeriq/shared';
import { CurrentUser, Feature, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { renderKyc } from '../../core/media/kyc-render';
import { RentProofsService } from './rent-proofs.service';

@Controller()
@Feature('rent_tracker')
export class RentProofsController {
  constructor(private readonly proofs: RentProofsService) {}

  @Roles('USER')
  @Get('me/rent/:leaseId/bills')
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentUser() user: RequestUser, @Param('leaseId') lease: string) {
    return this.proofs.ledger(user, lease);
  }

  @Roles('USER')
  @Post('me/rent/:leaseId/proofs')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  draft(@CurrentUser() user: RequestUser, @Param('leaseId') lease: string, @Body(new ZodPipe(rentProofDraftSchema)) body: RentProofDraft) {
    return this.proofs.draft(user, lease, body);
  }

  @Roles('USER')
  @Post('me/rent/:leaseId/proofs/:id/upload')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  upload(
    @CurrentUser() user: RequestUser,
    @Param('leaseId') lease: string,
    @Param('id') id: string,
    @Body(new ZodPipe(invoicePaymentProofUploadSchema)) body: z.infer<typeof invoicePaymentProofUploadSchema>,
  ) {
    return this.proofs.upload(user, lease, id, body.contentType);
  }

  @Roles('USER')
  @Put('me/rent/:leaseId/proofs/:id')
  attach(
    @CurrentUser() user: RequestUser,
    @Param('leaseId') lease: string,
    @Param('id') id: string,
    @Body(new ZodPipe(rentProofAttachSchema)) body: z.infer<typeof rentProofAttachSchema>,
  ) {
    return this.proofs.attach(user, lease, id, body.proofMediaId);
  }

  @Roles('BROKER_ADMIN', 'BROKER_AGENT', 'PROPERTY_OWNER')
  @Get(['owner/leases/:leaseId/bills', 'broker/tenancies/:leaseId/rent/bills'])
  @Header('Cache-Control', 'private, no-store')
  ledger(@CurrentUser() user: RequestUser, @Param('leaseId') lease: string) {
    return this.proofs.ledger(user, lease);
  }

  @Roles('BROKER_ADMIN')
  @Put('broker/tenancies/:leaseId/rent/opening')
  opening(@CurrentUser() user: RequestUser, @Param('leaseId') lease: string, @Body(new ZodPipe(rentOpeningSchema)) body: z.infer<typeof rentOpeningSchema>) {
    return this.proofs.opening(user, lease, body.trackingMonth, body.openingPaise);
  }

  @Roles('BROKER_ADMIN', 'PROPERTY_OWNER')
  @Get(['owner/leases/:leaseId/rent/proofs/:id', 'broker/tenancies/:leaseId/rent/proofs/:id'])
  async proof(
    @CurrentUser() user: RequestUser,
    @Param('leaseId') lease: string,
    @Param('id') id: string,
    @Query('page') page: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.proofs.proof(user, lease, id);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(await renderKyc(file, page));
  }

  @Roles('BROKER_ADMIN', 'PROPERTY_OWNER')
  @Post(['owner/leases/:leaseId/rent/proofs/:id/review', 'broker/tenancies/:leaseId/rent/proofs/:id/review'])
  review(
    @CurrentUser() user: RequestUser,
    @Param('leaseId') lease: string,
    @Param('id') id: string,
    @Body(new ZodPipe(rentProofReviewSchema)) body: RentProofReview,
  ) {
    return this.proofs.review(user, lease, id, body);
  }
}
