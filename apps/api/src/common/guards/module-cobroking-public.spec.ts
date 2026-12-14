import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModuleGuard } from './module.guard';
import { ModulesService } from '../../core/features/modules.service';
jest.mock('../../config/env', () => ({ env: () => ({ BROKER_FIRST: true }) }));
function guard(state = 'ACTIVE', isPublic = true) {
  const db = { systemSetting: { findUnique: async () => ({ value: { cobroking: { state, roles: ['BROKER_ADMIN', 'BROKER_AGENT'] } } }) } };
  return new ModuleGuard(new ModulesService(db as any, {} as any), { getAllAndOverride: () => isPublic } as unknown as Reflector);
}
function context(path: string, method = 'GET') {
  return { getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ path, method }) }), getHandler: () => ({}), getClass: () => ({}) } as any;
}
it('only opens the annotated options read and explicit client choice endpoint', async () => {
  for (const [path, method] of [
    ['/api/public/cobroking-options/' + 'a'.repeat(48), 'GET'],
    ['/api/public/cobroking-options/' + 'a'.repeat(48) + '/choices', 'POST'],
  ])
    expect(await guard().canActivate(context(path, method))).toBe(true);
});
it('retains the owning module gate and does not accept an unannotated handler', async () => {
  await expect(guard('COMING_SOON').canActivate(context('/api/public/cobroking-options/' + 'a'.repeat(48)))).rejects.toBeInstanceOf(ForbiddenException);
  await expect(guard('ACTIVE', false).canActivate(context('/api/public/cobroking-options/' + 'a'.repeat(48)))).rejects.toBeInstanceOf(ForbiddenException);
});
it('does not broaden public permission to private actions, arbitrary suffixes or other Legacy routes', async () => {
  for (const [path, method] of [
    ['/api/cobroking/shortlists', 'POST'],
    ['/api/public/cobroking-options/' + 'a'.repeat(48) + '/revoke', 'POST'],
    ['/api/public/cobroking-options/' + 'a'.repeat(48) + '/choices', 'DELETE'],
    ['/api/public/unknown-legacy', 'GET'],
  ])
    await expect(guard().canActivate(context(path, method))).rejects.toBeInstanceOf(ForbiddenException);
});
