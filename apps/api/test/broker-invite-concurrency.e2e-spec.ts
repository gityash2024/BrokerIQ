import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { BrokerInvitesService } from '../src/modules/auth/broker-invites.service';
import { SettingsService } from '../src/core/settings/settings.service';

describe('Broker invitations retain current limits and stable firm referral codes', () => {
  const db = new PrismaService();
  let service: BrokerInvitesService, orgId: string, userId: string;
  const stamp = randomUUID();
  beforeAll(async () => {
    await db.$connect();
    const org = await db.organization.create({ data: { name: 'Isolated invitation concurrency', slug: `invite-concurrency-${stamp}` } });
    orgId = org.id;
    userId = (await db.user.create({ data: { name: 'Invitation test admin', email: `invite-${stamp}@e2e.test`, role: 'BROKER_ADMIN', organizationId: orgId } }))
      .id;
    service = new BrokerInvitesService(db, {
      getAppConfig: async () => ({ brokerReferrals: { enabled: true, planCode: 'BUSINESS', months: 1, maxUsesPerBroker: 10 } }),
    } as SettingsService);
  });
  afterAll(() => db.$disconnect());

  const destination = (suffix: string) => db.organization.create({ data: { name: 'Isolated referred firm', slug: `invite-destination-${stamp}-${suffix}` } });
  const invite = (maxUses: number) => db.brokerInvite.create({ data: { code: randomUUID(), createdByOrgId: orgId, createdById: userId, maxUses } });

  it('returns one unchanged referral code to concurrent first Web/mobile requests', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => service.myReferrals(orgId, userId)));
    expect(new Set(results.map((row) => row.code)).size).toBe(1);
    expect(results[0].code).toBeTruthy();
    expect(await db.brokerInvite.count({ where: { createdByOrgId: orgId, note: 'referral' } })).toBe(1);
    expect((await service.myReferrals(orgId, userId)).code).toBe(results[0].code);
  });

  it('honors a reduced current usage cap instead of the stale validated cap', async () => {
    const row = await invite(5),
      target = await destination('reduced');
    await db.brokerInvite.update({ where: { id: row.id }, data: { uses: 1, maxUses: 1 } });
    await expect(service.consume(row, target.id)).rejects.toThrow('Invitation is expired or already used');
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(1);
    expect((await db.organization.findUniqueOrThrow({ where: { id: target.id } })).brokerInviteId).toBeNull();
  });

  it('honors a current increased cap without unnecessarily rejecting a valid signup', async () => {
    const row = await invite(1),
      target = await destination('increased');
    await db.brokerInvite.update({ where: { id: row.id }, data: { uses: 1, maxUses: 2 } });
    await service.consume(row, target.id);
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(2);
    expect((await db.organization.findUniqueOrThrow({ where: { id: target.id } })).referredByOrgId).toBe(orgId);
  });

  it('lets exactly one concurrent signup consume the last available use', async () => {
    const row = await invite(1),
      targets = await Promise.all([destination('race-a'), destination('race-b')]);
    const results = await Promise.allSettled(targets.map((target) => db.$transaction((tx) => service.consume(row, target.id, tx))));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(1);
    expect(await db.organization.count({ where: { brokerInviteId: row.id } })).toBe(1);
  });

  it.each(['revoked', 'expired'] as const)('rejects a %s invite even after validation', async (state) => {
    const row = await invite(1),
      target = await destination(state);
    await db.brokerInvite.update({ where: { id: row.id }, data: state === 'revoked' ? { isActive: false } : { expiresAt: new Date(Date.now() - 1000) } });
    await expect(service.consume(row, target.id)).rejects.toThrow();
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(0);
  });

  it('rolls back a new workspace when the invite is exhausted during signup', async () => {
    const row = await invite(1),
      slug = `invite-destination-${stamp}-rollback`;
    await db.brokerInvite.update({ where: { id: row.id }, data: { uses: 1 } });
    await expect(
      db.$transaction(async (tx) => {
        const org = await tx.organization.create({ data: { name: 'Must roll back', slug } });
        await service.consume(row, org.id, tx);
      }),
    ).rejects.toThrow();
    expect(await db.organization.findUnique({ where: { slug } })).toBeNull();
  });

  it('does not spend a use when linking the destination firm fails', async () => {
    const row = await invite(1);
    await expect(service.consume(row, `missing-${stamp}`)).rejects.toThrow();
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).uses).toBe(0);
  });
});
