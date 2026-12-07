import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { defaultRoleModuleGrants, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Legacy Full gallery current creator access', () => {
  let app: INestApplication, db: PrismaService, org: string, property: string, adminGallery: string, agentGallery: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const stamp = Date.now().toString(36);
  const api = () => request(app.getHttpServer());
  const h = (who: string) => ({ Authorization: 'Bearer ' + actors[who].token });
  const grants = [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, 'BROKER_AGENT')];
  const accessWhere = () => ({ inventoryId_agentId: { inventoryId: property, agentId: actors.agent.id } });
  const read = (token: string) => api().get('/api/public/photo-galleries/' + token);
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Isolated legacy gallery', slug: 'legacy-gallery-' + stamp, onboarded: true } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
    ] as const) {
      const user = await db.user.create({
        data: {
          name,
          role,
          organizationId: org,
          email: `${name}.gallery.${stamp}@e2e.test`,
          ...(role === 'BROKER_AGENT' ? { delegatedPermissions: grants } : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    property = (
      await db.inventoryItem.create({
        data: {
          organizationId: org,
          createdById: actors.admin.id,
          sector: 'Sector 46',
          houseNo: 'PRIVATE-LEGACY-GALLERY',
          photoUrls: ['https://example.test/living-room.jpg'],
          status: 'ACTIVE',
        },
      })
    ).id;
    await db.inventoryDetailAccess.create({
      data: { inventoryId: property, agentId: actors.agent.id, accessMode: 'FULL', status: 'APPROVED', expiresAt: new Date(Date.now() + 3600000) },
    });
    const agent = (await api().post(`/api/inventory/${property}/photo-gallery`).set(h('agent')).send({ mediaMode: 'PHOTOS' }).expect(201)).body;
    agentGallery = new URL(agent.url).pathname.split('/').pop()!;
    const admin = (await api().post(`/api/inventory/${property}/photo-gallery`).set(h('admin')).send({ includeVideos: false }).expect(201)).body;
    adminGallery = new URL(admin.url).pathname.split('/').pop()!;
  });
  afterAll(async () => {
    if (db && org) {
      await db.organization.delete({ where: { id: org } });
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map(({ id }) => id) } } });
    }
    await app?.close();
  });
  it('keeps existing Full and Admin galleries working', async () => {
    expect(agentGallery).toMatch(/^[a-f0-9]{48}$/);
    expect((await read(agentGallery).expect(200)).body.photos).toHaveLength(1);
    expect((await read(adminGallery).expect(200)).body.photos).toHaveLength(1);
  });
  it('does not revive the old Full gallery after Half expires or is revoked', async () => {
    await db.inventoryDetailAccess.update({ where: accessWhere(), data: { accessMode: 'HALF' } });
    await read(agentGallery).expect(404);
    await db.inventoryDetailAccess.update({ where: accessWhere(), data: { expiresAt: new Date(Date.now() - 1000) } });
    await read(agentGallery).expect(404);
    await db.inventoryDetailAccess.update({ where: accessWhere(), data: { status: 'REVOKED' } });
    await read(agentGallery).expect(404);
    await read(adminGallery).expect(200);
  });
  it('requires live inventory viewing permission and allows actual assigned Full access', async () => {
    await db.inventoryDetailAccess.update({
      where: accessWhere(),
      data: { status: 'APPROVED', accessMode: 'FULL', expiresAt: new Date(Date.now() + 3600000) },
    });
    await read(agentGallery).expect(200);
    await db.user.update({ where: { id: actors.agent.id }, data: { delegatedPermissions: grants.filter((grant) => !grant.startsWith('inventory:')) } });
    await read(agentGallery).expect(404);
    await db.user.update({ where: { id: actors.agent.id }, data: { delegatedPermissions: grants } });
    await db.inventoryDetailAccess.update({ where: accessWhere(), data: { status: 'REVOKED' } });
    await db.inventoryItem.update({ where: { id: property }, data: { assignedToId: actors.agent.id } });
    await read(agentGallery).expect(200);
    await db.inventoryDetailAccess.update({
      where: accessWhere(),
      data: { status: 'APPROVED', accessMode: 'HALF', expiresAt: new Date(Date.now() + 3600000) },
    });
    await read(agentGallery).expect(404);
    await read(adminGallery).expect(200);
  });
  it('preserves the token while an authorized Admin deliberately re-shares an old Agent gallery', async () => {
    const reshared = (await api().post(`/api/inventory/${property}/photo-gallery`).set(h('admin')).send({ mediaMode: 'PHOTOS' }).expect(201)).body;
    expect(new URL(reshared.url).pathname.split('/').pop()).toBe(agentGallery);
    expect((await db.inventoryMediaGallery.findUniqueOrThrow({ where: { id: agentGallery } })).createdById).toBe(actors.admin.id);
    await read(agentGallery).expect(200);
    await db.inventoryDetailAccess.update({ where: accessWhere(), data: { status: 'REVOKED' } });
    await read(agentGallery).expect(200);
  });
});
