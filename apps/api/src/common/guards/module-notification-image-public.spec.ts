import { ForbiddenException } from '@nestjs/common';
import { ModuleGuard } from './module.guard';

jest.mock('../../config/env', () => ({ env: () => ({ BROKER_FIRST: true }) }));
const context = (path: string, method = 'GET') =>
  ({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ path, method }) }), getHandler: () => ({}), getClass: () => ({}) }) as any;
const guard = (isPublic = true) =>
  new ModuleGuard(
    {
      assertPath: async () => {
        throw new ForbiddenException();
      },
    } as any,
    { getAllAndOverride: () => isPublic } as any,
  );
it('permits only public read requests to the session-revalidated opaque notification image', async () => {
  expect(await guard().canActivate(context('/api/me/notification-images/opaque_token-123.jpg'))).toBe(true);
  expect(await guard().canActivate(context('/api/me/notification-images/opaque_token-123.jpg', 'HEAD'))).toBe(true);
  for (const [path, method] of [
    ['/api/me/notification-images/opaque_token-123.jpg', 'POST'],
    ['/api/me/notification-images/opaque_token-123.jpg/extra', 'GET'],
    ['/api/me/notifications/opaque_token-123.jpg', 'GET'],
    ['/api/me/notification-images', 'GET'],
  ])
    await expect(guard().canActivate(context(path, method))).rejects.toBeInstanceOf(ForbiddenException);
  await expect(guard(false).canActivate(context('/api/me/notification-images/opaque_token-123.jpg'))).rejects.toBeInstanceOf(ForbiddenException);
});
