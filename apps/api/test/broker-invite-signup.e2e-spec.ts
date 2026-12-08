import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { HttpException, type INestApplication } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import type { AppConfig, LoginOtpChallenge } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { MailService } from '../src/core/mail/mail.service';
import { sha256 } from '../src/common/utils';
import { UsageService } from '../src/core/usage/usage.service';

describe('Broker invite signup identity, atomicity and first-firm trial', () => {
  let app: INestApplication, db: PrismaService, auth: AuthService, settings: SettingsService, previous: AppConfig;
  const stamp = randomUUID();
  const password = 'IsolatedInvite123!';
  const meta = { userAgent: 'BrokerIQ isolated invitation signup client' };
  const email = (label: string) => `${label}.${stamp}@e2e.test`;
  const register = (address: string, inviteCode?: string, firmName = 'Isolated signup firm') =>
    auth.register({ email: address, name: 'Isolated invite recipient', password, accountType: 'BROKER', firmName, inviteCode }, meta);
  const invite = (address: string | null = null, extra = {}) =>
    db.brokerInvite.create({
      data: { code: randomUUID().toUpperCase(), email: address, grantPlanCode: 'BUSINESS', grantDays: 30, grantMonths: 1, maxUses: 1, ...extra },
    });
  const createOtp = (address: string) =>
    db.otpCode.create({
      data: { email: address, purpose: 'LOGIN', codeHash: sha256(`${address}:123456`), expiresAt: new Date(Date.now() + 60000) },
    });
  const googleIdentity = (address: string) =>
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({ sub: `isolated-google-${address}`, email: address, email_verified: true }),
    } as never);
  const challenge = async (run: Promise<unknown>) => {
    let error: unknown;
    try {
      await run;
    } catch (value) {
      error = value;
    }
    if (!(error instanceof HttpException)) throw error ?? new Error('Expected an email verification challenge');
    expect(error.getStatus()).toBe(428);
    const body = error.getResponse() as { code: string; details: LoginOtpChallenge };
    expect(body.code).toBe('LOGIN_OTP_REQUIRED');
    return body.details as LoginOtpChallenge;
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    auth = app.get(AuthService);
    settings = app.get(SettingsService);
    previous = await settings.getAppConfig();
    await settings.updateAppConfig({
      auth: { ...previous.auth, allowBrokerSignup: true, allowPasswordLogin: true, allowEmailOtp: true, allowGoogle: true, requireLoginEmailOtp: false },
    });
    jest.spyOn(app.get(MailService), 'isConfigured').mockResolvedValue(false);
    const original = settings.require.bind(settings);
    jest
      .spyOn(settings, 'require')
      .mockImplementation((key, orgId, message) =>
        key === 'google_oauth' ? Promise.resolve({ webClientId: 'isolated-invite-google-client' }) : original(key, orgId, message),
      );
  });
  afterAll(async () => {
    if (settings && previous) await settings.updateAppConfig(previous);
    jest.restoreAllMocks();
    await app?.close();
  });

  it('honors closed/open broker signup settings even in broker-first mode', async () => {
    const address = email('closed');
    const config = await settings.getAppConfig();
    await settings.updateAppConfig({ auth: { ...config.auth, allowBrokerSignup: false } });
    try {
      await expect(register(address)).rejects.toMatchObject({ status: 403 });
      expect(await db.user.count({ where: { email: address } })).toBe(0);
    } finally {
      await settings.updateAppConfig({ auth: { ...config.auth, allowBrokerSignup: true } });
    }
    const before = Date.now();
    const result = await register(address);
    expect(result.user.role).toBe('BROKER_ADMIN');
    const subscription = await db.subscription.findUniqueOrThrow({ where: { organizationId: result.user.organizationId! }, include: { plan: true } });
    expect(subscription.plan.code).toBe('BUSINESS');
    expect(subscription.status).toBe('TRIALING');
    expect(subscription.trialEndsAt!.getTime()).toBeGreaterThanOrEqual(before + 30 * 86400_000);
    expect(subscription.trialEndsAt!.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 86400_000);
  });

  it('ends a new Business trial at its deadline without a Billing worker or deleting the workspace', async () => {
    const result = await register(email('trial-deadline'));
    const orgId = result.user.organizationId!;
    const usage = app.get(UsageService);
    expect((await usage.limits(orgId)).plan).toBe('BUSINESS');
    const past = new Date(Date.now() - 1000);
    await db.subscription.update({ where: { organizationId: orgId }, data: { trialEndsAt: past } });
    expect((await usage.limits(orgId)).plan).toBe('FREE');
    expect(await db.organization.count({ where: { id: orgId } })).toBe(1);
    // Existing no-end-date paid grants still keep their original access.
    await db.subscription.update({ where: { organizationId: orgId }, data: { status: 'ACTIVE', trialEndsAt: null, currentPeriodEnd: null } });
    expect((await usage.limits(orgId)).plan).toBe('BUSINESS');
  });

  it('requires recipient email proof before a bound password invite can mint tokens', async () => {
    const address = email('bound-password'),
      row = await invite(address);
    const factor = await challenge(register(address, row.code));
    const user = await db.user.findFirstOrThrow({ where: { email: address } });
    expect(user.emailVerified).toBe(false);
    expect(user.inviteEmailVerificationRequired).toBe(true);
    expect(await db.refreshToken.count({ where: { userId: user.id } })).toBe(0);
    // Audit retention must never relax the persisted identity requirement.
    await db.auditLog.deleteMany({ where: { entityId: user.id, action: 'auth.signup_email_verification_required' } });
    await challenge(auth.login(address, password, meta));
    const result = await auth.verifyLoginOtp(factor.challenge, factor.devCode!, meta);
    expect(result.user.emailVerified).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).inviteEmailVerificationRequired).toBe(false);
    expect((await auth.login(address, password, meta)).user.id).toBe(user.id);
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(1);
  });

  it.each(['otp', 'google'] as const)('accepts a matching verified recipient through %s with one trial and attribution', async (method) => {
    const address = email(`verified-${method}`),
      row = await invite(address);
    if (method === 'otp') await createOtp(address);
    const google = method === 'google' ? googleIdentity(address) : null;
    try {
      const result =
        method === 'otp'
          ? await auth.verifyOtp({ email: address, code: '123456', accountType: 'BROKER', inviteCode: row.code }, meta)
          : await auth.google('isolated-provider-token', 'BROKER', meta, row.code);
      expect(result.user.role).toBe('BROKER_ADMIN');
      expect(result.user.emailVerified).toBe(true);
      const user = await db.user.findUniqueOrThrow({ where: { id: result.user.id } });
      expect(user.inviteEmailVerificationRequired).toBe(false);
      const org = await db.organization.findUniqueOrThrow({ where: { id: result.user.organizationId! }, include: { subscription: true } });
      expect(org.brokerInviteId).toBe(row.id);
      expect(org.subscription!.status).toBe('TRIALING');
      expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(1);
    } finally {
      google?.mockRestore();
    }
  });

  it.each(['otp', 'google'] as const)('does not activate a pre-verification password when the recipient independently verifies through %s', async (method) => {
    const address = email(`independent-proof-${method}`),
      row = await invite(address);
    await challenge(register(address, row.code));
    const before = await db.user.findFirstOrThrow({ where: { email: address } });
    if (method === 'otp') await createOtp(address);
    const google = method === 'google' ? googleIdentity(address) : null;
    try {
      const result =
        method === 'otp' ? await auth.verifyOtp({ email: address, code: '123456' }, meta) : await auth.google('isolated-independent-proof', undefined, meta);
      expect(result.user.id).toBe(before.id);
      const verified = await db.user.findUniqueOrThrow({ where: { id: before.id } });
      expect(verified.emailVerified).toBe(true);
      expect(verified.inviteEmailVerificationRequired).toBe(false);
      expect(verified.passwordHash).toBeNull();
      expect(verified.sessionVersion).toBe(before.sessionVersion + 1);
      await expect(auth.login(address, password, meta)).rejects.toMatchObject({ status: 401 });
      expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(1);
    } finally {
      google?.mockRestore();
    }
  });

  it.each(['password', 'otp', 'google'] as const)('rejects another email for a bound invite in the %s path without orphan records', async (method) => {
    const address = email(`wrong-${method}`),
      row = await invite(email(`right-${method}`));
    if (method === 'otp') await createOtp(address);
    const google = method === 'google' ? googleIdentity(address) : null;
    try {
      const attempt =
        method === 'password'
          ? register(address, row.code)
          : method === 'otp'
            ? auth.verifyOtp({ email: address, code: '123456', accountType: 'BROKER', inviteCode: row.code }, meta)
            : auth.google('isolated-provider-token', 'BROKER', meta, row.code);
      await expect(attempt).rejects.toMatchObject({ status: 403 });
      expect(await db.user.count({ where: { email: address } })).toBe(0);
      expect(await db.organization.count({ where: { brokerInviteId: row.id } })).toBe(0);
      expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(0);
    } finally {
      google?.mockRestore();
    }
  });

  it.each(['otp', 'google'] as const)('atomically rejects a revoked invitation between gate and %s signup', async (method) => {
    const address = email(`revoked-${method}`),
      row = await invite(address);
    if (method === 'otp') await createOtp(address);
    const google = method === 'google' ? googleIdentity(address) : null;
    const gate = jest.spyOn(auth, 'brokerGate').mockImplementation(async () => {
      await db.brokerInvite.update({ where: { id: row.id }, data: { isActive: false } });
      return row;
    });
    try {
      const attempt =
        method === 'otp'
          ? auth.verifyOtp({ email: address, code: '123456', accountType: 'BROKER', inviteCode: row.code }, meta)
          : auth.google('isolated-provider-token', 'BROKER', meta, row.code);
      await expect(attempt).rejects.toThrow();
      expect(await db.user.count({ where: { email: address } })).toBe(0);
      expect(await db.organization.count({ where: { brokerInviteId: row.id } })).toBe(0);
      expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(0);
    } finally {
      gate.mockRestore();
      google?.mockRestore();
    }
  });

  it('creates exactly one user, firm and subscription when two OTP signups race for the final use', async () => {
    const row = await invite(),
      addresses = [email('race-a'), email('race-b')];
    await Promise.all(addresses.map(createOtp));
    const results = await Promise.allSettled(
      addresses.map((address) => auth.verifyOtp({ email: address, code: '123456', accountType: 'BROKER', inviteCode: row.code }, meta)),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await db.user.count({ where: { email: { in: addresses } } })).toBe(1);
    const orgs = await db.organization.findMany({ where: { brokerInviteId: row.id }, include: { subscription: true } });
    expect(orgs).toHaveLength(1);
    expect(orgs[0].subscription).not.toBeNull();
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(1);
  });

  it('retains explicit legacy invite duration and leaves repeat onboarding/subscription unchanged', async () => {
    const row = await invite(null, { grantDays: null, grantMonths: 12 }),
      before = Date.now();
    const result = await register(email('legacy'), row.code);
    const orgId = result.user.organizationId!,
      subscription = await db.subscription.findUniqueOrThrow({ where: { organizationId: orgId } });
    expect(subscription.status).toBe('ACTIVE');
    expect(subscription.trialEndsAt).toBeNull();
    expect(subscription.currentPeriodEnd!.getTime()).toBeGreaterThanOrEqual(before + 360 * 86400_000);
    const org = await auth.createBrokerOrg(result.user.id, 'Should not create another trial');
    expect(org.id).toBe(orgId);
    expect(await db.subscription.findUniqueOrThrow({ where: { organizationId: orgId } })).toEqual(subscription);
  });

  it('serializes same-name workspace creation without duplicate slugs', async () => {
    const results = await Promise.all([
      register(email('slug-a'), undefined, `Identical firm ${stamp}`),
      register(email('slug-b'), undefined, `Identical firm ${stamp}`),
    ]);
    const orgs = await db.organization.findMany({ where: { id: { in: results.map((result) => result.user.organizationId!) } } });
    expect(orgs).toHaveLength(2);
    expect(new Set(orgs.map((org) => org.slug)).size).toBe(2);
  });
});
