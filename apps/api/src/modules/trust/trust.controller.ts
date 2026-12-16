import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { phoneSchema } from '@brokeriq/shared';
import { TrustService } from './trust.service';
import { VisitBookingService } from './visit-booking.service';
import { CurrentUser, Public, Roles, type RequestUser, Feature } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AccessService } from '../../core/access/access.service';
import { renderKyc } from '../../core/media/kyc-render';

const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
const slotsSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  start: hhmm,
  end: hhmm,
  slotMinutes: z.number().int(),
  maxPerSlot: z.number().int().min(1).max(10),
});
const bookSchema = z.object({
  at: z.string().datetime(),
  name: z.string().trim().min(2).max(80).optional().nullable(),
  phone: phoneSchema.optional().nullable(),
  note: z.string().max(300).optional().nullable(),
  mode: z.enum(['IN_PERSON', 'VIDEO']).default('IN_PERSON'),
});
const rating = z.number().int().min(1).max(5);
const reviewSchema = z.object({
  societyName: z.string().trim().max(80).optional().nullable(),
  water: rating,
  power: rating,
  safety: rating,
  parking: rating,
  connectivity: rating,
  maintenance: rating,
  pros: z.string().max(800).optional().nullable(),
  cons: z.string().max(800).optional().nullable(),
  isResident: z.boolean().default(true),
  livedYears: z.number().int().min(0).max(60).optional().nullable(),
});
const tokenSchema = z.object({
  amount: z.number().min(100).max(10_000_000),
  mode: z.enum(['UPI', 'CASH', 'BANK', 'OTHER']).default('UPI'),
  ref: z.string().max(80).optional().nullable(),
  notes: z.string().max(300).optional().nullable(),
});
const photoSchema = z.object({
  photos: z
    .array(z.object({ url: z.string().url(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }))
    .min(1)
    .max(12),
});

@ApiTags('trust')
@Controller()
export class TrustController {
  constructor(
    private readonly access: AccessService,
    private readonly trust: TrustService,
    private readonly booking: VisitBookingService,
  ) {}

  // ------------------------------------------------------------------ visit slot booking
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Feature('slot_booking')
  @Get('broker/visit-slots')
  getSlots(@CurrentUser() user: RequestUser) {
    return this.booking.getSettings(user);
  }

  @Roles('BROKER_ADMIN')
  @Feature('slot_booking')
  @Patch('broker/visit-slots')
  saveSlots(@CurrentUser() user: RequestUser, @Body(new ZodPipe(slotsSchema)) body: z.infer<typeof slotsSchema>) {
    return this.booking.saveSettings(user, body);
  }

  @Public()
  @Feature('slot_booking')
  @Get('listings/:id/slots')
  slots(@Param('id') id: string, @Query('days') days?: string) {
    return this.booking.slots(id, Number(days) || 7);
  }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Feature('slot_booking')
  @Post('listings/:id/book-visit')
  book(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(bookSchema)) body: z.infer<typeof bookSchema>) {
    return this.booking.book(user, id, body);
  }

  @Feature('slot_booking')
  @Get('me/visits')
  myVisits(@CurrentUser() user: RequestUser) {
    return this.booking.myVisits(user.id);
  }

  @Feature('video_visits')
  @Get('me/visits/:id/video')
  @Header('Cache-Control', 'private, no-store')
  tenantVideoVisit(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.booking.videoAccess(user.id, id);
  }

  @Public()
  @Feature('video_visits')
  @Get('public/video-visits/:token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  videoInvitation(@Param('token') token: string) {
    return this.booking.videoInvitation(token);
  }

  @Feature('slot_booking')
  @Patch('me/visits/:id/cancel')
  cancelVisit(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.booking.cancelMine(user.id, id);
  }

  // ------------------------------------------------------------------ visit verification (BrokerIQ team)
  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Get('admin/visit-verification')
  queue(@Query('near') near?: string) {
    return this.trust.verificationQueue(near);
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Post('admin/listings/:id/visit-verify')
  verify(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(photoSchema)) body: z.infer<typeof photoSchema>) {
    return this.trust.verifyVisit(user, id, body.photos);
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Delete('admin/listings/:id/visit-verify')
  unverify(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.trust.removeVisitVerification(user, id);
  }

  // ------------------------------------------------------------------ verified tenant
  @Get('me/tenant-profile')
  tenantProfile(@CurrentUser() user: RequestUser) {
    return this.trust.tenantProfile(user.id);
  }

  @Patch('me/tenant-profile')
  updateTenantProfile(
    @CurrentUser() user: RequestUser,
    @Body(new ZodPipe(z.object({ occupation: z.string().max(60).optional().nullable(), employer: z.string().max(80).optional().nullable() }))) body: any,
  ) {
    return this.trust.updateTenantProfile(user.id, body);
  }

  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  @Post('me/work-email')
  workEmail(@CurrentUser() user: RequestUser, @Body(new ZodPipe(z.object({ email: z.string().email() }))) body: { email: string }) {
    return this.trust.requestWorkEmail(user.id, body.email);
  }

  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @Post('me/work-email/verify')
  verifyWorkEmail(@CurrentUser() user: RequestUser, @Body(new ZodPipe(z.object({ code: z.string().regex(/^\d{6}$/) }))) body: { code: string }) {
    return this.trust.verifyWorkEmail(user.id, body.code);
  }

  // ------------------------------------------------------------------ locality / society reviews
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @Feature('locality_reviews')
  @Post('localities/:slug/reviews')
  async review(@CurrentUser() user: RequestUser, @Param('slug') slug: string, @Body(new ZodPipe(reviewSchema)) body: z.infer<typeof reviewSchema>) {
    await this.access.assertAllowed(user, 'review');
    return this.trust.submitReview(user, slug, body);
  }

  @Feature('locality_reviews')
  @Get('localities/:slug/reviews/mine')
  ownReview(@CurrentUser() user: RequestUser, @Param('slug') slug: string, @Query('society') society?: string) {
    return this.trust.ownReview(user.id, slug, society);
  }

  @Throttle({ default: { limit: 8, ttl: 60 * 60_000 } })
  @Feature('locality_reviews')
  @Post('localities/:slug/reviews/:id/report')
  reportReview(
    @CurrentUser() user: RequestUser,
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ reason: z.enum(['SPAM', 'ABUSE', 'FRAUD', 'OTHER']), details: z.string().trim().max(500).optional() })))
    body: { reason: string; details?: string },
  ) {
    return this.trust.reportLocalityReview(user, slug, id, body);
  }

  @Public()
  @Feature('locality_reviews')
  @Get('public/localities/:slug/reviews')
  reviews(@Param('slug') slug: string, @Query('society') society?: string) {
    return this.trust.publicReviews(slug, society);
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Get('admin/locality-reviews')
  adminReviews(
    @Query(new ZodPipe(z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(), reported: z.enum(['true', 'false']).optional() })))
    query: {
      status?: 'PENDING' | 'APPROVED' | 'REJECTED';
      reported?: 'true' | 'false';
    },
  ) {
    return this.trust.adminReviews(query.status, query.reported === 'true');
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Get('admin/locality-reviews/:id/reports')
  localityReviewReports(@Param('id') id: string) {
    return this.trust.localityReviewReports(id);
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Post('admin/locality-reviews/:id/reports/dismiss')
  dismissLocalityReviewReports(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ revision: z.number().int().positive() }))) body: { revision: number },
  ) {
    return this.trust.dismissLocalityReviewReports(user, id, body.revision);
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Patch('admin/locality-reviews/:id')
  moderate(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ status: z.enum(['APPROVED', 'REJECTED']), revision: z.number().int().positive().optional() })))
    body: { status: 'APPROVED' | 'REJECTED'; revision?: number },
  ) {
    return this.trust.moderateReview(user, id, body.status, body.revision);
  }

  // ------------------------------------------------------------------ token record
  @Feature('visit_tokens')
  @Get('listings/:id/token-info')
  tokenInfo(@Param('id') id: string) {
    return this.trust.tokenInfo(id);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Feature('visit_tokens')
  @Post('listings/:id/token')
  claimToken(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(tokenSchema)) body: z.infer<typeof tokenSchema>) {
    return this.trust.claimToken(user, id, body);
  }

  @Feature('visit_tokens')
  @Get('me/tokens')
  myTokens(@CurrentUser() user: RequestUser) {
    return this.trust.myTokens(user.id);
  }

  @Feature('visit_tokens')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('me/tokens/:id/proof/upload')
  tokenProofUpload(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) }))) body: { contentType: string },
  ) {
    return this.trust.tokenProofUpload(user.id, id, body.contentType);
  }

  @Feature('visit_tokens')
  @Patch('me/tokens/:id/proof')
  attachTokenProof(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ proofMediaId: z.string().max(140) }))) body: { proofMediaId: string },
  ) {
    return this.trust.attachTokenProof(user, id, body.proofMediaId);
  }

  @Feature('visit_tokens')
  @Get('me/tokens/:id/proof')
  async payerTokenProof(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query('render') render: string | undefined,
    @Query('page') page: string | undefined,
    @Res() res: Response,
  ) {
    const proof = await this.trust.tokenProof(user, id);
    res.set('Cache-Control', 'private, no-store');
    if (render === 'page') return res.json(await renderKyc(proof, page));
    return this.sendTokenProof(res, proof);
  }

  @Roles('BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT')
  @Feature('visit_tokens')
  @Get('broker/tokens/:id/proof')
  async brokerTokenProof(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query('render') render: string | undefined,
    @Query('page') page: string | undefined,
    @Res() res: Response,
  ) {
    const proof = await this.trust.tokenProof(user, id, true);
    res.set('Cache-Control', 'private, no-store');
    if (render === 'page') return res.json(await renderKyc(proof, page));
    return this.sendTokenProof(res, proof);
  }

  private sendTokenProof(res: Response, file: { body: Buffer; contentType: string }) {
    return res
      .set('Cache-Control', 'private, no-store')
      .set('Content-Security-Policy', "default-src 'none'; sandbox")
      .set('X-Content-Type-Options', 'nosniff')
      .set('Content-Disposition', 'attachment')
      .type(file.contentType)
      .send(file.body);
  }

  @Roles('BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT')
  @Feature('visit_tokens')
  @Get('broker/tokens')
  brokerTokens(@CurrentUser() user: RequestUser) {
    return this.trust.brokerTokens(user);
  }

  @Roles('BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT')
  @Feature('visit_tokens')
  @Patch('broker/tokens/:id')
  markToken(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ status: z.enum(['RECEIVED', 'REFUNDED', 'CANCELLED']), notes: z.string().max(300).optional().nullable() }))) body: any,
  ) {
    return this.trust.markToken(user, id, body.status, body.notes);
  }
}
