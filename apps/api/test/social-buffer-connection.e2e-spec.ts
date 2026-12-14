import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { ModulesService } from '../src/core/features/modules.service';
import { CryptoService } from '../src/core/settings/crypto.service';
import { BufferConnectionService, BUFFER_SCOPES } from '../src/modules/growth/buffer-connection.service';
import type { RequestUser } from '../src/common/decorators';
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** PostgreSQL + provider-intercepted OAuth. No token, media or post is sent to a live provider. */
describe('Buffer firm OAuth and single-use refresh boundaries', () => {
  let app: INestApplication,
    db: PrismaService,
    svc: BufferConnectionService,
    settings: SettingsService,
    crypto: CryptoService,
    admin: RequestUser,
    agent: RequestUser,
    sessionId: string;
  let oldPolicy: unknown;
  const client = { clientId: 'isolated-client', clientSecret: 'isolated-client-secret' };
  let request: jest.SpyInstance;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(BufferConnectionService);
    settings = app.get(SettingsService);
    crypto = app.get(CryptoService);
    const modules = app.get(ModulesService);
    oldPolicy = (await modules.all()).social_autopost;
    await modules.save(
      'social_autopost',
      { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] },
      { id: 'test', role: 'SUPER_ADMIN', orgId: null, email: 'test@e2e.test' },
    );
    await settings.save('buffer_oauth', { enabled: true, fields: client }, {});
    jest.spyOn(svc, 'redirectUri').mockReturnValue('https://qa.example.test/api/webhooks/social/buffer/callback');
    const stamp = randomUUID();
    const org = await db.organization.create({ data: { name: 'OAuth isolated firm', slug: 'social-oauth-' + stamp } });
    const u = await db.user.create({ data: { name: 'OAuth Admin', email: stamp + 'admin@e2e.test', role: 'BROKER_ADMIN', organizationId: org.id } }),
      a = await db.user.create({ data: { name: 'OAuth Agent', email: stamp + 'agent@e2e.test', role: 'BROKER_AGENT', organizationId: org.id } });
    admin = { id: u.id, email: u.email!, orgId: org.id, role: u.role };
    agent = { id: a.id, email: a.email!, orgId: org.id, role: a.role };
    sessionId = (await db.refreshToken.create({ data: { userId: u.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } })).id;
  });
  beforeEach(() => {
    request = jest.spyOn(global, 'fetch').mockImplementation(async () => {
      throw new Error('Unexpected external request');
    });
  });
  afterEach(() => request.mockRestore());
  afterAll(async () => {
    jest.restoreAllMocks();
    if (oldPolicy) await app.get(ModulesService).save('social_autopost', oldPolicy, { id: admin.id, role: 'SUPER_ADMIN', orgId: null, email: 'test@e2e.test' });
    await app?.close();
  });
  async function stored(overrides: Record<string, unknown> = {}) {
    const data = {
      connectionId: randomUUID(),
      clientFingerprint: digest(client),
      accessToken: 'isolated-access',
      refreshToken: 'isolated-single-use-refresh',
      expiresAt: Date.now() + 3600000,
      organizationId: 'buffer_org',
      organizations: [{ id: 'buffer_org', name: 'Authorized org' }],
      enabled: true,
      ...overrides,
    };
    await db.orgSetting.upsert({
      where: { organizationId_key: { organizationId: admin.orgId!, key: 'social.buffer.connection' } },
      create: { organizationId: admin.orgId!, key: 'social.buffer.connection', value: { enc: crypto.encrypt(JSON.stringify(data)) } },
      update: { value: { enc: crypto.encrypt(JSON.stringify(data)) } },
    });
    return data;
  }
  const tokenResponse = () =>
    new Response(
      JSON.stringify({ access_token: 'new-isolated-access', refresh_token: 'new-isolated-refresh', expires_in: 3600, scope: BUFFER_SCOPES.join(' ') }),
    );
  it('requires current firm Admin and a current device session', async () => {
    await expect(svc.begin(agent, sessionId)).rejects.toThrow();
    await expect(svc.begin(admin, undefined)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it('creates one-use server PKCE state with minimal scopes and fixed callback', async () => {
    const r = await svc.begin(admin, sessionId),
      url = new URL(r.authorizationUrl);
    expect(url.origin + url.pathname).toBe('https://auth.buffer.com/auth');
    expect(url.searchParams.get('scope')).toBe(BUFFER_SCOPES.join(' '));
    expect(url.searchParams.get('scope')).not.toContain('account:write');
    const state = url.searchParams.get('state')!,
      row = await db.socialAuthorization.findUniqueOrThrow({ where: { id: digest(state) } });
    expect(row.verifierEnc).not.toContain(url.searchParams.get('code_challenge')!);
    expect(row.actorId).toBe(admin.id);
    expect(row.sessionId).toBe(sessionId);
    expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(600000);
  });
  it('binds the native return destination to server-owned authorization state', async () => {
    const r = await svc.begin(admin, sessionId, true);
    const state = new URL(r.authorizationUrl).searchParams.get('state')!;
    expect(await svc.callbackIsNative(state)).toBe(true);
    expect(await svc.callbackIsNative('not-a-state')).toBe(false);
  });
  it('installs encrypted tokens only after consent and leaves organization choice explicit', async () => {
    const r = await svc.begin(admin, sessionId),
      state = new URL(r.authorizationUrl).searchParams.get('state')!;
    request
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { account: { organizations: [{ id: 'buffer_org', name: 'Authorized org' }] } } })));
    await svc.complete(state, 'one-time-authorization-code');
    const record = await db.orgSetting.findUniqueOrThrow({ where: { organizationId_key: { organizationId: admin.orgId!, key: 'social.buffer.connection' } } });
    expect(JSON.stringify(record.value)).not.toContain('new-isolated-access');
    expect(await svc.status(admin)).toMatchObject({ connected: true, selectedOrganization: null, organizations: [{ id: 'buffer_org' }] });
    await expect(svc.credentials(admin.orgId!)).rejects.toThrow();
    await expect(svc.complete(state, 'replayed')).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('rejects an expired or already consumed authorization', async () => {
    const r = await svc.begin(admin, sessionId),
      state = new URL(r.authorizationUrl).searchParams.get('state')!;
    await db.socialAuthorization.update({ where: { id: digest(state) }, data: { expiresAt: new Date(0) } });
    await expect(svc.complete(state, 'code')).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it('checks a revoked device session before provider token exchange', async () => {
    const r = await svc.begin(admin, sessionId),
      state = new URL(r.authorizationUrl).searchParams.get('state')!;
    await db.refreshToken.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    await expect(svc.complete(state, 'code')).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await db.refreshToken.update({ where: { id: sessionId }, data: { revokedAt: null } });
  });
  it('does not expose secrets or organization choices to an ordinary Agent', async () => {
    await stored();
    const status = await svc.status(agent);
    expect(status.organizations).toEqual([]);
    expect(JSON.stringify(status)).not.toMatch(/isolated-access|isolated-single-use-refresh/);
    await expect(svc.select(agent, 'buffer_org')).rejects.toThrow();
  });
  it('rotates a single-use refresh once across concurrent requests', async () => {
    await stored({ expiresAt: 0 });
    request.mockResolvedValue(tokenResponse());
    const results = await Promise.allSettled([svc.credentials(admin.orgId!), svc.credentials(admin.orgId!)]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect((await svc.credentials(admin.orgId!)).accessToken).toBe('new-isolated-access');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('an uncertain refresh leaves the old single-use token disabled and never replays it', async () => {
    await stored({ expiresAt: 0 });
    await expect(svc.credentials(admin.orgId!)).rejects.toThrow();
    await expect(svc.credentials(admin.orgId!)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    expect((await svc.status(admin)).connected).toBe(false);
  });
  it('never replaces an independently reconnected account with an older refresh result', async () => {
    await stored({ expiresAt: 0 });
    request.mockImplementationOnce(async () => {
      await stored({ accessToken: 'independent-new-access', refreshToken: 'independent-new-refresh' });
      return tokenResponse();
    });
    await expect(svc.credentials(admin.orgId!)).rejects.toThrow(/changed/);
    expect((await svc.credentials(admin.orgId!)).accessToken).toBe('independent-new-access');
  });
  it('disconnect disables provider brands while keeping local posts and audit history', async () => {
    await stored();
    const b = await db.socialBrand.create({
      data: {
        provider: 'buffer',
        organizationId: admin.orgId!,
        accountId: 'buffer_org',
        externalId: 'channel',
        name: 'OAuth QA channel',
        networks: ['facebook'],
        credentialHash: 'isolated',
      },
    });
    await svc.disconnect(admin);
    expect((await db.socialBrand.findUniqueOrThrow({ where: { id: b.id } })).enabled).toBe(false);
    expect((await svc.status(admin)).connected).toBe(false);
    expect(await db.auditLog.count({ where: { organizationId: admin.orgId!, action: 'social.buffer.disconnected' } })).toBe(1);
  });
});
