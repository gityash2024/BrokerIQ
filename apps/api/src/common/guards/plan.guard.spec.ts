import { createsPlanActivity, planActivityModule, PlanGuard } from './plan.guard';

const context = (path: string, method = 'POST', role = 'BROKER_ADMIN', body?: object) =>
  ({
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ path, method, body, user: { id: 'admin', role, orgId: 'firm' } }) }),
  }) as any;

describe('server plan boundaries preserve existing lifecycle actions', () => {
  it.each([
    ['/broker/invoices', 'deals'],
    ['/deals', 'deals'],
    ['/broker/owners', 'owners'],
    ['/broker/tenancies', 'owners'],
    ['/broker/comparisons', 'comparison_pdf'],
    ['/agreements', 'rent_agreement'],
    ['/agreements/agreement/sign', 'agreement_esign'],
    ['/broker/listings/property/social-post', 'social_autopost'],
    ['/broker/campaigns', 'campaigns'],
    ['/broker/campaigns/campaign/start', 'campaigns'],
    ['/cobroking/requests', 'cobroking'],
    ['/cobroking/circles', 'cobroking'],
    ['/cobroking/shortlists', 'cobroking'],
    ['/cobroking/request/dispatch', 'cobroking'],
    ['/broker/reports/download-link', 'broker_reports'],
    ['/broker/owners/owner/report-link', 'owner_reports'],
    ['/projects', 'sale_listings'],
    ['/video-visits', 'video_visits'],
  ])('maps actual new activity %s to %s', (path, module) => {
    expect(planActivityModule('POST', '/api' + path + '/?sort=asc')).toBe(module);
  });

  it.each([
    ['/broker/invoices/invoice/payments', 'POST'],
    ['/broker/invoices/invoice/payment-proof-upload', 'POST'],
    ['/broker/invoices/invoice/payments/payment/verify', 'POST'],
    ['/broker/invoices/invoice/payments/payment/reject', 'POST'],
    ['/broker/invoices/invoice/payments/payment/void', 'POST'],
    ['/broker/invoices/invoice/send', 'POST'],
    ['/broker/invoices/invoice/reminders/attempt/review', 'POST'],
    ['/deals/deal/documents', 'POST'],
    ['/broker/tenancies/lease/rent-payments', 'POST'],
    ['/broker/campaigns/campaign/cancel', 'POST'],
    ['/broker/campaigns/preview', 'POST'],
    ['/broker/invoices/invoice', 'PATCH'],
    ['/cobroking/requests/request', 'PATCH'],
    ['/cobroking/shortlists/link/revoke', 'POST'],
    ['/cobroking/shortlists/link', 'GET'],
    ['/broker/comparisons', 'GET'],
    ['/billing/verify', 'POST'],
    ['/broker/billing/stripe/checkout', 'POST'],
    ['/public/sign/token/confirm', 'POST'],
    ['/public/inspections/token/confirm', 'POST'],
    ['/auth/signup', 'POST'],
  ])('retains %s %s after downgrade', (path, method) => {
    expect(createsPlanActivity(method, path)).toBe(false);
  });

  it('distinguishes enabling new scheduled reports from disabling them', () => {
    expect(planActivityModule('PUT', '/broker/owners/id/weekly-report', { on: true })).toBe('owner_reports');
    expect(planActivityModule('PUT', '/broker/owners/id/weekly-report', { on: false })).toBeNull();
    expect(planActivityModule('PUT', '/broker/tenancies/id/inspections', { kind: 'MOVE_OUT' })).toBeNull();
  });

  it.each([
    ['/broker/analytics', 'reports'],
    ['/broker/analytics/records', 'reports'],
    ['/broker/reports', 'reports'],
    ['/broker/reports/export.csv', 'broker_reports'],
    ['/broker/reports/export.pdf', 'broker_reports'],
  ])('gates generated premium reads and exports %s consistently with mobile', (path, module) => {
    expect(planActivityModule('GET', '/api' + path + '?from=2026-12-01')).toBe(module);
    expect(planActivityModule('HEAD', path)).toBe(module);
  });

  it('requires a plan only for a new premium activity and bypasses customer/Super Admin workspaces', async () => {
    const access = { resolve: jest.fn().mockResolvedValue({ plan: { code: 'FREE' } }) };
    const guard = new PlanGuard(
      { getAppConfig: async () => ({ monetization: { freeMode: false } }) } as any,
      { enabled: async () => true } as any,
      access as any,
    );
    await expect(guard.canActivate(context('/broker/invoices'))).rejects.toMatchObject({ status: 402 });
    expect(await guard.canActivate(context('/broker/invoices/id/payments'))).toBe(true);
    expect(await guard.canActivate(context('/broker/invoices', 'POST', 'SUPER_ADMIN'))).toBe(true);
    expect(await guard.canActivate(context('/agreements', 'POST', 'USER'))).toBe(true);
    expect(await guard.canActivate(context('/agreements', 'POST', 'PROPERTY_OWNER'))).toBe(true);
    expect(access.resolve).toHaveBeenCalledTimes(1);
  });

  it('permits edits to an existing move-in inspection while gating a new one', async () => {
    const existing = jest.fn().mockResolvedValue({ id: 'inspection' });
    const access = { resolve: jest.fn().mockResolvedValue({ plan: { code: 'FREE' } }) };
    const guard = new PlanGuard(
      { getAppConfig: async () => ({ monetization: { freeMode: false } }) } as any,
      { enabled: async () => true } as any,
      access as any,
      { tenancyInspection: { findFirst: existing } } as any,
    );
    expect(await guard.canActivate(context('/broker/tenancies/lease/inspections', 'PUT', 'BROKER_ADMIN', { kind: 'MOVE_IN' }))).toBe(true);
    expect(access.resolve).not.toHaveBeenCalled();
    existing.mockResolvedValue(null);
    await expect(guard.canActivate(context('/broker/tenancies/lease/inspections', 'PUT', 'BROKER_ADMIN', { kind: 'MOVE_IN' }))).rejects.toMatchObject({
      status: 402,
    });
    expect(existing).toHaveBeenCalledWith({ where: { tenancyId: 'lease', organizationId: 'firm', kind: 'MOVE_IN' }, select: { id: true } });
  });

  it('preserves launch free-mode and disabled-billing behavior', async () => {
    const access = { resolve: jest.fn() };
    for (const [enabled, freeMode] of [
      [false, false],
      [true, true],
    ]) {
      const guard = new PlanGuard(
        { getAppConfig: async () => ({ monetization: { freeMode } }) } as any,
        { enabled: async () => enabled } as any,
        access as any,
      );
      expect(await guard.canActivate(context('/deals'))).toBe(true);
    }
    expect(access.resolve).not.toHaveBeenCalled();
  });
});
