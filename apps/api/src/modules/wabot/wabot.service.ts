import { ModulesService } from '../../core/features/modules.service';
import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { formatINR, PROPERTY_TYPE_LABELS, listingSearchSchema, normalizeIndianPhone, parseRentalQuery, type ParsedQuery } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { EventsService } from '../../core/events/events.service';
import { SettingsService } from '../../core/settings/settings.service';
import { ListingsService } from '../listings/listings.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { signId, verifySignedId } from '../../common/utils';
import { SHAREABLE_LISTING } from '../listings/public-listing-scope';
import { env } from '../../config/env';
import { FeaturesService } from '../../core/features/features.service';

const BROKER_THREAD_DAYS = 7;
const RESULTS = 5;
const FIRM_INVITE = 'firm-whatsapp-property';
const firmSelect = {
  id: true,
  whatsappBotEnabledAt: true,
  price: true,
  bedrooms: true,
  propertyType: true,
  furnishing: true,
  locality: { select: { name: true } },
} satisfies Prisma.ListingSelect;
type FirmListing = Prisma.ListingGetPayload<{ select: typeof firmSelect }>;
const firmScope = (organizationId?: string): Prisma.ListingWhereInput => ({
  ...SHAREABLE_LISTING,
  purpose: 'RENT',
  publishedAt: { not: null },
  ...(organizationId && { organizationId }),
  organization: { status: 'ACTIVE' },
  whatsappBotEnabledAt: { not: null },
});

/**
 * WhatsApp search bot on the platform number: "2bhk furnished sector 54 under 40k" → top listings,
 * "alert" → hourly alerts for that search, "stop" → unsubscribe. It stays silent for people who are
 * in an active broker conversation, and ignores messages that aren't searches or commands.
 */
@Injectable()
export class WaBotService implements OnModuleInit {
  private readonly logger = new Logger(WaBotService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly settings: SettingsService,
    private readonly listings: ListingsService,
    private readonly wa: WhatsAppService,
    private readonly features: FeaturesService,
  ) {}

  onModuleInit() {
    this.events.on('message.inbound', (e) =>
      e.orgId ? this.onFirmMessage(e.orgId, e.conversationId, e.messageId) : this.onPlatformMessage(e.conversationId, e.messageId),
    );
  }

  private web() {
    return env().PUBLIC_WEB_URL.replace(/\/$/, '');
  }

  private async enabled() {
    return (await this.modulePolicy.enabled('whatsapp_bot')) && (await this.features.isEnabled('whatsapp_bot'));
  }

  async onPlatformMessage(conversationId: string, messageId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId: null, channel: 'WHATSAPP', blockedAt: null },
      include: { messages: { where: { direction: 'INBOUND', ...(messageId ? { id: messageId } : {}) }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const text = conv?.messages[0]?.body?.trim();
    const phone = conv?.contactPhone;
    if (!conv || !text || !phone) return null;
    const enabled = await this.enabled();
    const stop = parseRentalQuery(text.replace(/[.!]+$/, '')).command === 'stop';
    if (!enabled) {
      if (stop) await this.handle(phone, text, conv.contactName ?? null);
      return null;
    }
    const recentBroker = await this.prisma.message.count({
      where: {
        direction: 'OUTBOUND',
        createdAt: { gt: new Date(Date.now() - BROKER_THREAD_DAYS * 86400_000) },
        conversation: { organizationId: { not: null }, contactPhone: phone },
      },
    });
    if (recentBroker && !stop) return null;
    const reply = await this.handle(phone, text, conv.contactName ?? null);
    if (reply)
      await this.wa
        .send(null, phone, { type: 'text', text: reply }, { contactName: conv.contactName ?? undefined, meta: { bot: true } })
        .catch((e) => this.logger.warn(`bot reply: ${(e as Error).message}`));
    return reply;
  }

  /** Returns the reply text (null = stay silent). Exposed for tests. */
  async handle(phone: string, text: string, name: string | null): Promise<string | null> {
    const message = text.trim().replace(/[.!]+$/, '');
    const q = parseRentalQuery(message);
    const norm = normalizeIndianPhone(phone) ?? phone;
    const word = message.toLowerCase();
    const propertyAction = /^(save|visit)\s+([1-5])$/.exec(word);
    const sessionCommand = ['shortlist', 'support', 'agent', 'resume'].includes(word);
    if (q.command === 'help') return this.help(name);
    if (!q.isSearch && !q.command && !propertyAction && !sessionCommand) return null;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wa-search:' + norm}))`;
      const sub = await tx.whatsAppSubscriber.findUnique({ where: { phone: norm } });
      if (q.command === 'stop') {
        if (sub?.active) await tx.whatsAppSubscriber.update({ where: { id: sub.id }, data: { active: false } });
        await tx.savedSearch.updateMany({ where: { whatsappAlerts: true, user: { phone: norm } }, data: { whatsappAlerts: false } });
        return 'ठीक है, अब आपको WhatsApp alerts नहीं आएँगे। फिर से चालू करने के लिए अपनी ज़रूरत लिखकर "alert" भेजें।';
      }
      if (word === 'resume') {
        if (sub?.handoffAt) await tx.whatsAppSubscriber.update({ where: { id: sub.id }, data: { handoffAt: null } });
        return this.help(name);
      }
      if (word === 'support' || word === 'agent') {
        if (!sub?.handoffAt) {
          const handoffAt = new Date();
          await tx.whatsAppSubscriber.upsert({
            where: { phone: norm },
            create: { phone: norm, filters: {}, active: false, handoffAt },
            update: { handoffAt, active: false },
          });
          await tx.contactMessage.create({
            data: {
              userId: sub?.userId ?? null,
              name: name?.slice(0, 100) || 'WhatsApp customer',
              phone: norm,
              subject: 'WhatsApp property search',
              message: sub?.label ? 'Customer requested help with ' + sub.label : 'Customer requested help with property search.',
            },
          });
        }
        return 'आपकी request support team को भेज दी है। दोबारा search शुरू करने के लिए "resume" भेजें।';
      }
      if (sub?.handoffAt) return null;
      if (word === 'shortlist') {
        if (!sub?.shortlistedIds.length) return 'Shortlist खाली है। Search results में "save 1" जैसे लिखें।';
        const items = await tx.listing.findMany({
          where: { AND: [this.listings.buildWhere({ purpose: 'RENT' }), { id: { in: sub.shortlistedIds } }] },
          select: { id: true, slug: true, price: true, bedrooms: true, propertyType: true, locality: { select: { name: true } } },
        });
        if (!items.length) return 'आपकी shortlisted properties अब उपलब्ध नहीं हैं।';
        const order = new Map(sub.shortlistedIds.map((id, index) => [id, index]));
        items.sort((left, right) => order.get(left.id)! - order.get(right.id)!);
        return 'आपकी shortlist\n\n' + items.map((item, index) => this.resultLine(item, index + 1)).join('\n\n');
      }
      if (propertyAction) {
        const id = sub?.shownIds[Number(propertyAction[2]) - 1];
        if (!sub || !id) return 'पहले property search करें, फिर results में से 1 से 5 तक का number चुनें।';
        const selected = await tx.listing.findFirst({
          where: { AND: [this.listings.buildWhere({ purpose: 'RENT' }), { id }] },
          select: { slug: true },
        });
        if (!selected) return 'यह property अब उपलब्ध नहीं है।';
        if (propertyAction[1] === 'visit') return 'Visit या enquiry के लिए property खोलें: ' + this.web() + '/property/' + selected.slug;
        await tx.whatsAppSubscriber.update({
          where: { id: sub.id },
          data: { shortlistedIds: [...new Set([id, ...sub.shortlistedIds])].slice(0, 10) },
        });
        return 'Property shortlist में जोड़ दी। देखने के लिए "shortlist" भेजें।';
      }
      if (q.command === 'alert') {
        if (!sub?.label) return 'पहले बताइए क्या चाहिए — जैसे "2 BHK furnished Sector 54, 40k तक" — फिर "alert" भेजें।';
        await tx.whatsAppSubscriber.update({ where: { id: sub.id }, data: { active: true, lastNotifiedAt: new Date() } });
        return `✅ Alert चालू: ${sub.label}। नई matching property live होते ही यहीं बताएँगे। बंद करने के लिए "stop" भेजें।`;
      }
      if (q.command === 'more') {
        if (!sub?.label) return this.help(name);
        const next = Math.min(sub.page + 1, 200);
        if (next === sub.page) return 'बाकी listings देखने के लिए BrokerIQ search खोलें।';
        const result = await this.results(sub.filters as Record<string, unknown>, sub.label, next);
        if (result.ids.length) await tx.whatsAppSubscriber.update({ where: { id: sub.id }, data: { page: next, shownIds: result.ids } });
        return result.text;
      }
      const filters = await this.toFilters(q);
      if (q.localityText && !filters.localityName) return `इलाका "${q.localityText}" नहीं मिला। Sector या locality का नाम जाँचकर भेजें।`;
      const label = this.label(q, filters.localityName);
      const { localityName: _locality, ...stored } = filters;
      const result = await this.results(stored, label, 1);
      const data = { filters: stored as Prisma.InputJsonValue, label, page: 1, shownIds: result.ids };
      await tx.whatsAppSubscriber.upsert({
        where: { phone: norm },
        create: { phone: norm, ...data, active: false },
        update: data,
      });
      return result.text;
    });
  }

  async firmListings(orgId: string, search: string, page: number) {
    const where: Prisma.ListingWhereInput = {
      ...SHAREABLE_LISTING,
      organizationId: orgId,
      purpose: 'RENT',
      publishedAt: { not: null },
      ...(search && {
        AND: [{ OR: [{ title: { contains: search, mode: 'insensitive' } }, { locality: { name: { contains: search, mode: 'insensitive' } } }] }],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where,
        select: { ...firmSelect, title: true },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * 25,
        take: 25,
      }),
      this.prisma.listing.count({ where }),
    ]);
    return { items, total, page, pageSize: 25 };
  }

  async enableFirmListing(orgId: string, id: string, enabled: boolean) {
    const match: Prisma.ListingWhereInput = {
      id,
      organizationId: orgId,
      ...(enabled ? { ...SHAREABLE_LISTING, purpose: 'RENT', publishedAt: { not: null } } : {}),
    };
    const row = await this.prisma.listing.findFirst({ where: match, select: { whatsappBotEnabledAt: true } });
    if (!row) throw new NotFoundException('Published property not found');
    if (Boolean(row.whatsappBotEnabledAt) !== enabled) {
      const written = await this.prisma.listing.updateMany({ where: match, data: { whatsappBotEnabledAt: enabled ? new Date() : null } });
      if (!written.count) throw new NotFoundException('Published property not found');
    }
    return { enabled };
  }

  async firmProperty(token: string) {
    if (!(await this.enabled())) throw new NotFoundException('Property is unavailable');
    const data = verifySignedId(FIRM_INVITE, token);
    const match = /^([a-zA-Z0-9_-]{1,80})~(\d{10,15})$/.exec(data ?? '');
    if (!match) throw new NotFoundException('Property is unavailable');
    const listing = await this.prisma.listing.findFirst({
      where: { ...firmScope(), id: match[1], whatsappBotEnabledAt: new Date(Number(match[2])) },
      select: { ...firmSelect, organization: { select: { name: true, whatsapp: true } } },
    });
    if (!listing) throw new NotFoundException('Property is unavailable');
    const { id: _id, whatsappBotEnabledAt: _enabledAt, ...details } = listing;
    return details;
  }

  private firmResult(item: FirmListing, index: number) {
    const type = PROPERTY_TYPE_LABELS[item.propertyType] ?? 'Rental';
    const title = item.bedrooms ? `${item.bedrooms} BHK · ${type}` : type;
    return `${index}. ${title} · ${formatINR(item.price)}/month · ${item.locality.name}`;
  }

  private firmLink(item: FirmListing) {
    const token = signId(FIRM_INVITE, `${item.id}~${item.whatsappBotEnabledAt!.getTime()}`);
    return `${this.web()}/wabot/property/${token}`;
  }

  private async recentFirmReply(id: string, db: Prisma.TransactionClient) {
    return Boolean(
      await db.message.findFirst({
        where: {
          conversationId: id,
          direction: 'OUTBOUND',
          senderUserId: { not: null },
          createdAt: { gt: new Date(Date.now() - BROKER_THREAD_DAYS * 86400_000) },
        },
        select: { id: true },
      }),
    );
  }

  async onFirmMessage(orgId: string, id: string, messageId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id, organizationId: orgId, organization: { status: 'ACTIVE' }, channel: 'WHATSAPP', blockedAt: null },
      select: {
        id: true,
        contactPhone: true,
        contactName: true,
        leadId: true,
        messages: { where: { id: messageId, direction: 'INBOUND', type: 'TEXT' }, orderBy: { createdAt: 'desc' }, take: 1, select: { body: true } },
      },
    });
    const message = conv?.messages[0]?.body?.trim().replace(/[.!]+$/, '');
    if (!conv?.contactPhone || !message) return null;
    const q = parseRentalQuery(message);
    const word = message.toLowerCase();
    const action = /^(save|visit)\s+([1-5])$/.exec(word);
    if (!q.isSearch && !q.command && !action && !['shortlist', 'support', 'agent', 'resume'].includes(word)) return null;
    const enabled = await this.enabled();
    if (!enabled && q.command !== 'stop') return null;
    const reply = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'firm-wa-search:' + id}))`;
      const state = await tx.firmWhatsAppSearch.findUnique({ where: { conversationId: id } });
      const update = (data: Partial<Prisma.FirmWhatsAppSearchUncheckedCreateWithoutConversationInput>) =>
        tx.firmWhatsAppSearch.upsert({
          where: { conversationId: id },
          create: { filters: {}, ...data, conversationId: id },
          update: data,
        });
      if (q.command === 'stop') {
        await update({ alerts: false, stoppedAt: new Date() });
        return null; // Firm inbox already acknowledges STOP for the lead.
      }
      if (!(await tx.listing.count({ where: firmScope(orgId) }))) return null;
      if (word === 'resume') {
        if (await this.recentFirmReply(id, tx)) return null;
        await update({ stoppedAt: null, handoffAt: null });
        return this.help(null);
      }
      if (state?.stoppedAt || state?.handoffAt || (await this.recentFirmReply(id, tx))) return null;
      if (word === 'support' || word === 'agent') {
        await update({ alerts: false, handoffAt: new Date() });
        return 'आपकी request firm की inbox में है। उनकी team इसी chat में जवाब दे सकती है।';
      }
      if (q.command === 'help') return this.help(null);
      if (q.command === 'alert') {
        if (!state?.label) return 'Alert चालू करने से पहले property search करें।';
        await update({ alerts: true, lastAlertAt: new Date() });
        return 'Firm की नई matching properties के alerts चालू हैं। इन्हें बंद करने के लिए STOP लिखें।';
      }
      if (word === 'shortlist' || action) {
        const chosen = action ? state?.shownIds[Number(action[2]) - 1] : null;
        const ids = action ? (chosen ? [chosen] : []) : (state?.shortlistedIds ?? []);
        const rows = await tx.listing.findMany({ where: { ...firmScope(orgId), id: { in: ids } }, select: firmSelect });
        if (action) {
          if (!rows[0]) return 'यह property अब उपलब्ध नहीं है।';
          if (action[1] === 'visit') return 'Visit की request के लिए: ' + this.firmLink(rows[0]);
          await update({ shortlistedIds: [...new Set([rows[0].id, ...(state?.shortlistedIds ?? [])])].slice(0, 10) });
          return 'Property shortlist में जोड़ दी।';
        }
        const byId = new Map(rows.map((row) => [row.id, row]));
        const ordered = ids.flatMap((key) => (byId.has(key) ? [byId.get(key)!] : []));
        return ordered.length ? ordered.map((item, index) => this.firmResult(item, index + 1)).join('\n') : 'आपकी shortlist खाली है।';
      }
      const more = q.command === 'more';
      if (more && !state?.label) return this.help(null);
      if (more && state!.page >= 200) return 'और results नहीं हैं।';
      const parsed = more ? null : await this.toFilters(q);
      if (parsed && q.localityText && !parsed.localityName) return 'Locality नहीं मिली। Sector या locality का नाम जाँचें।';
      const label = parsed ? this.label(q, parsed.localityName) : state!.label!;
      const filters = parsed ? Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== 'localityName')) : state!.filters;
      const page = more ? state!.page + 1 : 1;
      const input = listingSearchSchema.parse({ ...(filters as Record<string, unknown>), page, pageSize: RESULTS });
      const where = { AND: [firmScope(orgId), this.listings.buildWhere(input)] };
      const items = await tx.listing.findMany({
        where,
        select: firmSelect,
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * RESULTS,
        take: RESULTS + 1,
      });
      if (!items.length && more) return 'और results नहीं हैं।';
      const shown = items.slice(0, RESULTS);
      await update({ filters: filters as Prisma.InputJsonValue, label, page, shownIds: shown.map((item) => item.id) });
      if (!shown.length) return 'इस firm की matching property अभी उपलब्ध नहीं है।';
      return [
        label,
        ...shown.map((item, index) => this.firmResult(item, index + 1)),
        items.length > RESULTS ? 'और results के लिए "more" भेजें।' : '',
        '"save 1" · "visit 1" · "alert"',
      ]
        .filter(Boolean)
        .join('\n');
    });
    if (reply)
      await this.wa
        .send(
          orgId,
          conv.contactPhone,
          { type: 'text', text: reply },
          {
            ownNumberOnly: true,
            leadId: conv.leadId,
            contactName: conv.contactName,
            meta: { firmSearch: true },
          },
        )
        .catch((error) => this.logger.warn(`Firm search response: ${(error as Error).message}`));
    return reply;
  }

  private help(name: string | null) {
    return [
      `नमस्ते${name ? ` ${name.split(' ')[0]}` : ''}! 🏠 BrokerIQ पर Gurgaon में rent का घर खोजें।`,
      'बस लिखिए क्या चाहिए, जैसे:',
      '• 2 BHK furnished Sector 54 40k तक',
      '• PG Sohna Road 12000',
      '"more" = और results · "save 1" = shortlist · "visit 1" = visit विकल्प',
      '"shortlist" = saved properties · "support" = मदद · "alert" / "stop" = alerts चालू / बंद',
    ].join('\n');
  }

  private label(q: ParsedQuery, localityName: string | null) {
    return (
      [
        q.bedrooms.length ? `${q.bedrooms.join('/')} BHK` : null,
        q.types.includes('PG') ? 'PG' : null,
        q.furnishing ? q.furnishing.toLowerCase().replace('_', ' ') : null,
        localityName,
        q.maxBudget ? `${formatINR(q.maxBudget)} तक` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Gurgaon rentals'
    );
  }

  private async toFilters(q: ParsedQuery) {
    let locality: { slug: string; name: string } | null = null;
    if (q.localityText) {
      locality = await this.prisma.locality.findFirst({
        where: { name: { equals: q.localityText, mode: 'insensitive' } },
        select: { slug: true, name: true },
      });
      if (!locality && !/^Sector \d/i.test(q.localityText)) {
        const rows = await this.prisma.$queryRaw<
          { slug: string; name: string }[]
        >`SELECT slug, name FROM "Locality" WHERE similarity(name, ${q.localityText}) > 0.4 ORDER BY similarity(name, ${q.localityText}) DESC LIMIT 1`.catch(
          () => [],
        );
        locality = rows[0] ?? null;
      }
    }
    return {
      ...(q.bedrooms.length ? { bedrooms: q.bedrooms.join(',') } : {}),
      ...(q.maxBudget ? { maxPrice: q.maxBudget } : {}),
      ...(q.minBudget ? { minPrice: q.minBudget } : {}),
      ...(q.furnishing ? { furnishing: q.furnishing } : {}),
      ...(q.types.length ? { types: q.types.join(',') } : {}),
      ...(locality ? { localities: locality.slug } : {}),
      localityName: locality?.name ?? null,
    };
  }

  private resultLine(item: { slug: string; price: number; bedrooms: number | null; propertyType: string; locality: { name: string } }, index: number) {
    const type = PROPERTY_TYPE_LABELS[item.propertyType as keyof typeof PROPERTY_TYPE_LABELS] ?? 'Rental';
    const label = item.bedrooms && item.bedrooms > 0 ? item.bedrooms + ' BHK · ' + type : type;
    return `${index}. ${label}
   ${formatINR(item.price)}/month · ${item.locality.name}
   ${this.web()}/property/${item.slug}`;
  }

  private async results(filters: Record<string, unknown>, label: string, page: number) {
    const input = listingSearchSchema.parse({ ...filters, purpose: 'RENT', page, pageSize: RESULTS });
    const { items, total } = await this.listings.search(input);
    if (!items.length)
      return {
        ids: [],
        text: page > 1 ? 'और results नहीं हैं। Alert के लिए "alert" भेजें।' : `"${label}" के लिए अभी कोई property नहीं मिली। नई property के लिए "alert" भेजें।`,
      };
    const lines = items.map((item, index) => this.resultLine(item, index + 1));
    const more =
      total > page * RESULTS
        ? `

${total - page * RESULTS} और हैं — "more" भेजें।`
        : '';
    return {
      ids: items.map((item) => item.id),
      text: `🏠 ${label} — ${total} properties

${lines.join('\n\n')}${more}

"save 1" · "visit 1" · "alert"`,
    };
  }

  // ------------------------------------------------------------------ alerts
  @Cron('0 10 * * * *')
  async hourlyAlerts() {
    if (!env().JOBS_ENABLED || !(await this.enabled())) return;
    await this.sendAlerts();
    await this.sendFirmAlerts();
  }

  async sendFirmAlerts(now = new Date()) {
    const sessions = await this.prisma.firmWhatsAppSearch.findMany({
      where: {
        alerts: true,
        stoppedAt: null,
        handoffAt: null,
        lastAlertAt: { not: null },
        conversation: {
          organization: { status: 'ACTIVE' },
          channel: 'WHATSAPP',
          blockedAt: null,
          lastInboundAt: { gt: new Date(now.getTime() - 23 * 3600_000), lte: now },
        },
      },
      orderBy: [{ lastAlertAt: 'asc' }, { conversationId: 'asc' }],
      include: { conversation: { select: { organizationId: true, leadId: true, contactPhone: true } } },
      take: 500,
    });
    for (const state of sessions) {
      const { organizationId, leadId, contactPhone } = state.conversation;
      if (!organizationId || !contactPhone || !state.lastAlertAt || (await this.recentFirmReply(state.conversationId, this.prisma))) continue;
      const filters = listingSearchSchema.safeParse(state.filters);
      if (!filters.success) continue;
      const items = await this.prisma.listing.findMany({
        where: { AND: [firmScope(organizationId), this.listings.buildWhere(filters.data)], whatsappBotEnabledAt: { gt: state.lastAlertAt, lte: now } },
        orderBy: [{ whatsappBotEnabledAt: 'desc' }, { id: 'asc' }],
        take: RESULTS,
        select: firmSelect,
      });
      const claimed = await this.prisma.firmWhatsAppSearch.updateMany({
        where: { conversationId: state.conversationId, alerts: true, stoppedAt: null, handoffAt: null, updatedAt: state.updatedAt },
        data: { lastAlertAt: now, ...(items.length > 0 && { shownIds: items.map((item) => item.id) }) },
      });
      if (!claimed.count || !items.length) continue;
      await this.wa
        .send(
          organizationId,
          contactPhone,
          {
            type: 'text',
            text: ['Firm की नई matching properties', ...items.map((item, index) => this.firmResult(item, index + 1)), '"visit 1" · "save 1" · STOP'].join('\n'),
          },
          { ownNumberOnly: true, leadId, meta: { firmSearch: true, alert: true } },
        )
        .catch(async (error) => {
          await this.prisma.firmWhatsAppSearch.updateMany({
            where: { conversationId: state.conversationId, lastAlertAt: now, alerts: true, stoppedAt: null },
            data: { lastAlertAt: state.lastAlertAt },
          });
          this.logger.warn(`Firm search alert: ${(error as Error).message}`);
        });
    }
  }

  async sendAlerts(now = new Date()) {
    const app = await this.settings.getAppConfig();
    const tpl = app.whatsappTemplates?.searchAlert;
    const subs = await this.prisma.whatsAppSubscriber.findMany({ where: { active: true, handoffAt: null }, take: 2000 });
    let sent = 0;
    for (const s of subs) {
      const since = s.lastNotifiedAt ?? s.createdAt;
      const where = { AND: [this.listings.buildWhere(s.filters as any), { publishedAt: { gt: since } }] };
      const fresh = await this.prisma.listing.findMany({
        where,
        orderBy: { publishedAt: 'desc' },
        take: 3,
        select: { slug: true, price: true, bedrooms: true, propertyType: true, locality: { select: { name: true } } },
      });
      if (!fresh.length) continue;
      const count = await this.prisma.listing.count({ where });
      const conv = await this.prisma.conversation.findFirst({
        where: { organizationId: null, contactPhone: s.phone },
        orderBy: { lastMessageAt: 'desc' },
        select: { lastInboundAt: true },
      });
      const windowOpen = !!conv?.lastInboundAt && now.getTime() - conv.lastInboundAt.getTime() < 23 * 3600_000;
      const link = `${this.web()}/rent?${new URLSearchParams(Object.entries(s.filters as Record<string, unknown>).map(([k, v]) => [k, String(v)])).toString()}`;
      const current = await this.prisma.whatsAppSubscriber.findFirst({
        where: { id: s.id, active: true, handoffAt: null, updatedAt: s.updatedAt },
        select: { id: true },
      });
      if (!current) continue;
      try {
        if (windowOpen) {
          const text = `🔔 ${s.label ?? 'आपकी search'}: ${count} नई properties\n\n${fresh.map((item, index) => this.resultLine(item, index + 1)).join('\n')}\n\nसब देखें: ${link}\n"stop" = alerts बंद`;
          await this.wa.send(null, s.phone, { type: 'text', text }, { meta: { alert: true } });
        } else if (tpl) {
          await this.wa.send(
            null,
            s.phone,
            { type: 'template', name: tpl, language: app.whatsappTemplates.language || 'hi', params: [String(count), s.label ?? 'Gurgaon rentals', link] },
            { meta: { alert: true } },
          );
        } else continue;
        await this.prisma.whatsAppSubscriber.update({ where: { id: s.id }, data: { lastNotifiedAt: now } });
        sent++;
      } catch (e) {
        this.logger.warn(`WhatsApp property alert ${s.id}: ${(e as Error).message}`);
      }
    }
    return sent;
  }
}
