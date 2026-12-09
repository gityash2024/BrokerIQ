import { JobsService, planLimitedJobModule } from './jobs.service';

const harness = () => {
  const db = {
    campaign: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'real-firm', status: 'RUNNING' }) },
    listing: { findFirst: jest.fn().mockResolvedValue({ organizationId: 'real-firm' }) },
    coBrokeRequest: { findUnique: jest.fn().mockResolvedValue({ ownerOrgId: 'real-firm' }) },
    organization: { findFirst: jest.fn().mockResolvedValue({ id: 'real-firm' }) },
  };
  const modules = { enabled: jest.fn().mockResolvedValue(true) };
  const settings = { getAppConfig: jest.fn().mockResolvedValue({ monetization: { freeMode: false } }) };
  const access = { resolve: jest.fn().mockResolvedValue({ plan: { code: 'PRO' } }) };
  const service = new JobsService(db as any, modules as any, settings as any, access as any);
  const assert = (type: string, payload: object) => (service as any).assertJobPlan({ type, payload });
  return { db, modules, settings, access, assert };
};

describe('queued premium activity checks its authoritative firm and current plan', () => {
  it.each([
    'import.pdf',
    'inventory.pdf.bulk',
    'property.video.extract',
    'connect.process',
    'lead.assignment-notification',
    'deal.closed',
    'billing.subscription-notice-email',
    'billing.payment-email',
  ])('preserves %s without a plan check', async (type) => {
    const h = harness();
    await h.assert(type, {});
    expect(planLimitedJobModule(type)).toBeNull();
    expect(h.access.resolve).not.toHaveBeenCalled();
    expect(h.settings.getAppConfig).not.toHaveBeenCalled();
  });

  it('checks the campaign record rather than accepting an unrelated payload firm', async () => {
    const h = harness();
    await expect(h.assert('campaign.batch', { campaignId: 'campaign', orgId: 'fake-firm' })).rejects.toThrow('does not match');
    expect(h.access.resolve).not.toHaveBeenCalled();
    await h.assert('campaign.batch', { campaignId: 'campaign' });
    expect(h.access.resolve).toHaveBeenCalledWith('real-firm');
  });

  it('holds an unentitled campaign or social dispatch without deleting any records', async () => {
    const h = harness();
    h.access.resolve.mockResolvedValue({ plan: { code: 'STARTER' } });
    await expect(h.assert('campaign.batch', { campaignId: 'campaign' })).rejects.toThrow('PLAN_LIMIT_REACHED');
    await expect(h.assert('social.post', { listingId: 'listing' })).rejects.toThrow('PLAN_LIMIT_REACHED');
    expect(h.db.listing.findFirst).toHaveBeenCalledWith({ where: { id: 'listing', deletedAt: null, status: 'ACTIVE' }, select: { organizationId: true } });
  });

  it('binds co-broking dispatch to its owner firm and requires Business', async () => {
    const h = harness();
    await expect(h.assert('cobroking.dispatch', { requestId: 'request' })).rejects.toThrow('PLAN_LIMIT_REACHED');
    h.access.resolve.mockResolvedValue({ plan: { code: 'BUSINESS' } });
    await h.assert('cobroking.dispatch', { requestId: 'request' });
    await expect(h.assert('cobroking.dispatch', { orgId: 'real-firm' })).rejects.toThrow('existing scoped request');
  });

  it('retains cancellation handling and does not reject an already-finished campaign', async () => {
    const h = harness();
    h.db.campaign.findUnique.mockResolvedValue({ organizationId: 'real-firm', status: 'CANCELLED' });
    await h.assert('campaign.batch', { campaignId: 'campaign' });
    expect(h.access.resolve).not.toHaveBeenCalled();
  });

  it('retains free mode, disabled billing and legacy custom plan access', async () => {
    const h = harness();
    h.modules.enabled.mockResolvedValue(false);
    await h.assert('campaign.batch', { campaignId: 'campaign' });
    expect(h.access.resolve).not.toHaveBeenCalled();
    h.modules.enabled.mockResolvedValue(true);
    h.settings.getAppConfig.mockResolvedValue({ monetization: { freeMode: true } });
    await h.assert('social.post', { listingId: 'listing' });
    expect(h.access.resolve).not.toHaveBeenCalled();
    h.settings.getAppConfig.mockResolvedValue({ monetization: { freeMode: false } });
    h.access.resolve.mockResolvedValue({ plan: { code: 'LEGACY_ENTERPRISE' } });
    await h.assert('social.post', { listingId: 'listing' });
    expect(h.access.resolve).toHaveBeenCalledWith('real-firm');
  });
});
