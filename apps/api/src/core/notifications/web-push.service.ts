import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import webpush from 'web-push';
import { PrismaService } from '../../prisma/prisma.service';
import { CryptoService } from '../settings/crypto.service';
import { env } from '../../config/env';
import { FeaturesService } from '../features/features.service';

const KEY = 'webpush.vapid';
const pushEndpoint = (value: string) => {
  try {
    const url = new URL(value);
    const host = url.hostname;
    const supported = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'notify.windows.com'].some(
      (domain) => host === domain || host.endsWith('.' + domain),
    );
    return supported && url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash ? url.href : null;
  } catch {
    return null;
  }
};
const endpointId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');
const keyBytes = (value: unknown, size: number) => typeof value === 'string' && /^[\w-]+={0,2}$/.test(value) && Buffer.from(value, 'base64url').length === size;

/**
 * Browser push for the website (PWA), free and without any third-party service: VAPID keys are generated on first
 * use and kept in SystemSetting (private key encrypted). Subscriptions live in PushToken with platform "web".
 */
@Injectable()
export class WebPushService {
  private readonly logger = new Logger(WebPushService.name);
  private keys?: { publicKey: string; privateKey: string };
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly features: FeaturesService,
  ) {}

  async vapid() {
    if (this.keys) return this.keys;
    this.keys = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY}))`;
      const row = await tx.systemSetting.findUnique({ where: { key: KEY } });
      const stored = row?.value as { publicKey: string; privateKeyEnc: string } | undefined;
      if (stored) return { publicKey: stored.publicKey, privateKey: this.crypto.decrypt(stored.privateKeyEnc) };
      const generated = webpush.generateVAPIDKeys();
      await tx.systemSetting.create({
        data: { key: KEY, value: { publicKey: generated.publicKey, privateKeyEnc: this.crypto.encrypt(generated.privateKey) } },
      });
      return generated;
    });
    return this.keys;
  }

  async publicKey() {
    return (await this.vapid()).publicKey;
  }

  async enroll(userId: string, sessionId: string | undefined, raw: string) {
    if (!sessionId) throw new ForbiddenException('Sign in again to enable browser notifications');
    await this.features.assertEnabled('web_push');
    let stored: unknown;
    try {
      stored = JSON.parse(raw);
    } catch {
      throw new BadRequestException('Invalid push subscription');
    }
    const sub = stored as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
    const endpoint = typeof sub?.endpoint === 'string' ? pushEndpoint(sub.endpoint) : null;
    if (!endpoint || !keyBytes(sub?.keys?.p256dh, 65) || !keyBytes(sub?.keys?.auth, 16)) throw new BadRequestException('Invalid push subscription');
    const hash = endpointId(endpoint);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId + ':sessions'}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'web-push:' + hash}))`;
      if (!(await tx.refreshToken.count({ where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } } })))
        throw new ForbiddenException('Sign in again to enable browser notifications');
      const endpointRow = await tx.pushToken.findUnique({ where: { webEndpointHash: hash } });
      if (endpointRow && endpointRow.userId !== userId && endpointRow.webSessionId) {
        const sameSecret = JSON.parse(endpointRow.token).keys.auth === sub?.keys?.auth;
        if (!sameSecret) throw new ForbiddenException('Renew the browser subscription to switch accounts');
      }
      const token = JSON.stringify({ endpoint, keys: { p256dh: sub!.keys!.p256dh, auth: sub!.keys!.auth } });
      await tx.pushToken.deleteMany({
        where: {
          platform: 'web',
          OR: [
            { webSessionId: sessionId, webEndpointHash: { not: hash } },
            { webEndpointHash: null, token: { in: [token, raw] } },
          ],
        },
      });
      await tx.pushToken.upsert({
        where: { webEndpointHash: hash },
        create: { token, platform: 'web', userId, webSessionId: sessionId, webEndpointHash: hash },
        update: { token, userId, webSessionId: sessionId },
      });
    });
    return { ok: true };
  }

  async state(userId: string, sessionId?: string) {
    return { enabled: !!sessionId && Boolean(await this.prisma.pushToken.count({ where: { userId, webSessionId: sessionId, platform: 'web' } })) };
  }

  async disable(userId: string, sessionId?: string) {
    if (sessionId) await this.prisma.pushToken.deleteMany({ where: { userId, webSessionId: sessionId, platform: 'web' } });
    return { ok: true };
  }

  async send(
    userIds: string[],
    title: string,
    body: string,
    data: Record<string, unknown> = {},
    recipients: Record<string, { notificationId: string; recipientUserId: string }> = {},
    throwOnFailure = false,
  ) {
    if (!(await this.features.isEnabled('web_push'))) return 0;
    const subs = await this.prisma.pushToken.findMany({
      where: {
        userId: { in: userIds },
        platform: 'web',
        webSession: { revokedAt: null, expiresAt: { gt: new Date() } },
        user: { status: 'ACTIVE', deletedAt: null },
      },
    });
    if (!subs.length) return 0;
    const { publicKey, privateKey } = await this.vapid();
    const subject = env().PUBLIC_WEB_URL.startsWith('https://') ? env().PUBLIC_WEB_URL : 'mailto:support@brokeriq.in';
    let sent = 0;
    let failed = false;
    for (const s of subs) {
      try {
        const payload = JSON.stringify({
          title,
          body,
          link: typeof data.link === 'string' ? data.link : '/',
          kind: data.kind ?? null,
          ...recipients[s.userId],
        });
        const current = await this.prisma.pushToken.count({
          where: {
            id: s.id,
            userId: s.userId,
            webSessionId: s.webSessionId,
            updatedAt: s.updatedAt,
            webSession: { revokedAt: null, expiresAt: { gt: new Date() } },
          },
        });
        if (!current) continue;
        await webpush.sendNotification(JSON.parse(s.token), payload, {
          vapidDetails: { subject, publicKey, privateKey },
          TTL: 24 * 3600,
          urgency: 'normal',
          timeout: 15000,
        });
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        // Gone / not found / bad subscription: the browser unsubscribed — forget it.
        if (status === 404 || status === 410 || status === 400 || e instanceof SyntaxError)
          await this.prisma.pushToken.deleteMany({ where: { id: s.id, userId: s.userId, updatedAt: s.updatedAt } }).catch(() => undefined);
        else {
          failed = true;
          this.logger.warn(`web push failed (${status ?? '-'}): ${(e as Error).message}`);
        }
      }
    }
    if (throwOnFailure && failed) throw new Error('Web push not fully accepted');
    return sent;
  }
}
