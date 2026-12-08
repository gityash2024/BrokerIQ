import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModuleGuard } from './module.guard';
import { ModulesService } from '../../core/features/modules.service';

jest.mock('../../config/env', () => ({ env: () => ({ BROKER_FIRST: true }) }));
function guard(state: 'ACTIVE' | 'COMING_SOON' = 'ACTIVE') {
  const db = {
    systemSetting: { findUnique: jest.fn().mockResolvedValue({ value: { deals: { state, roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } } }) },
  };
  return new ModuleGuard(new ModulesService(db as any, {} as any), { getAllAndOverride: () => true } as unknown as Reflector);
}
function context(path: string, method = 'GET') {
  return { getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ path, method }) }), getHandler: () => ({}), getClass: () => ({}) } as any;
}
it('lets clients open only token-bound invoice/QR/PDF reads when the broker module is active', async () => {
  for (const path of ['/api/public/invoices/opaque-token', '/api/public/invoices/opaque-token/pdf', '/api/public/invoices/opaque-token/qr'])
    expect(await guard().canActivate(context(path))).toBe(true);
});
it('retains the disabled-module gate on all public invoice read variants', async () => {
  for (const path of ['/api/public/invoices/opaque-token', '/api/public/invoices/opaque-token/pdf', '/api/public/invoices/opaque-token/qr'])
    await expect(guard('COMING_SOON').canActivate(context(path))).rejects.toBeInstanceOf(ForbiddenException);
});
it('never extends the public exception to mutations, private proof or unrecognized suffixes', async () => {
  for (const [path, method] of [
    ['/api/public/invoices/opaque-token', 'POST'],
    ['/api/public/invoices/opaque-token/pdf/extra', 'GET'],
    ['/api/broker/invoices/id/payments/payment/proof', 'GET'],
    ['/api/deals/id/documents/document/preview', 'GET'],
  ])
    await expect(guard().canActivate(context(path, method))).rejects.toBeInstanceOf(ForbiddenException);
});
