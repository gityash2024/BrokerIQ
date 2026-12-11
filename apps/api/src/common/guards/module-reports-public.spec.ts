import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModuleGuard } from './module.guard';
import { ModulesService } from '../../core/features/modules.service';

jest.mock('../../config/env', () => ({ env: () => ({ BROKER_FIRST: true }) }));
const context = (path: string, method = 'GET') =>
  ({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ path, method }) }), getHandler: () => ({}), getClass: () => ({}) }) as any;
function guard(state = 'ACTIVE', isPublic = true, reportsState = 'ACTIVE') {
  const db = {
    systemSetting: {
      findUnique: async () => ({
        value: { broker_reports: { state, roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] }, reports: { state: reportsState, roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] } },
      }),
    },
  };
  return new ModuleGuard(new ModulesService(db as any, {} as any), { getAllAndOverride: () => isPublic } as unknown as Reflector);
}
it('lets the system browser reach only the issuer-revalidated signed report download', async () => {
  expect(await guard().canActivate(context('/api/public/reports/download/signed-token'))).toBe(true);
  expect(await guard().canActivate(context('/api/public/reports/download/signed-token', 'HEAD'))).toBe(true);
});
it('retains the module gate and does not open mutations or nearby public/private routes', async () => {
  await expect(guard('ACTIVE', true, 'COMING_SOON').canActivate(context('/api/public/reports/download/signed-token'))).rejects.toBeInstanceOf(
    ForbiddenException,
  );
  await expect(guard('COMING_SOON').canActivate(context('/api/public/reports/download/signed-token'))).rejects.toBeInstanceOf(ForbiddenException);
  await expect(guard('ACTIVE', false).canActivate(context('/api/public/reports/download/signed-token'))).rejects.toBeInstanceOf(ForbiddenException);
  for (const [path, method] of [
    ['/api/public/reports/download/signed-token', 'POST'],
    ['/api/public/reports/download/signed-token/extra', 'GET'],
    ['/api/broker/reports/export.csv', 'GET'],
    ['/api/public/reports', 'GET'],
  ])
    await expect(guard().canActivate(context(path, method))).rejects.toBeInstanceOf(ForbiddenException);
});
