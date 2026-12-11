import { BadRequestException } from '@nestjs/common';
import { InsightsController } from './insights.controller';
import { AnalyticsService, analyticsRange, analyticsPermissions } from './analytics.service';

describe('InsightsController analytics', () => {
  it('rejects invalid and reversed date ranges before querying records', async () => {
    const prisma = {} as any;
    const controller = new InsightsController(prisma, new AnalyticsService(prisma));
    const user = { id: 'agent-1', role: 'BROKER_ADMIN', orgId: 'org-1', email: 'admin@example.test' } as any;

    await expect(controller.analytics(user, { from: 'not-a-date' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.analytics(user, { from: '2026-12-11T00:00:00.000Z', to: '2026-12-10T00:00:00.000Z' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('analytics range and permissions', () => {
  it('uses inclusive IST calendar days and preserves ISO client bounds', () => {
    const r = analyticsRange('2026-12-01', '2026-12-01');
    expect(r.start.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-01T18:29:59.999Z');
    const iso = analyticsRange('2026-12-01T04:15:00+05:30', '2026-12-01T05:15:00+05:30');
    expect(iso.end.getTime() - iso.start.getTime()).toBe(3600000);
  });
  it.each(['2026-02-29', '2026-13-01', '2026-12-01T00:00:00', '2026-02-30T00:00:00Z'])('rejects invalid date %s', (value) => {
    expect(() => analyticsRange(value, '2026-12-31')).toThrow(BadRequestException);
  });
  it('bounds range and treats delegated grants as authoritative after role normalization', () => {
    expect(() => analyticsRange('2020-01-01', '2026-01-01')).toThrow(BadRequestException);
    expect(analyticsPermissions({ role: 'BROKER_ADMIN', delegatedActor: true, delegatedPermissions: ['reports:view', 'leads:view'] } as any)).toEqual({
      leads: true,
      inventory: false,
      deals: false,
      team: false,
    });
    expect(analyticsPermissions({ role: 'BROKER_AGENT' } as any).team).toBe(false);
  });
});
