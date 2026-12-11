import { ModulesService } from '../../core/features/modules.service';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  LEAD_SOURCE_LABELS,
  formatINR,
  storedRolePermissions,
  planIncludesModule,
  ErrorCode,
  LANGUAGE_CODES,
  type LanguageCode,
  type LeadSource,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { MailService } from '../../core/mail/mail.service';
import { SettingsService } from '../../core/settings/settings.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { env } from '../../config/env';
import type { RequestUser } from '../../common/decorators';
import { AnalyticsService } from './analytics.service';
import { SubscriptionAccessService } from '../../core/usage/subscription-access.service';
import { AppException } from '../../common/exceptions';
import { invoicePdfCopy } from '../invoices/invoice-pdf';

export interface WeeklySummary {
  leads: number;
  bySource: { source: string; count: number; won: number }[];
  bestSource: string | null;
  medianResponseMin: number | null;
  visits: number;
  deals: number;
  commission: number;
  topListing: { title: string; views: number; enquiries: number } | null;
}

/** Monday-morning summary for each firm: leads by portal, response speed, visits, deals. */
@Injectable()
export class WeeklyReportService {
  private readonly logger = new Logger(WeeklyReportService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
    private readonly wa: WhatsAppService,
    private readonly analytics: AnalyticsService,
    private readonly subscriptionAccess: SubscriptionAccessService,
  ) {}

  @Cron('0 0 4 * * 1') // Monday 09:30 IST
  async weekly() {
    if (!(await this.modulePolicy.enabled('reports'))) return;
    if (!env().JOBS_ENABLED) return;
    const orgs = await this.prisma.organization.findMany({
      where: { status: 'ACTIVE', weeklyReport: true, leads: { some: { createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } } } },
      select: { id: true },
    });
    for (const o of orgs) await this.send(o.id).catch((e) => this.logger.warn(`weekly ${o.id}: ${(e as Error).message}`));
  }

  async summary(orgId: string, now = new Date(), actor?: RequestUser): Promise<WeeklySummary> {
    const user = actor ?? { id: 'weekly-report', role: 'BROKER_ADMIN' as const, orgId, email: '' };
    const d = await this.analytics.summary(user, { from: new Date(now.getTime() - 7 * 86_400_000).toISOString(), to: now.toISOString() });
    const top = d.permissions.inventory
      ? await this.prisma.listing.findFirst({
          where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null, ...(user.role === 'BROKER_AGENT' ? { postedById: user.id } : {}) },
          orderBy: [{ enquiryCount: 'desc' }, { views: 'desc' }, { id: 'asc' }],
          select: { title: true, refNo: true, views: true, enquiryCount: true },
        })
      : null;
    const best = [...d.bySource].sort((a, b) => b.won - a.won || b.total - a.total)[0];
    return {
      leads: d.totals.leads,
      bySource: d.bySource.map((s) => ({ source: s.source, count: s.total, won: s.won })),
      bestSource: best?.source ?? null,
      medianResponseMin: d.totals.medianFirstResponseMin,
      visits: d.visits.reduce((n, v) => n + v.count, 0),
      deals: d.deals.count,
      commission: d.deals.commission,
      topListing: top ? { title: user.role === 'BROKER_AGENT' ? `#${top.refNo}` : top.title, views: top.views, enquiries: top.enquiryCount } : null,
    };
  }

  text(orgName: string, s: WeeklySummary, locale = 'en') {
    const language = LANGUAGE_CODES.includes(locale as LanguageCode) ? (locale as LanguageCode) : 'en';
    const t = invoicePdfCopy(language);
    const label = (src: string) => t(LEAD_SOURCE_LABELS[src as LeadSource] ?? src);
    return [
      `📊 ${orgName} — ${t('Last 7 days')}`,
      `• ${t('Leads')}: ${s.leads}${
        s.bySource.length
          ? ` (${s.bySource
              .slice(0, 4)
              .map((b) => `${label(b.source)} ${b.count}`)
              .join(', ')})`
          : ''
      }`,
      s.bestSource ? `• ${t('Best source')}: ${label(s.bestSource)}` : null,
      `• ${t('First response (median)')}: ${s.medianResponseMin == null ? '—' : `${s.medianResponseMin} ${t('min')}`}`,
      `• ${t('Site visits')}: ${s.visits} · ${t('Deals')}: ${s.deals}${s.commission ? ` · ${t('Commission')} ${formatINR(s.commission)}` : ''}`,
      s.topListing ? `• ${t('Top listings')}: ${s.topListing.title} (${s.topListing.enquiries} ${t('enquiries')})` : null,
    ]
      .filter(Boolean)
      .join('\n');
  }

  async send(orgId: string, actor?: RequestUser) {
    const config = await this.settings.getAppConfig();
    if ((await this.modulePolicy.enabled('billing')) && !config.monetization.freeMode) {
      const effective = await this.subscriptionAccess.resolve(orgId);
      if (!planIncludesModule(effective.plan.code, 'reports'))
        throw new AppException(HttpStatus.PAYMENT_REQUIRED, ErrorCode.PLAN_LIMIT_REACHED, 'This report requires a Pro plan', {
          module: 'reports',
          minimumPlan: 'PRO',
          plan: effective.plan.code,
          settingsPath: '/broker/billing',
        });
    }
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true } });
    const admins = await this.prisma.user.findMany({
      where: { organizationId: orgId, role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null },
      select: { id: true, email: true, phone: true, name: true, locale: true, delegatedPermissions: true },
    });
    const app = config;
    const tpl = app.whatsappTemplates?.weeklyReport;
    const link = `${env().PUBLIC_WEB_URL.replace(/\/$/, '')}/broker/analytics`;
    // A firm summary is rendered separately for each recipient's current grants.
    for (const admin of admins) {
      const rolePermissions = storedRolePermissions('BROKER_ADMIN', admin.delegatedPermissions);
      if (rolePermissions && !rolePermissions.includes('reports:view')) continue;
      const user: RequestUser = { id: admin.id, role: 'BROKER_ADMIN', orgId, email: admin.email, rolePermissions };
      const s = await this.summary(orgId, new Date(), user);
      const language = LANGUAGE_CODES.includes(admin.locale as LanguageCode) ? (admin.locale as LanguageCode) : 'en';
      const copy = invoicePdfCopy(language);
      const text = this.text(org.name, s, language);
      const reportTitle = `${org.name} — ${copy('Weekly report')}: ${s.leads} ${copy('Leads')}, ${s.deals} ${copy('Deals')}`;
      await this.notifications.notify(admin.id, {
        kind: 'WEEKLY_REPORT',
        title: reportTitle,
        body: text.split('\n').slice(1, 3).join(' '),
        link: '/broker/analytics',
      });
      const html = `<pre dir="${language === 'ur' ? 'rtl' : 'ltr'}" style="font-family:inherit;white-space:pre-wrap;font-size:14px">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>`;
      await this.mail.trySendTemplate('report.weekly', admin.email, {
        orgName: org.name,
        leads: s.leads,
        deals: s.deals,
        summaryHtml: html,
        link,
        reportTitle,
        reportPeriod: copy('Last 7 days'),
        reportLinkLabel: copy('Analytics'),
      });
      if (tpl && admin.phone) {
        await this.wa
          .send(
            null,
            admin.phone,
            { type: 'template', name: tpl, language: app.whatsappTemplates.language || 'hi', params: [org.name, String(s.leads), String(s.deals), link] },
            { contactName: admin.name },
          )
          .catch((e) => this.logger.warn(`weekly WA ${orgId}: ${(e as Error).message}`));
      }
    }
    const summary = await this.summary(orgId, new Date(), actor);
    const actorLocale = admins.find((admin) => admin.id === actor?.id);
    return { text: this.text(org.name, summary, actorLocale?.locale ?? 'en'), summary };
  }
}
