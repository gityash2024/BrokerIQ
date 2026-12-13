import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { ASSIGNED_INVENTORY_EDIT_GRANT, ROLE_PERMISSIONS_MARKER, inventoryMonth } from '@brokeriq/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const mediaRoot = mkdtempSync(join(tmpdir(), 'brokeriq-assigned-edit-'));
process.env.MEDIA_ROOT = mediaRoot;
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Explicit full-field Agent editing on assigned properties', () => {
  let app: INestApplication, db: PrismaService, admin: string, agent: string, agentId: string;
  const uid = randomUUID(),
    h = (token: string) => ({ Authorization: 'Bearer ' + token });
  const api = () => request(app.getHttpServer());
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    const organization = await db.organization.create({ data: { name: 'Isolated assigned-editor verification', slug: 'assigned-edit-' + uid } });
    for (const role of ['BROKER_ADMIN', 'BROKER_AGENT'] as const) {
      const user = await db.user.create({
        data: {
          name: role,
          role,
          organizationId: organization.id,
          email: `${role}.${uid}@e2e.test`,
          ...(role === 'BROKER_AGENT' ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view', ASSIGNED_INVENTORY_EDIT_GRANT] } : {}),
        },
        include: { organization: true },
      });
      const token = (await app.get(AuthService).issue(user)).accessToken;
      if (role === 'BROKER_ADMIN') admin = token;
      else {
        agent = token;
        agentId = user.id;
      }
    }
  });
  afterAll(async () => {
    await app?.close();
    rmSync(mediaRoot, { recursive: true, force: true });
  });
  it('keeps the Agent role and permits all existing field edits only while assigned, without granting grade/delete/reassignment rights', async () => {
    const item = (
      await api()
        .post('/api/inventory')
        .set(h(admin))
        .send({ sector: 'Sector 45', houseNo: 'Assigned editor property', assignedToId: agentId, notes: 'Original' })
        .expect(201)
    ).body;
    const read = (
      await api()
        .get('/api/inventory/' + item.id)
        .set(h(agent))
        .expect(200)
    ).body;
    expect(read.canEdit).toBe(true);
    expect(read.detailAccessMode).toBe('FULL');
    const update = (
      await api()
        .patch('/api/inventory/' + item.id)
        .set(h(agent))
        .send({
          expectedRevision: read.revision,
          houseNo: 'Updated assigned property',
          ownerPhone: '9999999999',
          notes: 'Confirmed directly with owner',
          contacts: [{ name: 'Owner', phone: '9999999999', role: 'OWNER' }],
          details: { propertyAge: 2 },
        })
        .expect(200)
    ).body;
    expect(update).toMatchObject({ houseNo: 'Updated assigned property', notes: 'Confirmed directly with owner', ownerPhone: '+919999999999' });
    expect(update.contacts).toHaveLength(1);
    await api()
      .patch('/api/inventory/' + item.id)
      .set(h(agent))
      .send({ expectedRevision: update.revision, details: { propertyGrade: 'A—Luxury' } })
      .expect(403);
    await api()
      .delete('/api/inventory/' + item.id)
      .set(h(agent))
      .expect(403);
    const unassigned = (await api().post('/api/inventory').set(h(admin)).send({ sector: 'Sector 45', houseNo: 'Not assigned' }).expect(201)).body;
    await api()
      .patch('/api/inventory/' + unassigned.id)
      .set(h(agent))
      .send({ notes: 'Forbidden' })
      .expect(404);
    await db.inventoryItem.update({ where: { id: item.id }, data: { assignedToId: null, revision: { increment: 1 } } });
    await api()
      .patch('/api/inventory/' + item.id)
      .set(h(agent))
      .send({ notes: 'Stale assignment', expectedRevision: update.revision })
      .expect(404);
    expect((await db.user.findUniqueOrThrow({ where: { id: agentId } })).role).toBe('BROKER_AGENT');
  });
  it('completes the existing Survey availability review with full fields on the same assigned record', async () => {
    const original = (
      await api()
        .post('/api/inventory')
        .set(h(admin))
        .send({ survey: true, incompleteConfirmed: true, assignedToId: agentId, ownerName: 'Known owner' })
        .expect(201)
    ).body;
    const updated = (
      await api()
        .patch('/api/inventory/' + original.id)
        .set(h(agent))
        .send({
          expectedRevision: original.revision,
          directoryMonth: inventoryMonth(),
          houseNo: '24',
          sector: 'Sector 45',
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'BUILDER_FLOOR',
          floor: '2nd',
          roomKind: 'BHK',
          bhk: 2,
          area: 1200,
          areaUnit: 'SQ_FT',
          furnishing: 'SEMI_FURNISHED',
          monthlyRent: 42000,
        })
        .expect(200)
    ).body;
    expect(updated).toMatchObject({ id: original.id, availability: 'AVAILABLE', status: 'ACTIVE', verificationStatus: 'VERIFIED', monthlyRent: 42000 });
    await api().post('/api/me/uploads/sign').set(h(agent)).send({ kind: 'listing', contentType: 'image/jpeg' }).expect(201);
    const photo = (
      await api()
        .patch('/api/inventory/' + original.id + '/photos')
        .set(h(agent))
        .send({ url: 'https://example.test/assigned-property.jpg' })
        .expect(200)
    ).body;
    expect(photo.photoUrls).toHaveLength(1);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: original.id } })).assignedToId).toBe(agentId);
  });
  it('preserves individual Half restrictions and does not allow an Agent to self-assign another property', async () => {
    const item = (await api().post('/api/inventory').set(h(admin)).send({ sector: 'Sector 45', assignedToId: agentId }).expect(201)).body;
    await api()
      .post(`/api/inventory/${item.id}/access/grant`)
      .set(h(admin))
      .send({ agentIds: [agentId], accessMode: 'HALF', durationHours: 2 })
      .expect(201);
    const restricted = (
      await api()
        .get('/api/inventory/' + item.id)
        .set(h(agent))
        .expect(200)
    ).body;
    expect(restricted).toMatchObject({ detailAccessMode: 'HALF', canEdit: false });
    await api()
      .patch('/api/inventory/' + item.id)
      .set(h(agent))
      .send({ notes: 'Do not bypass Half' })
      .expect(403);
    await api().patch(`/api/inventory/${item.id}/photos`).set(h(agent)).send({ url: 'https://example.test/denied.jpg' }).expect(403);
    const other = (await api().post('/api/inventory').set(h(admin)).send({ sector: 'Sector 45' }).expect(201)).body;
    await api()
      .patch('/api/inventory/' + other.id)
      .set(h(agent))
      .send({ assignedToId: agentId })
      .expect(404);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: other.id } })).assignedToId).toBe(other.assignedToId);
  });
  it('rechecks revoked grants on every write', async () => {
    const item = (await api().post('/api/inventory').set(h(admin)).send({ sector: 'Sector 45', assignedToId: agentId }).expect(201)).body;
    await db.user.update({ where: { id: agentId }, data: { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view'] } });
    await api()
      .patch('/api/inventory/' + item.id)
      .set(h(agent))
      .send({ notes: 'Revoked' })
      .expect(403);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).notes).not.toBe('Revoked');
  });
});
