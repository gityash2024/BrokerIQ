import { ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { WeeklyReportService } from './weekly-report.service';

it('renders weekly email/push separately for current recipient grants and does not send to removed report access', async () => {
  const members = [
    { id: 'full', email: 'full@example.test', name: 'Full report recipient', phone: null, delegatedPermissions: [] },
    {
      id: 'restricted',
      email: 'restricted@example.test',
      name: 'Limited report recipient',
      phone: null,
      delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'reports:view'],
    },
    {
      id: 'removed',
      email: 'removed@example.test',
      name: 'Removed report recipient',
      phone: null,
      delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'leads:view'],
    },
  ];
  const prisma = {
    organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'Test-only firm' }) },
    user: { findMany: jest.fn().mockResolvedValue(members) },
    listing: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const notifications = { notify: jest.fn().mockResolvedValue(undefined) };
  const mail = { trySendTemplate: jest.fn().mockResolvedValue(true) };
  const wa = { send: jest.fn() };
  const analytics = {
    summary: jest.fn(async (actor: any) => {
      const permitted = actor.id === 'full';
      return {
        permissions: { inventory: permitted },
        totals: { leads: permitted ? 9 : 0, medianFirstResponseMin: null },
        bySource: [],
        visits: [],
        deals: { count: permitted ? 2 : 0, commission: permitted ? 1000 : 0 },
      };
    }),
  };
  const service = new WeeklyReportService(
    { enabled: async () => false } as any,
    prisma as any,
    notifications as any,
    mail as any,
    { getAppConfig: async () => ({ monetization: { freeMode: true } }) } as any,
    wa as any,
    analytics as any,
    {} as any,
  );
  const result = await service.send('org', {
    id: 'restricted',
    role: 'BROKER_ADMIN',
    orgId: 'org',
    email: 'restricted@example.test',
    rolePermissions: ['reports:view'],
  });
  expect(mail.trySendTemplate.mock.calls.map((call) => call[1])).toEqual(['full@example.test', 'restricted@example.test']);
  expect(mail.trySendTemplate.mock.calls[0][2]).toMatchObject({ leads: 9, deals: 2 });
  expect(mail.trySendTemplate.mock.calls[1][2]).toMatchObject({ leads: 0, deals: 0 });
  expect(notifications.notify.mock.calls.map((call) => call[0])).toEqual(['full', 'restricted']);
  expect(wa.send).not.toHaveBeenCalled();
  expect(result.summary).toMatchObject({ leads: 0, deals: 0 });
});

it('does not send or query recipients when an enforced plan lacks advanced reports', async () => {
  const notifications = { notify: jest.fn() };
  const mail = { trySendTemplate: jest.fn() };
  const prisma = { user: { findMany: jest.fn() } };
  const service = new WeeklyReportService(
    { enabled: async () => true } as any,
    prisma as any,
    notifications as any,
    mail as any,
    { getAppConfig: async () => ({ monetization: { freeMode: false } }) } as any,
    {} as any,
    {} as any,
    { resolve: async () => ({ plan: { code: 'FREE' } }) } as any,
  );
  await expect(service.send('org')).rejects.toMatchObject({ status: 402 });
  expect(prisma.user.findMany).not.toHaveBeenCalled();
  expect(notifications.notify).not.toHaveBeenCalled();
  expect(mail.trySendTemplate).not.toHaveBeenCalled();
});

it.each(['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'])(
  'renders %s weekly summary copy without translating factual names',
  (locale) => {
    const service = Object.create(WeeklyReportService.prototype) as WeeklyReportService;
    const text = service.text(
      'Factual Firm مالک',
      {
        leads: 3,
        bySource: [{ source: 'MANUAL', count: 3, won: 1 }],
        bestSource: 'MANUAL',
        medianResponseMin: 0,
        visits: 2,
        deals: 1,
        commission: 500,
        topListing: { title: 'Original address भवन', views: 10, enquiries: 2 },
      },
      locale,
    );
    expect(text).toContain('Factual Firm مالک');
    expect(text).toContain('Original address भवन');
    expect(text).toContain('0');
    if (locale !== 'en') expect(text).not.toContain('Last 7 days');
  },
);
