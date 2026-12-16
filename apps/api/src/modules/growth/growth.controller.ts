import { Body, Controller, Delete, ForbiddenException, Get, Header, NotFoundException, Param, Post, Put, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import {
  comparisonSchema,
  isOperationalReport,
  REPORT_OPERATIONAL_EXPORTS,
  hasDelegatedAccess,
  LANGUAGE_CODES,
  PHOTO_EDIT_MAX_BYTES,
  PHOTO_EDIT_MAX_FILES,
  photoBrandingSchema,
  photoEditOptionsSchema,
  storedRolePermissions,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { CurrentUser, Feature, Public, Roles, type RequestUser } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { requireOrg, signId, verifySignedId } from '../../common/utils';
import { env } from '../../config/env';
import { PhotoBrandingService } from '../media/photo-branding.service';
import { SocialService } from './social.service';
import { ComparisonService } from './comparison.service';
import { ReportsService, type ReportKind } from './reports.service';
import { OwnersService } from '../owners/owners.service';
import { OwnerReportService } from './owner-report.service';
import { invoicePdfLanguage } from '../invoices/invoice-pdf';

const brandingSchema = z.object({ photoBranding: photoBrandingSchema.optional(), socialAutoPost: z.boolean().optional() });
const photoBatchSchema = z.object({
  files: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(180),
        base64: z
          .base64()
          .min(4)
          .max(Math.ceil((PHOTO_EDIT_MAX_BYTES * 4) / 3) + 4),
      }),
    )
    .min(1)
    .max(PHOTO_EDIT_MAX_FILES),
  branding: photoBrandingSchema,
  options: photoEditOptionsSchema,
});
const weeklySchema = z.object({ on: z.boolean() });

const REPORT_KINDS = ['deals', 'invoices', 'gst', 'agents', 'leads', 'inventory', 'rentals'] as const satisfies readonly ReportKind[];
const reportLinkSchema = z.object({
  format: z.enum(['csv', 'pdf']),
  type: z.enum(REPORT_KINDS).optional(),
  lang: z.enum(LANGUAGE_CODES).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
const reportDownloadSchema = z.object({
  o: z.string().min(1),
  a: z.string().min(1),
  f: z.enum(['csv', 'pdf']),
  k: z.enum(REPORT_KINDS).optional(),
  lang: z.enum(LANGUAGE_CODES).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  e: z.number().int().positive(),
});
type ReportDownload = z.infer<typeof reportDownloadSchema>;

/** Broker growth tools: photo branding, social auto-post, comparison PDF, reports, owner report links. */
@ApiTags('broker-tools')
@Controller()
export class GrowthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branding: PhotoBrandingService,
    private readonly social: SocialService,
    private readonly comparisons: ComparisonService,
    private readonly reports: ReportsService,
    private readonly owners: OwnerReportService,
    private readonly ownerScope: OwnersService,
  ) {}

  // ------------------------------------------------------------------ branding & social
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/branding')
  async getBranding(@CurrentUser() user: RequestUser) {
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: requireOrg(user) },
      select: { name: true, photoBranding: true, socialAutoPost: true },
    });
    return { firm: org.name, photoBranding: photoBrandingSchema.parse(org.photoBranding ?? {}), socialAutoPost: org.socialAutoPost };
  }

  @Roles('BROKER_ADMIN')
  @Put('broker/branding')
  async setBranding(@CurrentUser() user: RequestUser, @Body(new ZodPipe(brandingSchema)) body: z.infer<typeof brandingSchema>) {
    const orgId = requireOrg(user);
    await this.prisma.organization.update({
      where: { id: orgId },
      data: {
        ...(body.photoBranding ? { photoBranding: body.photoBranding } : {}),
        ...(body.socialAutoPost !== undefined ? { socialAutoPost: body.socialAutoPost } : {}),
      },
    });
    this.branding.invalidate(orgId);
    await this.audit.log(user, 'broker.branding.update', 'Organization', orgId, body);
    return this.getBranding(user);
  }

  @Feature('photo_branding')
  @Roles('BROKER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('broker/branding/variants')
  photoVariants(@CurrentUser() user: RequestUser, @Body(new ZodPipe(photoBatchSchema)) body: z.output<typeof photoBatchSchema>) {
    return this.branding.editBatch(requireOrg(user), body.files, body.branding, body.options);
  }

  @Feature('social_autopost')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/social-posts')
  socialPosts(@CurrentUser() user: RequestUser) {
    return this.social.list(requireOrg(user));
  }

  @Feature('social_autopost')
  @Roles('BROKER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  @Post('broker/listings/:id/social-post')
  postNow(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.social.post(id, requireOrg(user));
  }

  // ------------------------------------------------------------------ comparison PDF
  @Feature('comparison_pdf')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('broker/comparisons')
  compare(@CurrentUser() user: RequestUser, @Body(new ZodPipe(comparisonSchema)) body: z.infer<typeof comparisonSchema>) {
    return this.comparisons.create(user, requireOrg(user), body.listingIds, body.leadId, body.expiresInDays);
  }

  @Feature('comparison_pdf')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/comparisons')
  comparisonsList(@CurrentUser() user: RequestUser, @Query('leadId') leadId?: string) {
    return this.comparisons.list(user, requireOrg(user), leadId);
  }

  @Feature('comparison_pdf')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Delete('broker/comparisons/:id')
  revokeComparison(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.comparisons.revoke(user, requireOrg(user), id);
  }

  @Feature('comparison_pdf')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('public/comparisons/:token/pdf')
  async comparisonPdf(@Param('token') token: string, @Res() res: Response) {
    const pdf = await this.comparisons.pdf(token);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="property-comparison.pdf"');
    res.send(pdf);
  }

  // ------------------------------------------------------------------ reports
  @Feature('broker_reports')
  @Roles('BROKER_ADMIN')
  @Get('broker/reports')
  @Header('Cache-Control', 'private, no-store')
  summary(@CurrentUser() user: RequestUser, @Query('from') from?: string, @Query('to') to?: string) {
    this.requireReportAccess(user);
    return this.reports.summary(requireOrg(user), from, to);
  }

  @Feature('broker_reports')
  @Roles('BROKER_ADMIN')
  @Get('broker/reports/export.csv')
  exportCsv(
    @CurrentUser() user: RequestUser,
    @Query('type') type: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
    @Query('lang') lang?: string,
  ) {
    const kind = REPORT_KINDS.find((k) => k === type) ?? 'deals';
    this.requireReportAccess(user, 'csv', kind);
    return this.sendReport(res, user, { o: requireOrg(user), f: 'csv', k: kind, from, to, lang: invoicePdfLanguage(lang) });
  }

  @Feature('broker_reports')
  @Roles('BROKER_ADMIN')
  @Get('broker/reports/export.pdf')
  exportPdf(
    @CurrentUser() user: RequestUser,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
    @Query('lang') lang?: string,
    @Query('type') type?: string,
  ) {
    const kind = isOperationalReport(type) ? type : undefined;
    this.requireReportAccess(user, 'pdf', kind);
    return this.sendReport(res, user, { o: requireOrg(user), f: 'pdf', k: kind, from, to, lang: invoicePdfLanguage(lang) });
  }

  /** Short-lived signed link (10 min) so the mobile app can open a download in the browser without its auth header. */
  @Feature('broker_reports')
  @Roles('BROKER_ADMIN')
  @Post('broker/reports/download-link')
  @Header('Cache-Control', 'private, no-store')
  async downloadLink(@CurrentUser() user: RequestUser, @Body(new ZodPipe(reportLinkSchema)) b: z.infer<typeof reportLinkSchema>) {
    this.requireReportAccess(user, b.format, b.type);
    const range = this.reports.range(b.from, b.to);
    const payload: ReportDownload = {
      o: requireOrg(user),
      a: user.id,
      f: b.format,
      k: b.type,
      lang: invoicePdfLanguage(b.lang),
      from: range.from,
      to: range.to,
      e: Date.now() + 10 * 60_000,
    };
    const token = signId('report-download', Buffer.from(JSON.stringify(payload)).toString('base64url'));
    await this.audit.log(user, 'report.download-link.create', 'Organization', payload.o, {
      format: payload.f,
      kind: payload.k ?? 'deals',
      from: payload.from,
      to: payload.to,
      lang: payload.lang,
    });
    return { url: `${env().PUBLIC_API_URL.replace(/\/$/, '')}/api/public/reports/download/${token}` };
  }

  @Public()
  @Feature('broker_reports')
  @Get('public/reports/download/:token')
  async download(@Param('token') token: string, @Res() res: Response) {
    const raw = verifySignedId('report-download', token);
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(Buffer.from(raw, 'base64url').toString()) : null;
    } catch {
      throw new NotFoundException('Link expire हो गया — app से दोबारा download करें');
    }
    const result = reportDownloadSchema.safeParse(parsed);
    if (!result.success || result.data.e <= Date.now()) throw new NotFoundException('Link expire हो गया — app से दोबारा download करें');
    const p = result.data;
    const member = await this.prisma.user.findFirst({
      where: {
        id: p.a,
        organizationId: p.o,
        status: 'ACTIVE',
        deletedAt: null,
        organization: { status: 'ACTIVE' },
        role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'SUPER_ADMIN'] },
      },
      select: { id: true, organizationId: true, role: true, email: true, delegatedPermissions: true },
    });
    if (!member) throw new NotFoundException('Link expire हो गया — app से दोबारा download करें');
    const user: RequestUser = {
      id: member.id,
      orgId: member.organizationId,
      role: member.role,
      email: member.email,
      delegatedPermissions: member.delegatedPermissions,
      rolePermissions: storedRolePermissions(member.role, member.delegatedPermissions),
    };
    this.requireReportAccess(user, p.f, p.k);
    return this.sendReport(res, user, p);
  }

  private requireReportAccess(user: RequestUser, format?: 'csv' | 'pdf', kind?: ReportKind) {
    const actor = { ...user, role: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role };
    if (
      !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'SUPER_ADMIN'].includes(actor.role) ||
      !hasDelegatedAccess(actor, 'reports', 'view', ...(format ? ['export' as const] : []))
    )
      throw new ForbiddenException('Reports permission is required');
    if (isOperationalReport(kind)) {
      const permission = REPORT_OPERATIONAL_EXPORTS[kind].permission;
      if (!hasDelegatedAccess(actor, permission, 'view')) throw new ForbiddenException('Module view permission is required for this export');
      return;
    }
    if (format && (format === 'pdf' || !kind || kind === 'deals' || kind === 'invoices')) {
      if (!['deals', 'leads', 'inventory'].every((module) => hasDelegatedAccess(actor, module, 'view')))
        throw new ForbiddenException('Detailed reports require deals, leads and inventory view permissions');
    }
  }

  private async sendReport(res: Response, user: RequestUser, p: Pick<ReportDownload, 'o' | 'f' | 'k' | 'from' | 'to' | 'lang'>) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (p.f === 'pdf') {
      const kind = isOperationalReport(p.k) ? p.k : undefined;
      const pdf = kind ? await this.reports.pdf(p.o, p.from, p.to, p.lang, kind, user) : await this.reports.pdf(p.o, p.from, p.to, p.lang);
      await this.audit.log(user, 'report.export', 'Organization', p.o, {
        format: 'pdf',
        ...(kind ? { kind } : {}),
        from: p.from,
        to: p.to,
        lang: p.lang ?? 'en',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${kind ?? 'business-report'}.pdf"`);
      return res.send(pdf);
    }
    const kind = REPORT_KINDS.find((k) => k === p.k) ?? 'deals';
    const out = isOperationalReport(kind)
      ? await this.reports.csv(p.o, kind, p.from, p.to, p.lang, user)
      : await this.reports.csv(p.o, kind, p.from, p.to, p.lang);
    await this.audit.log(user, 'report.export', 'Organization', p.o, { format: 'csv', kind, from: p.from, to: p.to, lang: p.lang ?? 'en' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.name}"`);
    return res.send(out.body);
  }

  // ------------------------------------------------------------------ owner report links
  @Feature('owner_reports')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Get('broker/owners/:id/report-link')
  @Header('Cache-Control', 'private, no-store')
  async ownerReportStatus(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    const orgId = await this.ownerReportAccess(user, id);
    return this.owners.status(orgId, id);
  }

  @Feature('owner_reports')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Post('broker/owners/:id/report-link')
  @Header('Cache-Control', 'private, no-store')
  async ownerLink(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ expiresInDays: z.number().int().min(1).max(30).default(7) }).optional())) body?: { expiresInDays: number },
  ) {
    const orgId = await this.ownerReportAccess(user, id);
    const result = await this.owners.createLink(orgId, id, body?.expiresInDays);
    await this.audit.log(user, 'owner.report-link.create', 'Owner', id, { expiresAt: result.expiresAt?.toISOString() ?? null });
    return result;
  }

  @Feature('owner_reports')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Delete('broker/owners/:id/report-link')
  async ownerRevoke(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    const orgId = await this.ownerReportAccess(user, id);
    const result = await this.owners.revoke(orgId, id);
    await this.audit.log(user, 'owner.report-link.revoke', 'Owner', id);
    return result;
  }

  @Feature('owner_reports')
  @Roles('BROKER_ADMIN', 'BROKER_AGENT')
  @Put('broker/owners/:id/weekly-report')
  async ownerWeekly(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body(new ZodPipe(weeklySchema)) body: z.infer<typeof weeklySchema>) {
    const orgId = await this.ownerReportAccess(user, id);
    const result = await this.owners.setWeekly(orgId, id, body.on);
    await this.audit.log(user, 'owner.report-weekly.update', 'Owner', id, { weeklyReport: body.on });
    return result;
  }

  private async ownerReportAccess(user: RequestUser, id: string) {
    const orgId = requireOrg(user);
    const owner = await this.ownerScope.get(orgId, id, user);
    if (!owner.canManageReportLink) throw new ForbiddenException('Owner report links require Broker Admin access');
    return orgId;
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('public/owner-report/:token')
  @Feature('owner_reports')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  ownerView(@Param('token') token: string) {
    return this.owners.view(token);
  }
}
