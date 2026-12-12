import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GrowthController } from './growth.controller';
import { signId } from '../../common/utils';

const user = { id: 'admin-1', role: 'BROKER_ADMIN', orgId: 'org-1', email: 'admin@example.test' } as const;
const member = { id: user.id, role: user.role, organizationId: user.orgId, email: user.email, delegatedPermissions: [] };
function fixture() {
  const prisma = { user: { findFirst: jest.fn().mockResolvedValue(member) } };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const reports = {
    range: jest.fn().mockReturnValue({ from: '2026-12-01', to: '2026-12-11' }),
    summary: jest.fn(),
    csv: jest.fn().mockResolvedValue({ name: 'deals.csv', body: 'exported' }),
    pdf: jest.fn().mockResolvedValue(Buffer.from('%PDF')),
  };
  const controller = new GrowthController(prisma as any, audit as any, null as any, null as any, null as any, reports as any, null as any, null as any);
  const res = { setHeader: jest.fn(), send: jest.fn().mockImplementation((value) => value) };
  const token = async () => (await controller.downloadLink(user, { format: 'csv', type: 'deals' })).url.split('/').at(-1)!;
  return { controller, prisma, audit, reports, res, token };
}
const signed = (value: unknown) => signId('report-download', Buffer.from(JSON.stringify(value)).toString('base64url'));

describe('Report download authorization', () => {
  it('binds links to current active membership and scopes the export to the signed firm', async () => {
    const f = fixture();
    const token = await f.token();
    await expect(f.controller.download(token, f.res as any)).resolves.toBe('exported');
    expect(f.prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: user.id, organizationId: user.orgId, status: 'ACTIVE', organization: { status: 'ACTIVE' } }),
      }),
    );
    expect(f.reports.csv).toHaveBeenCalledWith('org-1', 'deals', '2026-12-01', '2026-12-11', 'en');
    expect(f.res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(f.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ id: user.id }),
      'report.export',
      'Organization',
      'org-1',
      expect.objectContaining({ kind: 'deals' }),
    );
  });
  it('keeps the requested language inside the signed download payload', async () => {
    const f = fixture();
    const link = await f.controller.downloadLink(user, { format: 'csv', type: 'invoices', lang: 'ur' });
    await f.controller.download(link.url.split('/').at(-1)!, f.res as any);
    expect(f.reports.csv).toHaveBeenCalledWith('org-1', 'invoices', '2026-12-01', '2026-12-11', 'ur');
  });

  it('blocks old links after membership removal or suspension', async () => {
    const f = fixture();
    const token = await f.token();
    f.prisma.user.findFirst.mockResolvedValue(null as any);
    await expect(f.controller.download(token, f.res as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(f.reports.csv).not.toHaveBeenCalled();
  });
  it('rechecks current explicit report grants after a delegated role change', async () => {
    const f = fixture();
    const token = await f.token();
    f.prisma.user.findFirst.mockResolvedValue({ ...member, role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['reports:view'] } as any);
    await expect(f.controller.download(token, f.res as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.reports.csv).not.toHaveBeenCalled();
  });
  it('allows aggregate exports on explicit grants, but detailed exports need their source permissions too', async () => {
    const f = fixture();
    const actor = { ...user, delegatedActor: true, delegatedPermissions: ['reports:view', 'reports:export'] };
    await expect(f.controller.downloadLink(actor, { format: 'csv', type: 'gst' })).resolves.toHaveProperty('url');
    await expect(f.controller.downloadLink(actor, { format: 'csv', type: 'invoices' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(f.controller.downloadLink(actor, { format: 'pdf' })).rejects.toBeInstanceOf(ForbiddenException);
    const allowed = { ...actor, delegatedPermissions: [...actor.delegatedPermissions, 'deals:view', 'leads:view', 'inventory:view'] };
    await expect(f.controller.downloadLink(allowed, { format: 'pdf' })).resolves.toHaveProperty('url');
  });
  it('rejects unbound legacy payloads, expired tokens, invalid signatures and malformed signed JSON without a server error', async () => {
    const f = fixture();
    const payload = { o: 'org-1', a: user.id, f: 'csv', e: Date.now() + 600000 };
    const { a: _actor, ...unbound } = payload;
    const malformed = signId('report-download', Buffer.from('{').toString('base64url'));
    for (const token of [signed(unbound), signed({ ...payload, e: Date.now() - 1 }), 'not-signed', malformed])
      await expect(f.controller.download(token, f.res as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(f.prisma.user.findFirst).not.toHaveBeenCalled();
    expect(f.reports.csv).not.toHaveBeenCalled();
  });
  it('requires report view for a delegated summary without turning it into an export requirement', () => {
    const f = fixture();
    expect(() => f.controller.summary({ ...user, delegatedActor: true, delegatedPermissions: [] })).toThrow(ForbiddenException);
    f.controller.summary({ ...user, delegatedActor: true, delegatedPermissions: ['reports:view'] });
    expect(f.reports.summary).toHaveBeenCalledWith('org-1', undefined, undefined);
  });
});
