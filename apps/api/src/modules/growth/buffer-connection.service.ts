import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../core/settings/settings.service';
import { CryptoService } from '../../core/settings/crypto.service';
import { AccessService } from '../../core/access/access.service';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { env } from '../../config/env';
import type { RequestUser } from '../../common/decorators';
import { SocialActorService } from './social-actor.service';
import { bufferChannels, bufferOrganizations } from './buffer.client';

const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const key = 'social.buffer.connection';
export const BUFFER_SCOPES = ['account:read', 'posts:read', 'posts:write', 'assets:read', 'assets:write', 'offline_access'];
const connectionSchema = z.object({
  connectionId: z.uuid(),
  clientFingerprint: z.string(),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
  organizationId: z.string().nullable(),
  organizations: z.array(z.object({ id: z.string(), name: z.string() })),
  enabled: z.boolean(),
});
type Connection = z.infer<typeof connectionSchema>;
@Injectable()
export class BufferConnectionService {
  constructor(
    private readonly db: PrismaService,
    private readonly settings: SettingsService,
    private readonly crypto: CryptoService,
    private readonly actors: SocialActorService,
    private readonly access: AccessService,
  ) {}
  redirectUri() {
    const u = new URL(env().PUBLIC_API_URL);
    u.pathname = '/api/webhooks/social/buffer/callback';
    u.search = '';
    u.hash = '';
    if (u.protocol !== 'https:') throw new BadRequestException('Buffer OAuth callback requires HTTPS, including local development');
    return u.toString();
  }
  private async client() {
    const c = await this.settings.resolve('buffer_oauth');
    if (!c || typeof c.clientId !== 'string' || typeof c.clientSecret !== 'string') throw new IntegrationNotConfiguredException('buffer_oauth');
    return { clientId: c.clientId, clientSecret: c.clientSecret };
  }
  private async admin(user: Pick<RequestUser, 'id' | 'orgId'>) {
    const a = await this.actors.current(user, 'sync');
    if (!this.actors.fullAdmin(a, 'sync')) throw new ForbiddenException('A firm Admin must connect this account');
    const full = await this.db.user.findUniqueOrThrow({ where: { id: a.id } });
    await this.access.assertAllowed({ id: a.id, role: full.role, orgId: a.orgId, email: full.email! }, 'connectors');
    return full;
  }
  private async read(orgId: string) {
    const stored = await this.db.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key } } });
    if (!stored) return null;
    const data = stored.value as { enc?: string };
    try {
      return connectionSchema.parse(JSON.parse(this.crypto.decrypt(data.enc!)));
    } catch {
      throw new ConflictException('Social connection must be authorized again');
    }
  }
  private async write(tx: Prisma.TransactionClient, orgId: string, data: Connection, userId?: string) {
    const value = { enc: this.crypto.encrypt(JSON.stringify(data)) };
    await tx.orgSetting.upsert({
      where: { organizationId_key: { organizationId: orgId, key } },
      create: { organizationId: orgId, key, value, updatedById: userId },
      update: { value, ...(userId ? { updatedById: userId } : {}) },
    });
  }
  async status(user: Pick<RequestUser, 'id' | 'orgId'>) {
    const a = await this.actors.current(user),
      s = await this.read(a.orgId);
    return {
      connected: !!s?.enabled,
      selectedOrganization: s?.organizations.find((o) => o.id === s.organizationId) ?? null,
      organizations: this.actors.fullAdmin(a, 'sync') ? (s?.organizations ?? []) : [],
      canManage: this.actors.fullAdmin(a, 'sync'),
      clientConfigured: !!(await this.settings.resolve('buffer_oauth')),
      settingsPath: '/admin/settings?key=buffer_oauth',
      freeLimits: { channels: 3, queuedPerChannel: 10 },
    };
  }
  async begin(user: RequestUser, sessionId: string | undefined, native = false) {
    const a = await this.admin(user);
    if (!sessionId) throw new ForbiddenException('A current device session is required');
    const client = await this.client(),
      state = randomBytes(32).toString('base64url'),
      verifier = randomBytes(48).toString('base64url');
    await this.db.socialAuthorization.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.db.socialAuthorization.create({
      data: {
        id: digest(state),
        returnTo: native ? 'native' : 'web',
        organizationId: user.orgId!,
        actorId: a.id,
        sessionId,
        sessionVersion: a.sessionVersion,
        verifierEnc: this.crypto.encrypt(verifier),
        clientFingerprint: digest(client),
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    const url = new URL('https://auth.buffer.com/auth');
    url.search = new URLSearchParams({
      client_id: client.clientId,
      redirect_uri: this.redirectUri(),
      response_type: 'code',
      scope: BUFFER_SCOPES.join(' '),
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'consent',
    }).toString();
    return { authorizationUrl: url.toString(), expiresInSeconds: 600 };
  }
  private async token(client: { clientId: string; clientSecret: string }, fields: Record<string, string>) {
    try {
      const res = await fetch('https://auth.buffer.com/token', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, ...fields }),
      });
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > 64000) throw new Error();
      const reader = res.body?.getReader();
      if (!reader) throw new Error();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 64000) throw new Error();
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      const body = Buffer.concat(chunks).toString('utf8');
      return z
        .object({
          access_token: z.string().min(1),
          refresh_token: z.string().min(1),
          expires_in: z.number().positive().max(86400),
          scope: z.string().optional(),
        })
        .parse(JSON.parse(body));
    } catch {
      throw new BadRequestException('Buffer authorization failed. Reconnect from Social publishing.');
    }
  }
  async callbackIsNative(state: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(state)) return false;
    const row = await this.db.socialAuthorization.findUnique({ where: { id: digest(state) }, select: { returnTo: true } });
    return row?.returnTo === 'native';
  }
  async complete(state: string, code: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !code || code.length > 4096) throw new BadRequestException('Invalid authorization response');
    const attempt = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social-oauth:${digest(state)}`}))`;
      const row = await tx.socialAuthorization.findUnique({ where: { id: digest(state) } });
      if (!row || row.consumedAt || row.expiresAt <= new Date()) throw new BadRequestException('Authorization expired or already used');
      const actor = await this.admin({ id: row.actorId, orgId: row.organizationId });
      if (
        actor.sessionVersion !== row.sessionVersion ||
        !(await tx.refreshToken.findFirst({
          where: { id: row.sessionId, userId: row.actorId, sessionVersion: row.sessionVersion, revokedAt: null, expiresAt: { gt: new Date() } },
        }))
      )
        throw new ForbiddenException('Device session changed');
      await tx.socialAuthorization.update({ where: { id: row.id }, data: { consumedAt: new Date() } });
      return row;
    });
    const client = await this.client();
    if (digest(client) !== attempt.clientFingerprint) throw new ConflictException('Client changed; start a new connection');
    const token = await this.token(client, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(),
      code_verifier: this.crypto.decrypt(attempt.verifierEnc),
    });
    if (!BUFFER_SCOPES.every((s) => new Set((token.scope ?? '').split(' ')).has(s)))
      throw new ForbiddenException('Authorize all required publishing and media scopes');
    const organizations = await bufferOrganizations(token.access_token);
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social:${attempt.organizationId}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${attempt.actorId} FOR UPDATE`;
      const actor = await this.admin({ id: attempt.actorId, orgId: attempt.organizationId });
      if (
        actor.sessionVersion !== attempt.sessionVersion ||
        !(await tx.refreshToken.findFirst({
          where: { id: attempt.sessionId, userId: actor.id, sessionVersion: attempt.sessionVersion, revokedAt: null, expiresAt: { gt: new Date() } },
        }))
      )
        throw new ForbiddenException('Device session changed');
      await this.write(
        tx,
        attempt.organizationId,
        {
          connectionId: randomUUID(),
          clientFingerprint: attempt.clientFingerprint,
          accessToken: token.access_token,
          refreshToken: token.refresh_token,
          expiresAt: Date.now() + token.expires_in * 1000,
          organizationId: null,
          organizations,
          enabled: true,
        },
        actor.id,
      );
      await tx.socialBrand.updateMany({
        where: { organizationId: attempt.organizationId, provider: 'buffer' },
        data: { enabled: false, revision: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          organizationId: attempt.organizationId,
          action: 'social.buffer.connected',
          entity: 'Integration',
          entityId: 'buffer',
          meta: { scopes: BUFFER_SCOPES },
        },
      });
    });
    return { connected: true, native: attempt.returnTo === 'native' };
  }
  async credentials(orgId: string, selected = true) {
    const claim = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social-buffer-token:${orgId}`}))`;
      const s = await this.read(orgId);
      if (!s?.enabled || (selected && !s.organizationId)) throw new IntegrationNotConfiguredException('buffer');
      const client = await this.client();
      if (digest(client) !== s.clientFingerprint) throw new ConflictException('Social OAuth app changed; reconnect');
      if (s.expiresAt >= Date.now() + 60000) return { s, client, refresh: false };
      // Durable single-use claim. Other workers fail closed while a refresh is in progress.
      await this.write(tx, orgId, { ...s, enabled: false });
      return { s, client, refresh: true };
    });
    let s = claim.s;
    if (claim.refresh) {
      const t = await this.token(claim.client, { grant_type: 'refresh_token', refresh_token: s.refreshToken });
      const next = { ...s, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000, enabled: true };
      await this.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social-buffer-token:${orgId}`}))`;
        const current = await this.read(orgId);
        if (!current || current.enabled || current.connectionId !== s.connectionId || current.refreshToken !== s.refreshToken)
          throw new ConflictException('Social connection changed during refresh');
        await this.write(tx, orgId, next);
      });
      s = next;
    }
    return { accessToken: s.accessToken, organizationId: s.organizationId ?? '', connectionId: s.connectionId, organizations: s.organizations };
  }
  async select(user: RequestUser, organizationId: string) {
    const a = await this.admin(user),
      c = await this.credentials(user.orgId!, false);
    const available = await bufferOrganizations(c.accessToken);
    if (!available.some((o) => o.id === organizationId)) throw new BadRequestException('Choose one of your authorized Buffer organizations');
    await bufferChannels({ ...c, organizationId });
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social:${user.orgId}`}))`;
      const s = await this.read(user.orgId!);
      if (!s || s.connectionId !== c.connectionId) throw new ConflictException('Connection changed; reload');
      await this.write(tx, user.orgId!, { ...s, organizationId, organizations: available }, a.id);
      await tx.socialBrand.updateMany({ where: { organizationId: user.orgId!, provider: 'buffer' }, data: { enabled: false, revision: { increment: 1 } } });
    });
    return this.status(user);
  }
  async disconnect(user: RequestUser) {
    const a = await this.admin(user);
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social:${user.orgId}`}))`;
      await tx.orgSetting.deleteMany({ where: { organizationId: user.orgId!, key } });
      await tx.socialBrand.updateMany({ where: { organizationId: user.orgId!, provider: 'buffer' }, data: { enabled: false, revision: { increment: 1 } } });
      await tx.auditLog.create({
        data: {
          actorId: a.id,
          actorRole: a.role,
          organizationId: user.orgId!,
          action: 'social.buffer.disconnected',
          entity: 'Integration',
          entityId: 'buffer',
        },
      });
    });
    return { connected: false };
  }
}
