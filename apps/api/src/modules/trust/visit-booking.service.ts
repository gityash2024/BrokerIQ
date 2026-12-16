import { coBrokeAgentLock, hasCoBrokeConflict } from '../cobroking/cobroking-dispatch.service';
import { ModulesService } from '../../core/features/modules.service';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma, VisitStatus } from '@prisma/client';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { normalizeIndianPhone, videoRoomUrl } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { EventsService } from '../../core/events/events.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { MailService } from '../../core/mail/mail.service';
import { SettingsService } from '../../core/settings/settings.service';
import { LeadsService } from '../leads/leads.service';
import { videoVisitAccess, videoVisitIdentity } from '../leads/video-visit-links';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import type { RequestUser } from '../../common/decorators';
import { randomToken, requireOrg } from '../../common/utils';
import { FeaturesService } from '../../core/features/features.service';
import { env } from '../../config/env';

export interface VisitSlotConfig {
  days: number[]; // 0 = Sunday
  start: string; // "10:00" IST
  end: string; // "19:00" IST
  slotMinutes: number;
  maxPerSlot: number;
}

export const DEFAULT_SLOTS: VisitSlotConfig = { days: [0, 1, 2, 3, 4, 5, 6], start: '10:00', end: '19:00', slotMinutes: 60, maxPerSlot: 2 };
const IST_MS = 330 * 60_000;
const MIN_LEAD_MINUTES = 120;
const OCCUPIED_SLOT_STATUSES: VisitStatus[] = ['SCHEDULED', 'CONFIRMED'];

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Slot start times (UTC) for the next `days` IST days, following the firm's weekly schedule. */
export function slotTimes(cfg: VisitSlotConfig, now: Date, days: number): Date[] {
  const out: Date[] = [];
  const istNow = new Date(now.getTime() + IST_MS);
  const dayStartUtc = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - IST_MS;
  for (let d = 0; d < days; d++) {
    const start = dayStartUtc + d * 86400_000;
    const weekday = new Date(start + IST_MS).getUTCDay();
    if (!cfg.days.includes(weekday)) continue;
    for (let t = toMin(cfg.start); t + cfg.slotMinutes <= toMin(cfg.end); t += cfg.slotMinutes) {
      const at = new Date(start + t * 60_000);
      if (at.getTime() >= now.getTime() + MIN_LEAD_MINUTES * 60_000) out.push(at);
    }
  }
  return out;
}

/**
 * Tenant self-service visit booking on broker listings: the firm publishes weekly slots, tenants
 * pick one (lead + site visit are created), and both sides get reminders.
 */
@Injectable()
export class VisitBookingService {
  private readonly logger = new Logger(VisitBookingService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
    private readonly leads: LeadsService,
    private readonly wa: WhatsAppService,
    private readonly features: FeaturesService,
  ) {}

  config(raw: unknown): VisitSlotConfig {
    const c = (raw ?? {}) as Partial<VisitSlotConfig>;
    return {
      days: Array.isArray(c.days) && c.days.length ? c.days.filter((d) => d >= 0 && d <= 6) : DEFAULT_SLOTS.days,
      start: /^\d{2}:\d{2}$/.test(c.start ?? '') ? c.start! : DEFAULT_SLOTS.start,
      end: /^\d{2}:\d{2}$/.test(c.end ?? '') ? c.end! : DEFAULT_SLOTS.end,
      slotMinutes: [30, 45, 60, 90, 120].includes(Number(c.slotMinutes)) ? Number(c.slotMinutes) : DEFAULT_SLOTS.slotMinutes,
      maxPerSlot: Math.min(10, Math.max(1, Number(c.maxPerSlot) || DEFAULT_SLOTS.maxPerSlot)),
    };
  }

  async getSettings(user: RequestUser) {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: requireOrg(user) }, select: { visitSlots: true } });
    return this.config(org.visitSlots);
  }

  async saveSettings(user: RequestUser, body: Partial<VisitSlotConfig>) {
    const cfg = this.config(body);
    if (toMin(cfg.end) <= toMin(cfg.start)) throw new BadRequestException('End time start से बाद होना चाहिए');
    await this.prisma.organization.update({ where: { id: requireOrg(user) }, data: { visitSlots: cfg as any } });
    return cfg;
  }

  private async bookableListing(listingId: string, db: Prisma.TransactionClient = this.prisma) {
    const l = await db.listing.findFirst({
      where: { id: listingId, ...SHAREABLE_LISTING },
      include: { organization: { select: { id: true, name: true, visitSlots: true } }, locality: { select: { name: true } } },
    });
    if (!l) throw new NotFoundException('Listing नहीं मिली');
    return l;
  }

  /** Available slots for the next `days` days (broker listings only; owner listings use the enquiry form). */
  async slots(listingId: string, days = 7, now = new Date()) {
    const l = await this.bookableListing(listingId);
    if (!l.organization) return { bookable: false, days: [] as { date: string; slots: { at: string; available: number }[] }[] };
    const cfg = this.config(l.organization.visitSlots);
    const times = slotTimes(cfg, now, Math.min(14, Math.max(1, days)));
    if (!times.length) return { bookable: true, days: [] };
    const booked = await this.prisma.siteVisit.groupBy({
      by: ['scheduledAt'],
      where: { organizationId: l.organization.id, status: { in: OCCUPIED_SLOT_STATUSES }, scheduledAt: { in: times } },
      _count: { _all: true },
    });
    const byDay = new Map<string, { at: string; available: number }[]>();
    for (const t of times) {
      const used = booked.find((b) => b.scheduledAt.getTime() === t.getTime())?._count._all ?? 0;
      const date = new Date(t.getTime() + IST_MS).toISOString().slice(0, 10);
      byDay.set(date, [...(byDay.get(date) ?? []), { at: t.toISOString(), available: Math.max(0, cfg.maxPerSlot - used) }]);
    }
    return { bookable: true, days: [...byDay.entries()].map(([date, slots]) => ({ date, slots })) };
  }

  async book(
    user: RequestUser,
    listingId: string,
    body: { at: string; name?: string | null; phone?: string | null; note?: string | null; mode?: 'IN_PERSON' | 'VIDEO' },
  ) {
    const video = body.mode === 'VIDEO';
    if (video) await this.features.assertEnabled('video_visits');
    const listing = await this.bookableListing(listingId);
    const orgId = listing.organization?.id;
    if (!orgId) throw new BadRequestException('इस listing पर slot booking नहीं है — enquiry भेजें');
    const at = new Date(body.at);
    if (!Number.isFinite(at.getTime())) throw new BadRequestException('यह slot उपलब्ध नहीं है');
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, phone: true, email: true, tenantVerifiedAt: true } });
    const phone = normalizeIndianPhone(body.phone ?? me.phone ?? '') ?? body.phone ?? me.phone;
    if (!phone) throw new BadRequestException('Mobile number डालें');
    const name = body.name || me.name;
    const when = at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const { lead, isNew, visit } = await this.prisma.$transaction(async (tx) => {
      // Capacity is shared by every public listing in this firm.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`public-visit-slots:${orgId}`}, 0))`;
      const current = await this.bookableListing(listingId, tx);
      if (current.organization?.id !== orgId) throw new BadRequestException('यह slot उपलब्ध नहीं है');
      const cfg = this.config(current.organization.visitSlots);
      if (!slotTimes(cfg, new Date(), 14).some((time) => time.getTime() === at.getTime())) {
        throw new BadRequestException('यह slot उपलब्ध नहीं है');
      }
      const used = await tx.siteVisit.count({
        where: { organizationId: orgId, scheduledAt: at, status: { in: OCCUPIED_SLOT_STATUSES } },
      });
      if (used >= cfg.maxPerSlot) throw new BadRequestException('यह slot भर चुका है — दूसरा समय चुनें');

      const { lead, isNew } = await this.leads.recordEnquiry(
        {
          orgId,
          name,
          phone,
          email: me.email,
          source: 'WEBSITE',
          sourceRef: `visit:${current.id}:${at.toISOString()}`,
          sourceDetail: `Visit booked: ${current.title}`,
          listingId: current.id,
          message: `${video ? 'Video visit' : 'Site visit'} ${when}${body.note ? ` — ${body.note}` : ''}`,
        },
        tx,
      );
      if (lead.assignedToId) {
        await coBrokeAgentLock(tx, lead.assignedToId);
        if (await hasCoBrokeConflict(tx, lead.assignedToId, at, 60)) throw new BadRequestException('This slot is unavailable. Choose another time.');
      }
      if (me.tenantVerifiedAt && !lead.tags.includes('verified-tenant')) {
        await tx.lead.update({ where: { id: lead.id }, data: { tags: { push: 'verified-tenant' } } });
      }
      const visit = await tx.siteVisit.create({
        data: {
          organizationId: orgId,
          leadId: lead.id,
          listingId: current.id,
          assignedToId: lead.assignedToId,
          scheduledAt: at,
          address: [current.societyName, current.address, current.locality.name].filter(Boolean).join(', '),
          note: body.note ?? null,
          tenantUserId: user.id,
          bookedByTenant: true,
          mode: video ? 'VIDEO' : 'IN_PERSON',
          meetingUrl: video ? videoRoomUrl(randomToken(12)) : null,
        },
      });
      await tx.enquiry.create({
        data: {
          listingId: current.id,
          organizationId: orgId,
          userId: user.id,
          name,
          phone,
          email: me.email,
          message: `Visit booked: ${when}`,
          wantsVisit: true,
          visitDate: at,
          source: 'VISIT_BOOKING',
          leadId: lead.id,
        },
      });
      await tx.listing.update({ where: { id: current.id }, data: { enquiryCount: { increment: 1 } } });
      await tx.activity.create({
        data: {
          organizationId: orgId,
          leadId: lead.id,
          type: 'SITE_VISIT',
          content: `${video ? '🎥 Tenant ने video visit book की' : '📅 Tenant ने visit book की'}: ${when}`,
          meta: { visitId: visit.id },
        },
      });
      return { lead, isNew, visit };
    });

    await this.leads.onEnquiryRecorded(lead.id, orgId, isNew).catch((error: Error) => {
      this.logger.warn(`Visit ${visit.id} lead notification failed: ${error.message}`);
    });
    this.events.emit('visit.scheduled', { visitId: visit.id, orgId, leadId: lead.id });
    const note = {
      kind: 'VISIT_BOOKED',
      title: `${video ? '🎥 नई video visit' : '📅 नई visit booking'}: ${name}`,
      body: `${listing.title} · ${when}`,
      link: `/broker/visits`,
    };
    const delivery = lead.assignedToId ? this.notifications.notify(lead.assignedToId, note) : this.notifications.notifyOrg(orgId, note, { adminsOnly: true });
    await delivery.catch((error: Error) => this.logger.warn(`Visit ${visit.id} booking notification failed: ${error.message}`));
    return { visit, when };
  }

  myVisits(userId: string) {
    return this.prisma.siteVisit.findMany({
      where: { tenantUserId: userId },
      orderBy: { scheduledAt: 'desc' },
      take: 50,
      include: {
        listing: { select: { id: true, slug: true, title: true, coverUrl: true } },
        organization: { select: { name: true, phone: true, whatsapp: true } },
      },
    });
  }

  async videoAccess(userId: string, id: string) {
    const visit = await this.prisma.siteVisit.findFirst({
      where: { id, tenantUserId: userId, organization: { status: 'ACTIVE' }, lead: { deletedAt: null } },
    });
    return videoVisitAccess(visit);
  }

  async videoInvitation(token: string) {
    const { id, version } = videoVisitIdentity(token);
    const visit = await this.prisma.siteVisit.findFirst({
      where: { id, organization: { status: 'ACTIVE' }, lead: { deletedAt: null } },
    });
    return videoVisitAccess(visit, false, version);
  }

  async cancelMine(userId: string, visitId: string) {
    const v = await this.prisma.siteVisit.findFirst({ where: { id: visitId, tenantUserId: userId } });
    if (!v) throw new NotFoundException();
    if (v.mode === 'VIDEO' && !['SCHEDULED', 'CONFIRMED'].includes(v.status)) return v;
    const updated = await this.prisma.siteVisit.update({ where: { id: v.id }, data: { status: 'CANCELLED' } });
    await this.notifications.notifyOrg(
      v.organizationId,
      {
        kind: 'VISIT_CANCELLED',
        title: 'Tenant ने visit cancel की',
        body: v.scheduledAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
        link: '/broker/visits',
      },
      { adminsOnly: true },
    );
    return updated;
  }

  // ------------------------------------------------------------------ tenant reminders
  @Cron('0 */10 * * * *')
  async remindersTick() {
    if (!(await this.modulePolicy.enabled('slot_booking'))) return;
    if (!env().JOBS_ENABLED) return;
    await this.sendTenantReminders();
  }

  /** Evening-before (after 8pm IST) and ~1 hour-before reminders to the tenant. */
  async sendTenantReminders(now = new Date()) {
    const istHour = new Date(now.getTime() + IST_MS).getUTCHours();
    const soon = await this.prisma.siteVisit.findMany({
      where: {
        tenantUserId: { not: null },
        status: { in: ['SCHEDULED', 'CONFIRMED'] },
        scheduledAt: { gt: now, lte: new Date(now.getTime() + 36 * 3600_000) },
      },
      include: { listing: { select: { title: true, slug: true } }, lead: { select: { phone: true, name: true } }, organization: { select: { name: true } } },
      take: 500,
    });
    const app = await this.settings.getAppConfig();
    const videoEnabled = await this.features.isEnabled('video_visits');
    let sent = 0;
    for (const v of soon) {
      const minsLeft = (v.scheduledAt.getTime() - now.getTime()) / 60_000;
      const tomorrow = new Date(v.scheduledAt.getTime() + IST_MS).toISOString().slice(0, 10) !== new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
      const hour = minsLeft <= 75 && !v.tenantHourReminderAt;
      const day = !hour && tomorrow && istHour >= 20 && !v.tenantDayReminderAt;
      if (!hour && !day) continue;
      const video = v.mode === 'VIDEO';
      const reminder = hour ? 'tenantHourReminderAt' : 'tenantDayReminderAt';
      if (video) {
        if (!videoEnabled) continue;
        const claimed = await this.prisma.siteVisit.updateMany({
          where: { id: v.id, scheduledAt: v.scheduledAt, status: { in: ['SCHEDULED', 'CONFIRMED'] }, [reminder]: null },
          data: { [reminder]: now },
        });
        if (!claimed.count) continue;
      }
      const when = v.scheduledAt.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      });
      const what = v.mode === 'VIDEO' ? 'video visit' : 'site visit';
      const title = hour ? `⏰ 1 घंटे में ${what}: ${v.listing?.title ?? ''}` : `📅 कल ${what}: ${when}`;
      await this.notifications
        .notify(v.tenantUserId!, {
          kind: 'VISIT_REMINDER',
          title,
          body: video ? `${when} · ${v.organization.name}` : `${v.address ?? ''} · ${v.organization.name}`,
          link: video ? '/user/account/visits' : v.listing ? `/property/${v.listing.slug}` : '/account/visits',
          ...(video ? { data: { visitId: v.id } } : {}),
        })
        .catch(async (error) => {
          if (video) await this.prisma.siteVisit.updateMany({ where: { id: v.id, scheduledAt: v.scheduledAt, [reminder]: now }, data: { [reminder]: null } });
          throw error;
        });
      const tpl = app.whatsappTemplates?.visitReminder;
      if (tpl && v.lead?.phone) {
        await this.wa
          .send(
            null,
            v.lead.phone,
            {
              type: 'template',
              name: tpl,
              language: app.whatsappTemplates.language || 'hi',
              params: [v.lead.name, v.listing?.title ?? '', when, video ? env().PUBLIC_WEB_URL.replace(/\/$/, '') + '/user/account/visits' : (v.address ?? '')],
            },
            { contactName: v.lead.name },
          )
          .catch((e) => this.logger.warn(`visit WA ${v.id}: ${(e as Error).message}`));
      }
      if (!video) await this.prisma.siteVisit.update({ where: { id: v.id }, data: { [reminder]: now } });
      sent++;
    }
    return sent;
  }
}
