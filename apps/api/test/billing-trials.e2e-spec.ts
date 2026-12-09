import { PrismaService } from '../src/prisma/prisma.service';
import { BillingTrialsService } from '../src/modules/billing/billing-trials.service';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';

describe('one-time existing-firm Business trial activation', () => {
  const db = new PrismaService(),
    trials = new BillingTrialsService(db),
    stamp = randomUUID();
  let org: string, claimed: string, actor: any;
  const cutoff = new Date('2000-01-01T00:00:00Z');
  beforeAll(async () => {
    await db.$connect();
    org = (await db.organization.create({ data: { name: 'Isolated launch trial eligible', slug: `trial-${stamp}`, createdAt: new Date('1999-01-01Z') } })).id;
    claimed = (await db.organization.create({ data: { name: 'Isolated historical trial', slug: `claimed-${stamp}`, createdAt: new Date('1999-01-01Z') } })).id;
    const user = await db.user.create({ data: { name: 'Trial verifier', email: `trial-${stamp}@billing.e2e.test`, role: 'SUPER_ADMIN' } });
    actor = { id: user.id, role: user.role, email: user.email, orgId: null };
    await db.organizationTrial.create({
      data: { organizationId: claimed, startsAt: new Date('1999-01-01Z'), endsAt: new Date('1999-01-31Z'), source: 'LEGACY_TRIAL' },
    });
    const pro = await db.plan.findUniqueOrThrow({ where: { code: 'PRO' } });
    await db.subscription.create({ data: { organizationId: org, planId: pro.id, status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 40 * 86400000) } });
  });
  afterAll(async () => {
    await db.billingActivation.deleteMany({ where: { actorId: actor.id } });
    await db.auditLog.deleteMany({ where: { organizationId: { in: [org, claimed] } } });
    await db.organization.deleteMany({ where: { id: { in: [org, claimed] } } });
    await db.user.deleteMany({ where: { id: actor.id } });
    await db.$disconnect();
  });
  const selection = async () => {
    const rows = await db.organization.findMany({
      where: { status: 'ACTIVE', createdAt: { lte: cutoff }, trialClaim: null },
      select: { id: true, updatedAt: true },
      orderBy: { id: 'asc' },
    });
    return {
      cutoffAt: cutoff.toISOString(),
      reviewedEligibleCount: rows.length,
      selectionHash: createHash('sha256')
        .update(JSON.stringify(rows.map((x) => [x.id, x.updatedAt.toISOString()])))
        .digest('hex'),
    };
  };
  it('rejects stale reviewed selection without adding a trial or activation', async () => {
    const s = await selection();
    await expect(trials.activate(actor, { ...s, reviewedEligibleCount: s.reviewedEligibleCount + 1 })).rejects.toThrow('changed');
    expect(await db.organizationTrial.findUnique({ where: { organizationId: org } })).toBeNull();
  });
  it('serializes activation, gives one30day trial and preserves original paid subscription/history', async () => {
    const before = await db.subscription.findUnique({ where: { organizationId: org } }),
      s = await selection();
    const results = await Promise.all([trials.activate(actor, s), trials.activate(actor, s)]);
    expect(results.reduce((n, x) => n + x.granted, 0)).toBe(1);
    const claim = await db.organizationTrial.findUniqueOrThrow({ where: { organizationId: org } });
    expect(claim.endsAt.valueOf() - claim.startsAt.valueOf()).toBe(30 * 86400000);
    expect(await db.planGrant.count({ where: { organizationId: org, source: 'ACTIVATION_TRIAL' } })).toBe(1);
    expect(await db.planGrant.count({ where: { organizationId: claimed } })).toBe(0);
    expect(await db.subscription.findUnique({ where: { organizationId: org } })).toEqual(before);
  });
  it('does not renew a previously claimed or expired trial on repeated activation', async () => {
    const before = await db.organizationTrial.findUniqueOrThrow({ where: { organizationId: org } });
    const result = await trials.activate(actor, await selection());
    expect(result.alreadyActivated).toBe(true);
    expect(result.granted).toBe(0);
    expect(await db.organizationTrial.findUnique({ where: { organizationId: org } })).toEqual(before);
  });
});
