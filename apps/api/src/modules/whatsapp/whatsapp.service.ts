import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { Prisma, type MessageType } from '@prisma/client';
import { ErrorCode, normalizeIndianPhone, phoneForWhatsApp, whatsappLink } from '@brokeriq/shared';
import { FirmWorkflowService } from '../../core/settings/firm-workflow.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService, type IntegrationValues } from '../../core/settings/settings.service';
import { RealtimeGateway } from '../../core/realtime/realtime.gateway';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { EventsService } from '../../core/events/events.service';
import { AppException, IntegrationFailedException, IntegrationNotConfiguredException, WhatsAppWindowClosedException } from '../../common/exceptions';
import { surveyIntakeJob } from '../inventory/survey-whatsapp.service';
import { LeadsService } from '../leads/leads.service';
import { sha256 } from '../../common/utils';
import { JobsService } from '../../core/jobs/jobs.service';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { env } from '../../config/env';
import sharp from 'sharp';
import { GRAPH } from '../integrations/integration-tester.service';

/** Message a person sends the firm to get a confirmation OTP on WhatsApp (see rentals/otp.ts otpRequestCode). */
export const OTP_REQUEST = /BrokerIQ\s+OTP\s+([A-Z0-9]{6})\b/i;

export interface WaCreds {
  scope: 'organization' | 'platform';
  values: IntegrationValues;
}

const senderFingerprint = (values: IntegrationValues) => sha256(JSON.stringify([values.businessAccountId, values.phoneNumberId]));

const isWhatsAppOptOut = (message: string) =>
  ['stop', 'unsubscribe', 'stop all', 'band', 'बंद', 'बंद करो'].includes(
    message
      .trim()
      .toLowerCase()
      .replace(/[.!]+$/, ''),
  );

export class WhatsAppBillingException extends IntegrationFailedException {
  constructor() {
    super('whatsapp', 'Meta needs an active payment method or funds. Review your firm’s Meta Billing workspace.');
  }
}
class UnmatchedWhatsAppReceiptError extends Error {}
class OversizedWhatsAppMediaError extends Error {}

const DAY_MS = 24 * 60 * 60_000;
// Preserve the separate broadcast allowance using account-wide usage and local attempts.
const META_FREE_SERVICE_LIMIT = 1000;

const NOT_CONNECTED =
  'WhatsApp number connected नहीं है — Broker panel → Connectors → "My WhatsApp Business number" में जोड़ें। Integration configure होने तक draft सुरक्षित रखें; message भेजा नहीं गया है।';

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);
  private readonly uploadedMedia = new Map<string, { reuseUntil: number; id: Promise<string> }>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimeGateway,
    private readonly notifications: NotificationsService,
    private readonly events: EventsService,
    private readonly leads: LeadsService,
    private readonly jobs: JobsService,
    private readonly storage: LocalStorageService,
    private readonly workflows: FirmWorkflowService,
  ) {
    this.jobs.register('whatsapp.photo-stage', (payload) => this.leads.recordSentPropertyPhotos(payload.messageId));
    this.jobs.register('whatsapp.event', (payload) => this.processEvent(payload.eventId));
  }

  /** Webhook verify token shown to the broker for their Meta app. */
  orgVerifyToken(webhookKey: string) {
    return sha256(`wa:${webhookKey}`).slice(0, 24);
  }

  async creds(orgId: string | null): Promise<WaCreds | null> {
    if (orgId) {
      const own = await this.settings.resolve('whatsapp', orgId);
      if (own) return { scope: 'organization', values: own };
    }
    const platform = await this.settings.resolve('whatsapp_platform');
    return platform ? { scope: 'platform', values: platform } : null;
  }

  /** The firm's own WhatsApp Business number (for "message us first" links), or null when it hasn't connected one. */
  async firmNumber(orgId: string): Promise<string | null> {
    const c = await this.creds(orgId);
    if (c?.scope !== 'organization') return null;
    const shown = typeof c.values.displayPhone === 'string' ? c.values.displayPhone : null;
    const org = shown ? null : await this.prisma.organization.findUnique({ where: { id: orgId }, select: { whatsapp: true } });
    return normalizeIndianPhone(shown ?? org?.whatsapp ?? '') ?? null;
  }

  async requireCreds(orgId: string | null) {
    const c = await this.creds(orgId);
    if (!c) throw new IntegrationNotConfiguredException('whatsapp', NOT_CONNECTED);
    return c;
  }

  // ------------------------------------------------------------------ conversations
  async conversationFor(orgId: string | null, phone: string, opts: { name?: string | null; leadId?: string | null } = {}) {
    const contactKey = phoneForWhatsApp(phone);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wa-composer:${orgId || 'platform'}:${contactKey}`}))`;
      const found = await tx.conversation.findFirst({ where: { organizationId: orgId, channel: 'WHATSAPP', contactKey } });
      if (found?.blockedAt) throw new ForbiddenException('This conversation is blocked');
      if (found?.leadId && opts.leadId && found.leadId !== opts.leadId) throw new ConflictException('This number is linked to another lead');
      const patch = { ...(opts.leadId ? { leadId: opts.leadId } : {}), ...(opts.name ? { contactName: opts.name } : {}) };
      if (found) return Object.keys(patch).length ? tx.conversation.update({ where: { id: found.id }, data: patch }) : found;
      return tx.conversation.create({
        data: { organizationId: orgId, channel: 'WHATSAPP', contactKey, contactPhone: `+${contactKey}`, contactName: opts.name, leadId: opts.leadId },
      });
    });
  }

  private async graphSend(values: IntegrationValues, payload: Record<string, unknown>) {
    const res = await fetch(`${GRAPH}/${values.phoneNumberId}/messages`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${values.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.error?.code;
      if (code === 131042) throw new WhatsAppBillingException();
      if (code === 131047) throw new WhatsAppWindowClosedException();
      throw new IntegrationFailedException('whatsapp', data?.error?.error_data?.details ?? data?.error?.message ?? `Meta API ${res.status}`);
    }
    const externalId = data?.messages?.[0]?.id;
    if (typeof externalId !== 'string' || !externalId) throw new IntegrationFailedException('whatsapp', 'Provider response did not include a message ID.');
    return externalId;
  }

  private async freeServiceReplyAllowed(values: IntegrationValues): Promise<boolean> {
    const accountId = String(values.businessAccountId);
    if (!/^\d+$/.test(accountId)) return false;
    try {
      const response = await fetch(`${GRAPH}/${accountId}?${new URLSearchParams({ fields: 'service_pricing_policy' })}`, {
        headers: { Authorization: `Bearer ${values.accessToken}` },
        signal: AbortSignal.timeout(4_000),
      });
      if (!response.ok) return false;
      const account = await response.json();
      // Meta service replies within the customer window are not metered by the old
      // monthly free tier. Unknown or paid account policies still fail closed.
      return account?.service_pricing_policy === 'REGULAR' || account?.service_pricing_policy === 'PAID_EXEMPT';
    } catch {
      return false;
    }
  }

  private async freeServiceAllowance(values: IntegrationValues, now: Date): Promise<'exempt' | { since: Date; providerUsage: number } | null> {
    const accountId = String(values.businessAccountId);
    if (!/^\d+$/.test(accountId)) return null;
    const accountUrl = `${GRAPH}/${accountId}`;
    const request = async (fields: string) => {
      const res = await fetch(`${accountUrl}?${new URLSearchParams({ fields })}`, {
        headers: { Authorization: `Bearer ${values.accessToken}` },
        signal: AbortSignal.timeout(4_000),
      });
      return res.ok ? await res.json() : null;
    };

    try {
      const account = await request('service_pricing_policy');
      if (account?.service_pricing_policy === 'PAID_EXEMPT') return 'exempt';
      if (account?.service_pricing_policy !== 'REGULAR') return null;
      // Include the account's local month start even when it differs from UTC.
      const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 2 * DAY_MS);
      const usage = await request(
        `phone_numbers.limit(100){id,display_phone_number},analytics.start(${since.getTime() / 1000}).end(${Math.floor(now.getTime() / 1000)}).granularity(DAY)`,
      );
      const linkedPhone = usage?.phone_numbers?.data?.find((p: { id: string }) => p.id === String(values.phoneNumberId));
      const phone = typeof linkedPhone?.display_phone_number === 'string' ? linkedPhone.display_phone_number.replace(/\D/g, '') : '';
      const analytics = usage?.analytics;
      if (
        !phone ||
        analytics?.granularity !== 'DAY' ||
        !Array.isArray(analytics.phone_numbers) ||
        !analytics.phone_numbers.includes(phone) ||
        !Array.isArray(analytics.data_points)
      )
        return null;
      let providerUsage = 0;
      for (const point of analytics.data_points) {
        if (!Number.isSafeInteger(point?.sent) || point.sent < 0 || !Number.isSafeInteger(point?.delivered) || point.delivered < 0) return null;
        providerUsage += Math.max(point.sent, point.delivered);
      }
      return { since, providerUsage };
    } catch {
      return null;
    }
  }

  private async attachment(values: IntegrationValues, url: string, userId: string | null | undefined, kind: string) {
    const prefix = env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/media/f/whatsappattachment/';
    if (!url.startsWith(prefix)) return { link: url };
    const suffix = url.slice(prefix.length);
    if (!userId || !suffix.startsWith(userId + '/') || !/^[A-Za-z0-9_-]+\/\d{6}\/[A-Za-z0-9]{20}$/.test(suffix))
      throw new ForbiddenException('Only the signed-in user’s upload can be attached');
    const cacheKey = String(values.phoneNumberId) + ':' + suffix;
    const prior = this.uploadedMedia.get(cacheKey);
    if (prior && prior.reuseUntil > Date.now()) return { id: await prior.id };
    const promise = this.uploadAttachment(values, 'whatsappattachment/' + suffix, kind);
    if (this.uploadedMedia.size >= 128) {
      const first = this.uploadedMedia.keys().next().value;
      if (first) this.uploadedMedia.delete(first);
    }
    this.uploadedMedia.set(cacheKey, { reuseUntil: Date.now() + 60 * 60_000, id: promise });
    try {
      return { id: await promise };
    } catch (error) {
      if (this.uploadedMedia.get(cacheKey)?.id === promise) this.uploadedMedia.delete(cacheKey);
      throw error;
    }
  }

  private async uploadAttachment(values: IntegrationValues, key: string, kind: string) {
    let { body, contentType } = await this.storage.read(key);
    if (kind === 'image' && /^image\/(?:webp|jpeg|png|heic|avif)$/.test(contentType)) {
      body = await sharp(body, { limitInputPixels: 24_000_000 }).rotate().resize({ width: 2000, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
      contentType = 'image/jpeg';
    }
    const types: Record<string, Record<string, string>> = {
      image: { 'image/jpeg': 'jpg' },
      document: {
        'application/pdf': 'pdf',
        'text/plain': 'txt',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
      },
      audio: { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/amr': 'amr' },
      video: { 'video/mp4': 'mp4', 'video/3gpp': '3gp' },
    };
    const extension = types[kind]?.[contentType];
    if (!extension || body.length > (kind === 'document' ? 25 : kind === 'image' ? 5 : 16) * 1024 * 1024)
      throw new BadRequestException('Unsupported attachment type or size for WhatsApp');
    const data = new FormData();
    data.append('messaging_product', 'whatsapp');
    data.append('file', new Blob([new Uint8Array(body)], { type: contentType }), 'attachment.' + extension);
    const response = await fetch(`${GRAPH}/${values.phoneNumberId}/media`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + values.accessToken },
      body: data,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result.id !== 'string') throw new IntegrationFailedException('whatsapp', 'Meta rejected the attachment');
    return result.id as string;
  }

  async broadcastFreeCapacity(orgId: string, values: IntegrationValues) {
    const allowance = await this.freeServiceAllowance(values, new Date());
    if (!allowance) return null;
    if (allowance === 'exempt') return Number.MAX_SAFE_INTEGER;
    const attempts = await this.prisma.message.count({
      where: {
        direction: 'OUTBOUND',
        type: { in: ['TEXT', 'IMAGE', 'DOCUMENT', 'VIDEO', 'AUDIO'] },
        createdAt: { gte: allowance.since },
        conversation: { channel: 'WHATSAPP' },
        OR: [{ conversation: { organizationId: orgId } }, { meta: { path: ['waAccountId'], equals: String(values.businessAccountId) } }],
      },
    });
    return Math.max(0, META_FREE_SERVICE_LIMIT - allowance.providerUsage - attempts);
  }

  /** Core send used by inbox, automations and share buttons. Stores the message and emits realtime updates. */
  async organizationSenderIdentity(orgId: string) {
    const values = await this.settings.resolveOrganizationOnly('whatsapp', orgId);
    if (!values) throw new IntegrationNotConfiguredException('whatsapp', NOT_CONNECTED);
    return senderFingerprint(values);
  }

  async send(
    orgId: string | null,
    to: string,
    msg:
      | { type: 'text'; text: string }
      | { type: 'template'; name: string; language: string; params: string[]; header?: { type: 'image' | 'document' | 'video'; url: string } }
      | { type: 'image' | 'document' | 'video' | 'audio'; url: string; caption?: string },
    opts: {
      leadId?: string | null;
      userId?: string | null;
      contactName?: string | null;
      meta?: Record<string, unknown>;
      /** Never fall back to the platform number (broadcasts: the cost must be the firm's own) */
      ownNumberOnly?: boolean;
      expectedSender?: string;
      /** What the firm's inbox shows instead of the real text (OTPs must not be readable by the broker) */
      storedBody?: string;
      broadcast?: { accountId: string; phoneNumberId: string; allowMetaCharges: boolean };
    } = {},
  ) {
    const phone = normalizeIndianPhone(to) ?? to;
    const own = opts.broadcast && orgId ? await this.settings.resolveOrganizationOnly('whatsapp', orgId) : null;
    if (opts.broadcast && (!own || String(own.businessAccountId) !== opts.broadcast.accountId || String(own.phoneNumberId) !== opts.broadcast.phoneNumberId))
      throw new IntegrationNotConfiguredException('whatsapp', NOT_CONNECTED);
    const creds = own ? { scope: 'organization' as const, values: own } : await this.requireCreds(orgId);
    if (opts.ownNumberOnly && creds.scope !== 'organization') throw new IntegrationNotConfiguredException('whatsapp', NOT_CONNECTED);
    if (opts.expectedSender && (creds.scope !== 'organization' || opts.expectedSender !== senderFingerprint(creds.values)))
      throw new ConflictException('Approved WhatsApp sender changed');
    const conv = await this.conversationFor(orgId, phone, { leadId: opts.leadId, name: opts.contactName });
    const freeOnly = opts.broadcast ? !opts.broadcast.allowMetaCharges : (await this.workflows.get(orgId)).freeOnly;
    if (
      opts.broadcast &&
      msg.type !== 'template' &&
      (!conv.lastInboundAt || conv.lastInboundAt > new Date() || Date.now() - conv.lastInboundAt.valueOf() >= DAY_MS)
    )
      throw new WhatsAppWindowClosedException();
    const freeOnlyError = () => {
      const draft = opts.storedBody || msg.type === 'template' ? undefined : msg.type === 'text' ? msg.text : [msg.caption, msg.url].filter(Boolean).join('\n');
      return new AppException(HttpStatus.FORBIDDEN, ErrorCode.MESSAGING_FREE_ONLY, 'Free-only messaging: WhatsApp API cost could not be confirmed as ₹0.', {
        draftUrl: opts.userId && !opts.storedBody ? whatsappLink(phone, draft) : undefined,
      });
    };
    let allowance: Awaited<ReturnType<WhatsAppService['freeServiceAllowance']>> = null;
    if (freeOnly) {
      const now = new Date();
      if (
        msg.type === 'template' ||
        creds.scope !== 'organization' ||
        !conv.lastInboundAt ||
        conv.lastInboundAt > now ||
        now.getTime() - conv.lastInboundAt.getTime() >= DAY_MS
      )
        throw freeOnlyError();
      if (opts.broadcast) {
        allowance = await this.freeServiceAllowance(creds.values, now);
        if (!allowance) throw freeOnlyError();
      } else if (!(await this.freeServiceReplyAllowed(creds.values))) {
        throw freeOnlyError();
      }
    }
    const media =
      'url' in msg
        ? await this.attachment(creds.values, msg.url, opts.userId, msg.type)
        : msg.type === 'template' && msg.header
          ? await this.attachment(creds.values, msg.header.url, opts.userId, msg.header.type)
          : null;
    const body =
      opts.storedBody ??
      (msg.type === 'text'
        ? msg.text
        : msg.type === 'template'
          ? `[Template] ${msg.name}${msg.params.length ? `: ${msg.params.join(' | ')}` : ''}`
          : (msg.caption ?? ''));
    const type: MessageType =
      msg.type === 'text'
        ? 'TEXT'
        : msg.type === 'template'
          ? 'TEMPLATE'
          : msg.type === 'image'
            ? 'IMAGE'
            : msg.type === 'video'
              ? 'VIDEO'
              : msg.type === 'audio'
                ? 'AUDIO'
                : 'DOCUMENT';
    const messageData: Prisma.MessageUncheckedCreateInput = {
      conversationId: conv.id,
      direction: 'OUTBOUND',
      type,
      body,
      mediaUrl: 'url' in msg ? msg.url : msg.type === 'template' ? msg.header?.url : null,
      templateName: msg.type === 'template' ? msg.name : null,
      senderUserId: opts.userId ?? null,
      status: 'QUEUED',
      meta: { scope: creds.scope, ...(opts.meta ?? {}), waAccountId: String(creds.values.businessAccountId) } as Prisma.InputJsonValue,
    };
    const record =
      allowance && allowance !== 'exempt'
        ? await this.prisma.$transaction(async (tx) => {
            const accountId = String(creds.values.businessAccountId);
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wa-free-tier:${accountId}`}))`;
            const attempts = await tx.message.count({
              where: {
                direction: 'OUTBOUND',
                type: { in: ['TEXT', 'IMAGE', 'DOCUMENT', 'VIDEO', 'AUDIO'] },
                createdAt: { gte: allowance.since },
                conversation: { channel: 'WHATSAPP' },
                OR: [{ conversation: { organizationId: orgId } }, { meta: { path: ['waAccountId'], equals: accountId } }],
              },
            });
            if (allowance.providerUsage + attempts >= META_FREE_SERVICE_LIMIT) throw freeOnlyError();
            return tx.message.create({ data: messageData });
          })
        : await this.prisma.message.create({ data: messageData });
    const payload: Record<string, unknown> = { to: phoneForWhatsApp(phone) };
    if (msg.type === 'text') Object.assign(payload, { type: 'text', text: { body: msg.text, preview_url: true } });
    else if (msg.type === 'template')
      Object.assign(payload, {
        type: 'template',
        template: {
          name: msg.name,
          language: { code: msg.language },
          components: [
            ...(msg.header ? [{ type: 'header', parameters: [{ type: msg.header.type, [msg.header.type]: media }] }] : []),
            ...(msg.params.length ? [{ type: 'body', parameters: msg.params.map((p) => ({ type: 'text', text: p })) }] : []),
          ],
        },
      });
    else {
      const isRendition = msg.type === 'image' && msg.url.startsWith(env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/media/property-photo/');
      const url = isRendition ? msg.url + (msg.url.includes('?') ? '&' : '?') + 'format=jpeg' : msg.url;
      Object.assign(payload, {
        type: msg.type,
        [msg.type]: { ...(isRendition ? { link: url } : media), ...(msg.type !== 'audio' && msg.caption ? { caption: msg.caption } : {}) },
      });
    }

    try {
      const externalId = await this.graphSend(creds.values, payload);
      const saved = await this.prisma.message.update({ where: { id: record.id }, data: { status: 'SENT', externalId } });
      await this.touchConversation(conv.id, body, false);
      if (opts.leadId && conv.organizationId) {
        await this.prisma.activity.create({
          data: {
            organizationId: conv.organizationId,
            leadId: opts.leadId,
            userId: opts.userId ?? null,
            type: 'WHATSAPP',
            content: `📤 ${body.slice(0, 500)}`,
          },
        });
        await this.prisma.lead.update({ where: { id: opts.leadId }, data: { lastActivityAt: new Date() } });
        await this.prisma.lead.updateMany({ where: { id: opts.leadId, firstResponseAt: null }, data: { firstResponseAt: new Date() } });
      }
      this.emit(conv.organizationId, 'wa:message', { conversationId: conv.id, message: saved });
      return saved;
    } catch (e) {
      const failed = await this.prisma.message.update({ where: { id: record.id }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 500) } });
      this.emit(conv.organizationId, 'wa:message', { conversationId: conv.id, message: failed });
      throw e;
    }
  }

  private async touchConversation(id: string, preview: string, inbound: boolean) {
    await this.prisma.conversation.update({
      where: { id },
      data: { lastMessageAt: new Date(), lastPreview: preview.slice(0, 140), ...(inbound ? { lastInboundAt: new Date(), unreadCount: { increment: 1 } } : {}) },
    });
  }

  private emit(orgId: string | null, event: string, data: unknown) {
    const conversationId = (data as { conversationId?: string } | null)?.conversationId;
    if (orgId && conversationId) void this.realtime.toConversation(orgId, conversationId, event, data);
    else if (orgId) this.realtime.toOrg(orgId, event, data);
    else this.realtime.toAdmins(event, data);
  }

  // ------------------------------------------------------------------ webhook
  verifySignature(appSecret: string | undefined, rawBody: Buffer | undefined, header: string | undefined) {
    // Never accept a provider callback without a configured secret. A missing
    // integration credential is a setup error, not a reason to bypass Meta's
    // HMAC verification in a different launch mode.
    if (!appSecret) return false;
    if (!rawBody || !header?.startsWith('sha256=')) return false;
    const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(header.slice(7));
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async resolveWebhookTarget(key: string): Promise<{ orgId: string | null; values: IntegrationValues | null; verifyToken: string | null }> {
    if (key === 'platform') {
      const v = await this.settings.resolve('whatsapp_platform');
      return { orgId: null, values: v, verifyToken: v ? String(v.verifyToken) : null };
    }
    const org = await this.prisma.organization.findUnique({ where: { webhookKey: key } });
    if (!org) throw new NotFoundException();
    return { orgId: org.id, values: await this.settings.resolve('whatsapp', org.id), verifyToken: this.orgVerifyToken(org.webhookKey) };
  }

  async handleWebhook(key: string, body: any) {
    const target = await this.resolveWebhookTarget(key);
    const externalId = `${key}:${sha256(JSON.stringify(body))}`;
    const event = await this.prisma.webhookEvent.upsert({
      where: { provider_externalId: { provider: 'whatsapp', externalId } },
      create: { provider: 'whatsapp', organizationId: target.orgId, externalId, payload: body as Prisma.InputJsonValue },
      update: {},
    });
    if (event.status !== 'PROCESSED') await this.jobs.enqueue('whatsapp.event', { eventId: event.id }, { key: `whatsapp:${event.id}`, repeat: true });
  }
  private async processEvent(eventId: string) {
    const event = await this.prisma.webhookEvent.findUniqueOrThrow({ where: { id: eventId } });
    if (event.status === 'PROCESSED') return;
    const target = { orgId: event.organizationId };
    const featureNumber = target.orgId ? (await this.settings.resolve('whatsapp', target.orgId))?.phoneNumberId : null;
    const body: any = event.payload;
    try {
      let unmatchedReceipt: UnmatchedWhatsAppReceiptError | null = null;
      for (const entry of body?.entry ?? []) {
        for (const change of entry?.changes ?? []) {
          const value = change?.value ?? {};
          const businessPhone = value.metadata?.display_phone_number;
          const contacts: any[] = value.contacts ?? [];
          const verifiedFirmNumber = !!featureNumber && String(featureNumber) === String(value.metadata?.phone_number_id);
          for (const m of value.messages ?? [])
            await this.onInbound(target.orgId, m, contacts.find((c) => c.wa_id === m.from)?.profile?.name, businessPhone, verifiedFirmNumber);
          for (const s of value.statuses ?? []) {
            try {
              await this.onStatus(s, target.orgId);
            } catch (error) {
              if (!(error instanceof UnmatchedWhatsAppReceiptError)) throw error;
              unmatchedReceipt = error;
            }
          }
        }
      }
      if (unmatchedReceipt) throw unmatchedReceipt;
      await this.prisma.webhookEvent.update({ where: { id: eventId }, data: { status: 'PROCESSED', processedAt: new Date(), error: null } });
    } catch (error) {
      await this.prisma.webhookEvent.update({ where: { id: eventId }, data: { status: 'FAILED', error: (error as Error).message.slice(0, 500) } });
      throw error;
    }
  }

  isHousingLeadMessage(text: string): boolean {
    if (!text) return false;
    const lower = text.toLowerCase();
    return (
      lower.includes('housing.com') ||
      lower.includes('proptiger.com') ||
      lower.includes('housing') ||
      lower.includes('pahal.housing') ||
      /housing\s*lead/i.test(lower) ||
      /housing\s*rent/i.test(lower) ||
      /housing\s*buy/i.test(lower)
    );
  }

  private async onInbound(orgId: string | null, m: any, profileName?: string, businessPhone?: string, verifiedFirmNumber = false) {
    if (!m.id || typeof m.id !== 'string' || !/^[0-9]{10,15}$/.test(String(m.from))) throw new BadRequestException('Malformed WhatsApp message');
    if (await this.prisma.message.findUnique({ where: { externalId: m.id } })) return;
    const fromPhone = String(m.from).replace(/^\+/, '');
    const cleanBiz = businessPhone ? String(businessPhone).replace(/^\+/, '') : '';

    // If sent from the business number itself (coexistence outbound from phone), do NOT treat as inbound client message
    if (cleanBiz && fromPhone === cleanBiz) {
      const recipient = m.recipient_id || m.to;
      if (recipient && orgId) {
        const recipientPhone = `+${String(recipient).replace(/^\+/, '')}`;
        const conv = await this.conversationFor(orgId, recipientPhone, {});
        const bodyText = m.text?.body ?? `[${m.type ?? 'message'}]`;
        await this.prisma.message
          .create({
            data: {
              conversationId: conv.id,
              direction: 'OUTBOUND',
              type: m.type === 'text' ? 'TEXT' : 'DOCUMENT',
              body: bodyText,
              status: 'SENT',
              externalId: m.id,
              meta: { raw: m, source: 'coexistence' } as Prisma.InputJsonValue,
            },
          })
          .catch(() => undefined);
        await this.touchConversation(conv.id, bodyText, false);
        this.emit(orgId, 'wa:message', { conversationId: conv.id });
      }
      return;
    }
    const phone = `+${m.from}`;
    let text = '';
    let type: MessageType = 'TEXT';
    let mediaUrl: string | null = null;
    switch (m.type) {
      case 'text':
        text = m.text?.body ?? '';
        break;
      case 'button':
        text = m.button?.text ?? '';
        break;
      case 'interactive':
        text = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
        break;
      case 'location':
        type = 'LOCATION';
        text = `📍 ${m.location?.name ?? ''} ${m.location?.latitude},${m.location?.longitude}`;
        break;
      case 'image':
      case 'document':
      case 'video':
      case 'audio':
        type = m.type.toUpperCase();
        text = m[m.type]?.caption ?? `[${m.type}]`;
        mediaUrl = m[m.type]?.id ? `wa-media:${m[m.type].id}` : null;
        break;
      default:
        text = `[${m.type}]`;
    }

    // "BrokerIQ OTP <code>": a landlord/tenant asking for their confirmation OTP — answered by the rentals module, not a new lead.
    const otpAsk = orgId ? OTP_REQUEST.exec(text) : null;
    let leadId: string | null = null;
    if (orgId && otpAsk) {
      const existing = await this.prisma.lead.findUnique({
        where: { organizationId_phone: { organizationId: orgId, phone: normalizeIndianPhone(phone) ?? phone } },
      });
      leadId = existing?.id ?? null;
    } else if (orgId) {
      const existing = await this.prisma.lead.findUnique({
        where: { organizationId_phone: { organizationId: orgId, phone: normalizeIndianPhone(phone) ?? phone } },
      });
      if (existing) {
        if (existing.source === 'HOUSING') {
          leadId = existing.id;
        } else if (this.isHousingLeadMessage(text)) {
          leadId = existing.id;
          await this.prisma.lead.update({ where: { id: existing.id }, data: { source: 'HOUSING' } });
        }
      } else if (this.isHousingLeadMessage(text)) {
        const { lead } = await this.leads.ingest({
          orgId,
          name: profileName ?? null,
          phone,
          source: 'HOUSING',
          sourceRef: m.id,
          sourceDetail: 'Housing.com WhatsApp Lead',
          message: text,
        });
        leadId = lead.id;
      }
      // Personal chats without Housing context will not create leads (leadId remains null)
    }
    const conv = await this.conversationFor(orgId, phone, { name: profileName, leadId });
    if (mediaUrl && orgId) {
      try {
        mediaUrl = await this.retrieveMedia(mediaUrl.slice('wa-media:'.length), orgId);
      } catch (error) {
        if (!(error instanceof OversizedWhatsAppMediaError)) throw error;
        mediaUrl = null;
        text += '\nAttachment exceeds the 12 MiB download limit.';
      }
    }
    let saved;
    try {
      saved = await this.prisma.$transaction(async (tx) => {
        const message = await tx.message.create({
          data: {
            conversationId: conv.id,
            direction: 'INBOUND',
            type,
            body: text,
            mediaUrl,
            status: 'RECEIVED',
            externalId: m.id,
            meta: { raw: m } as Prisma.InputJsonValue,
          },
        });
        if (orgId && verifiedFirmNumber && !otpAsk && !leadId && (type === 'TEXT' || type === 'IMAGE')) {
          await tx.job.create({
            data: { type: surveyIntakeJob, payload: { orgId, organizationId: orgId, messageId: message.id }, key: surveyIntakeJob + ':' + message.id },
          });
        }
        return message;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
      throw error;
    }
    await this.touchConversation(conv.id, text, true);
    if (leadId && orgId) {
      await this.prisma.activity.create({ data: { organizationId: orgId, leadId, type: 'WHATSAPP', content: `📥 ${text.slice(0, 500)}` } });
      const lead = await this.prisma.lead.update({ where: { id: leadId }, data: { lastActivityAt: new Date() } });
      const title = `💬 ${profileName ?? lead.name}: ${text.slice(0, 60)}`;
      const senderUser = await this.prisma.user.findFirst({
        where: { organizationId: orgId, phone: { in: [phone, normalizeIndianPhone(phone) ?? phone] } },
        select: { id: true },
      });
      if (lead.assignedToId && lead.assignedToId !== senderUser?.id) {
        await this.notifications.notify(lead.assignedToId, {
          kind: 'NEW_MESSAGE',
          title,
          link: `/broker/inbox?c=${conv.id}`,
          data: { messageId: saved.id, conversationId: conv.id },
        });
      } else {
        await this.notifications.notifyOrg(
          orgId,
          { kind: 'NEW_MESSAGE', title, link: `/broker/inbox?c=${conv.id}`, data: { messageId: saved.id, conversationId: conv.id } },
          { adminsOnly: true, excludeUserId: senderUser?.id },
        );
      }
    }
    this.emit(orgId, 'wa:message', { conversationId: conv.id, message: saved });
    this.events.emit('message.inbound', { conversationId: conv.id, messageId: saved.id, orgId, leadId });
    if (orgId && otpAsk) this.events.emit('whatsapp.otp_request', { orgId, phone, code: otpAsk[1].toUpperCase() });
    if (orgId && isWhatsAppOptOut(text)) {
      await this.prisma.whatsAppBroadcastContact.updateMany({
        where: { organizationId: orgId, phone: phoneForWhatsApp(phone), optedOutAt: null },
        data: { optedOutAt: new Date() },
      });
    }
    if (orgId && leadId) await this.handleOptOut(orgId, leadId, phone, text).catch((e) => this.logger.warn(`opt-out: ${(e as Error).message}`));
  }

  /** "STOP" stops campaign messages to this lead; "START" turns them back on. Confirmation is free (inside the 24h window). */
  private async handleOptOut(orgId: string, leadId: string, phone: string, text: string) {
    const word = text
      .trim()
      .toLowerCase()
      .replace(/[.!]+$/, '');
    const stop = isWhatsAppOptOut(word);
    const start = ['start', 'शुरू', 'shuru'].includes(word);
    if (!stop && !start) return;
    await this.prisma.lead.update({ where: { id: leadId }, data: { optedOutAt: stop ? new Date() : null } });
    await this.prisma.activity.create({
      data: {
        organizationId: orgId,
        leadId,
        type: 'SYSTEM',
        content: stop ? '🔕 Lead ने campaign messages बंद करवाए (STOP)' : '🔔 Lead ने messages फिर शुरू किए (START)',
      },
    });
    const reply = stop
      ? 'ठीक है, अब आपको हमारे offers/updates नहीं भेजे जाएँगे। दोबारा शुरू करने के लिए START लिखें।'
      : 'ठीक है, आपको फिर से नई properties और updates भेजे जाएँगे। बंद करने के लिए STOP लिखें।';
    await this.send(orgId, phone, { type: 'text', text: reply }, { leadId, ownNumberOnly: true }).catch(() => undefined);
  }

  private async retrieveMedia(mediaId: string, orgId: string) {
    if (!/^[0-9]+$/.test(mediaId)) throw new BadRequestException('Invalid WhatsApp media id');
    const creds = await this.requireCreds(orgId);
    const headers = { Authorization: `Bearer ${creds.values.accessToken}` };
    const metadata = await fetch(`${GRAPH}/${mediaId}`, { headers, signal: AbortSignal.timeout(15000) });
    if (!metadata.ok) throw new IntegrationFailedException('whatsapp', 'Media lookup failed');
    const details: any = await metadata.json();
    const url = new URL(details.url);
    if (
      url.protocol !== 'https:' ||
      !['facebook.com', 'fbcdn.net', 'fbsbx.com'].some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
    )
      throw new BadRequestException('Unexpected media host');
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!response.ok || !response.body) throw new IntegrationFailedException('whatsapp', 'Media download failed');
    const max = 12 * 1024 * 1024;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body as any) {
      size += chunk.length;
      if (size > max) throw new OversizedWhatsAppMediaError('WhatsApp media exceeds 12MB');
      chunks.push(Buffer.from(chunk));
    }
    const key = await this.storage.putSource(Buffer.concat(chunks), details.mime_type ?? 'application/octet-stream', orgId);
    return `${env().PUBLIC_API_URL.replace(/\/$/, '')}/api/media/f/${key}`;
  }

  private async onStatus(s: any, orgId: string | null) {
    const map = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' } as const;
    const status = map[s.status as keyof typeof map];
    if (!status || typeof s.id !== 'string' || !s.id) return;
    // A receipt contains neither the message body nor proof of another firm's identity.
    // Never create a conversation/message by matching a recipient or the first active firm.
    const changed = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Message" WHERE "externalId"=${s.id} FOR UPDATE`;
      if (!rows.length) throw new UnmatchedWhatsAppReceiptError('WhatsApp receipt has no recorded outbound message; retained for retry');
      const msg = await tx.message.findUnique({ where: { id: rows[0].id }, include: { conversation: true } });
      if (!msg || msg.direction !== 'OUTBOUND' || msg.conversation.channel !== 'WHATSAPP') return null;
      const scope = (msg.meta as { scope?: string } | null)?.scope;
      if (orgId ? msg.conversation.organizationId !== orgId : msg.conversation.organizationId !== null && scope !== 'platform') return null;
      const order = ['QUEUED', 'SENT', 'DELIVERED', 'READ'];
      if (status === 'FAILED') {
        if (['DELIVERED', 'READ', 'FAILED'].includes(msg.status)) return null;
      } else if (order.indexOf(status) <= order.indexOf(msg.status)) return null;
      const updated = await tx.message.update({
        where: { id: msg.id },
        data: { status, error: status === 'FAILED' ? String(s.errors?.[0]?.title ?? 'Failed').slice(0, 500) : null },
      });
      if (
        (status === 'DELIVERED' || status === 'READ') &&
        msg.senderUserId &&
        msg.conversation.leadId &&
        (msg.type === 'IMAGE' || msg.body?.includes('https://'))
      ) {
        await tx.job.createMany({
          data: [
            { type: 'whatsapp.photo-stage', payload: { messageId: msg.id, orgId: msg.conversation.organizationId }, key: 'whatsapp-photo-stage:' + msg.id },
          ],
          skipDuplicates: true,
        });
      }
      return { orgId: msg.conversation.organizationId, conversationId: msg.conversationId, messageId: msg.id, status: updated.status };
    });
    if (changed) this.emit(changed.orgId, 'wa:status', { conversationId: changed.conversationId, messageId: changed.messageId, status: changed.status });
  }

  // ------------------------------------------------------------------ templates
  async syncTemplates(orgId: string) {
    const c = await this.requireCreds(orgId);
    if (c.scope !== 'organization') throw new ForbiddenException('Templates sync के लिए अपना WhatsApp number connect करें');
    const res = await fetch(`${GRAPH}/${c.values.businessAccountId}/message_templates?limit=200&fields=name,language,status,category,components`, {
      headers: { Authorization: `Bearer ${c.values.accessToken}` },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new IntegrationFailedException('whatsapp', data?.error?.message ?? `Meta ${res.status}`);
    for (const t of data.data ?? []) {
      const bodyText = (t.components ?? []).find((c: any) => c.type === 'BODY')?.text ?? null;
      await this.prisma.whatsAppTemplate.upsert({
        where: { organizationId_name_language: { organizationId: orgId, name: t.name, language: t.language } },
        create: {
          organizationId: orgId,
          name: t.name,
          language: t.language,
          status: t.status,
          category: t.category,
          body: bodyText,
          components: t.components,
          externalId: t.id,
        },
        update: { status: t.status, category: t.category, body: bodyText, components: t.components, externalId: t.id },
      });
    }
    return this.prisma.whatsAppTemplate.findMany({ where: { organizationId: orgId }, orderBy: { name: 'asc' } });
  }
}
