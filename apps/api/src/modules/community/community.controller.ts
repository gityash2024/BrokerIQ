import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { env } from '../../config/env';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import {
  flatmateProfileSchema,
  flatmateReportSchema,
  phoneSchema,
  rentAgreementSchema,
  serviceCustomerActionSchema,
  serviceStaffActionSchema,
  type ServiceCustomerAction,
  type ServiceStaffAction,
  type RentAgreementInput,
  type FlatmateProfileInput,
  type FlatmateReportInput,
  type FlatmateResponse,
} from '@brokeriq/shared';
import { FlatmatesService } from './flatmates.service';
import { MoveInServicesService } from './move-in-services.service';
import { CommunityService } from './community.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser, Public, Roles, type RequestUser, Feature } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';

const partnerSchema = z.object({
  category: z.enum(['PACKERS', 'FURNITURE', 'BROADBAND', 'CLEANING', 'PAINTING', 'OTHER']),
  name: z.string().trim().min(2).max(80),
  logoUrl: z.string().url().optional().nullable().or(z.literal('')),
  description: z.string().max(400).optional().nullable(),
  offer: z.string().max(120).optional().nullable(),
  phone: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  website: z.string().url().optional().nullable().or(z.literal('')),
  localityIds: z.array(z.string()).default([]),
  isActive: z.boolean().default(true),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'),
  sortOrder: z.number().int().default(0),
});

@ApiTags('community')
@Controller()
export class CommunityController {
  constructor(
    private readonly svc: CommunityService,
    private readonly flatmates: FlatmatesService,
    private readonly services: MoveInServicesService,
    private readonly prisma: PrismaService,
  ) {}

  // ------------------------------------------------------------------ flatmates
  @Feature('flatmates')
  @Get('flatmates/me')
  me(@CurrentUser() user: RequestUser) {
    return this.flatmates.myProfile(user.id);
  }

  @Feature('flatmates')
  @Post('flatmates/me')
  upsert(@CurrentUser() user: RequestUser, @Body(new ZodPipe(flatmateProfileSchema)) body: FlatmateProfileInput) {
    return this.flatmates.upsertProfile(user.id, body);
  }

  @Feature('flatmates')
  @Get('flatmates/matches')
  matches(@CurrentUser() user: RequestUser) {
    return this.flatmates.matches(user.id);
  }

  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  @Feature('flatmates')
  @Post('flatmates/connect/:userId')
  connect(
    @CurrentUser() user: RequestUser,
    @Param('userId') toUserId: string,
    @Body(new ZodPipe(z.object({ message: z.string().max(300).optional().nullable() }))) body: { message?: string | null },
  ) {
    return this.flatmates.connect(user.id, toUserId, body.message);
  }

  @Feature('flatmates')
  @Patch('flatmates/connections/:id')
  respond(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ status: z.enum(['ACCEPTED', 'DECLINED']) }))) body: { status: FlatmateResponse },
  ) {
    return this.flatmates.respond(user.id, id, body.status);
  }

  @Feature('flatmates')
  @Get('flatmates/connections')
  connections(@CurrentUser() user: RequestUser) {
    return this.flatmates.connections(user.id);
  }

  @Feature('flatmates')
  @Get('flatmates/blocked')
  blocked(@CurrentUser() user: RequestUser) {
    return this.flatmates.blocked(user.id);
  }

  @Feature('flatmates')
  @Post('flatmates/blocked/:userId')
  block(@CurrentUser() user: RequestUser, @Param('userId') targetId: string) {
    return this.flatmates.block(user.id, targetId);
  }

  @Feature('flatmates')
  @Delete('flatmates/blocked/:userId')
  unblock(@CurrentUser() user: RequestUser, @Param('userId') targetId: string) {
    return this.flatmates.unblock(user.id, targetId);
  }

  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @Feature('flatmates')
  @Post('flatmates/profiles/:userId/report')
  report(@CurrentUser() user: RequestUser, @Param('userId') targetId: string, @Body(new ZodPipe(flatmateReportSchema)) body: FlatmateReportInput) {
    return this.flatmates.report(user.id, targetId, body);
  }

  // ------------------------------------------------------------------ rent agreement
  @Feature('rent_agreement')
  @Get('agreements')
  agreements(@CurrentUser() user: RequestUser) {
    return this.svc.listAgreements(user.id);
  }

  @Feature('rent_agreement')
  @Post('agreements')
  createAgreement(@CurrentUser() user: RequestUser, @Body(new ZodPipe(rentAgreementSchema)) body: RentAgreementInput) {
    return this.svc.createAgreement(user, body);
  }

  @Feature('rent_agreement')
  @Get('agreements/:id')
  agreement(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.svc.detailAgreement(user.id, id);
  }

  @Feature('rent_agreement')
  @Post('agreements/:id/revisions')
  createAgreementRevision(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(rentAgreementSchema)) body: RentAgreementInput) {
    return this.svc.createAgreementRevision(user, id, body);
  }

  @Feature('rent_agreement')
  @Get('agreements/:id/pdf')
  async agreementPdf(@CurrentUser() user: RequestUser, @Param('id') id: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="rent-agreement.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(await this.svc.agreementPdf(id, user.id));
  }

  /** Short-lived signed link so the PDF opens in any browser / the app without an auth header. */
  @Feature('rent_agreement')
  @Post('agreements/:id/link')
  async agreementLink(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    await this.svc.detailAgreement(user.id, id);
    const e = Math.floor(Date.now() / 1000) + 600;
    return { url: `${env().PUBLIC_API_URL.replace(/\/$/, '')}/api/public/agreements/${id}/pdf?e=${e}&s=${this.sign(id, e)}` };
  }

  @Public()
  @Feature('rent_agreement')
  @Get('public/agreements/:id/pdf')
  async signedPdf(@Param('id') id: string, @Query('e') e: string, @Query('s') s: string, @Res() res: Response) {
    const exp = Number(e);
    const expected = this.sign(id, exp);
    if (
      !Number.isSafeInteger(exp) ||
      exp < Date.now() / 1000 ||
      !/^[a-f0-9]{32}$/.test(s ?? '') ||
      !timingSafeEqual(Buffer.from(s, 'hex'), Buffer.from(expected, 'hex'))
    )
      throw new ForbiddenException('Link expire हो गया');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="rent-agreement.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.send(await this.svc.agreementPdf(id));
  }

  private sign(id: string, exp: number) {
    return createHmac('sha256', env().ENCRYPTION_MASTER_KEY).update(`agreement:${id}:${exp}`).digest('hex').slice(0, 32);
  }

  // ------------------------------------------------------------------ move-in services
  @Public()
  @Feature('move_in_services')
  @Get('public/services')
  partners(@Query('category') category?: string, @Query('localityId') localityId?: string) {
    return this.services.partners(category, localityId);
  }

  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @Feature('move_in_services')
  @Post('services/requests')
  request(
    @CurrentUser() user: RequestUser,
    @Body(
      new ZodPipe(
        z.object({
          partnerId: z.string(),
          listingId: z.string().optional().nullable(),
          name: z.string().trim().min(2).max(80),
          phone: phoneSchema,
          preferredDate: z.coerce.date().optional().nullable(),
          notes: z.string().max(400).optional().nullable(),
          clientKey: z.string().uuid().optional(),
        }),
      ),
    )
    body: any,
  ) {
    return this.services.request(user, body);
  }

  @Roles('SUPER_ADMIN')
  @Get('admin/services')
  adminPartners() {
    return this.prisma.servicePartner.findMany({ orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }], include: { _count: { select: { requests: true } } } });
  }

  @Roles('SUPER_ADMIN')
  @Post('admin/services')
  createPartner(@Body(new ZodPipe(partnerSchema)) body: z.infer<typeof partnerSchema>) {
    return this.prisma.servicePartner.create({ data: { ...body, logoUrl: body.logoUrl || null, email: body.email || null, website: body.website || null } });
  }

  @Roles('SUPER_ADMIN')
  @Patch('admin/services/:id')
  updatePartner(@Param('id') id: string, @Body(new ZodPipe(partnerSchema.partial())) body: any) {
    return this.prisma.servicePartner.update({
      where: { id },
      data: {
        ...body,
        ...(body.logoUrl === '' ? { logoUrl: null } : {}),
        ...(body.email === '' ? { email: null } : {}),
        ...(body.website === '' ? { website: null } : {}),
      },
    });
  }

  @Roles('SUPER_ADMIN')
  @Delete('admin/services/:id')
  deletePartner(@Param('id') id: string) {
    return this.prisma.servicePartner.update({ where: { id }, data: { isActive: false } });
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Get('admin/service-requests')
  serviceRequests() {
    return this.services.requests();
  }

  @Feature('move_in_services')
  @Get('services/requests')
  myRequests(@CurrentUser() user: RequestUser) {
    return this.services.requests(user.id);
  }

  @Feature('move_in_services')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('services/requests/:id/actions')
  customerServiceAction(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(serviceCustomerActionSchema)) body: ServiceCustomerAction,
  ) {
    return this.services.customerAction(user, id, body);
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Get('admin/service-requests/vendors')
  staffServiceVendors() {
    return this.prisma.servicePartner.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, category: true, visibility: true },
    });
  }

  @Roles('SUPER_ADMIN', 'MODERATOR')
  @Post('admin/service-requests/:id/actions')
  staffServiceAction(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(serviceStaffActionSchema)) body: ServiceStaffAction) {
    return this.services.staffAction(user, id, body);
  }
}
