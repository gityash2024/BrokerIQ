import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { inventoryMonth } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

/** Actual PostgreSQL acceptance: advisory completeness never bypasses types, permissions or authoritative transitions. */
describe('Explicit partial Inventory and Survey saves', () => {
  let app: INestApplication, db: PrismaService, admin: string, agent: string, foreign: string, firm: string;
  const headers = (token = admin) => ({ Authorization: 'Bearer ' + token });
  const api = () => request(app.getHttpServer());
  const uid = randomUUID();
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    firm = (await db.organization.create({ data: { name: 'Isolated partial-save verification', slug: 'partial-' + uid } })).id;
    const other = (await db.organization.create({ data: { name: 'Isolated partial-save boundary', slug: 'partial-other-' + uid } })).id;
    for (const [name, role, organizationId] of [
      ['admin', 'BROKER_ADMIN', firm],
      ['agent', 'BROKER_AGENT', firm],
      ['foreign', 'BROKER_ADMIN', other],
    ] as const) {
      const user = await db.user.create({ data: { name, role, organizationId, email: `${name}.partial.${uid}@e2e.test` }, include: { organization: true } });
      const token = (await app.get(AuthService).issue(user)).accessToken;
      if (name === 'admin') admin = token;
      else if (name === 'agent') agent = token;
      else foreign = token;
    }
  });
  afterAll(async () => {
    await app?.close();
  });

  it('saves name-only and Survey partials after explicit confirmation without inventing location, price or availability', async () => {
    await api().post('/api/inventory').set(headers()).send({ ownerName: 'Recorded name only' }).expect(400);
    const key = randomUUID();
    const payload = { ownerName: 'Recorded name only', incompleteConfirmed: true, clientMutationId: key };
    const created = (await api().post('/api/inventory').set(headers()).send(payload).expect(201)).body;
    const replay = (await api().post('/api/inventory').set(headers()).send(payload).expect(201)).body;
    expect(replay.id).toBe(created.id);
    const stored = await db.inventoryItem.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored).toMatchObject({
      ownerName: payload.ownerName,
      sector: null,
      address: null,
      houseNo: null,
      monthlyRent: null,
      availability: 'UNKNOWN',
      status: 'DRAFT',
    });
    expect(stored).not.toHaveProperty('incompleteConfirmed');
    expect(await db.inventoryItem.count({ where: { organizationId: firm, clientMutationId: key } })).toBe(1);
    const survey = (
      await api().post('/api/inventory').set(headers(agent)).send({ survey: true, ownerName: 'Survey name only', incompleteConfirmed: true }).expect(201)
    ).body;
    expect(await db.inventoryItem.findUniqueOrThrow({ where: { id: survey.id } })).toMatchObject({
      sourceType: 'SURVEY',
      status: 'DRAFT',
      availability: 'UNKNOWN',
      verificationStatus: 'NEEDS_REVIEW',
      houseNo: null,
      sector: null,
    });
  });

  it('preserves validation, revision conflicts, private sparse fields and firm boundaries after confirmation', async () => {
    const initial = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({ sector: 'Sector 45', houseNo: 'Private original', ownerPhone: '9999999999', notes: 'Original note' })
        .expect(201)
    ).body;
    for (const invalid of [{ monthlyRent: -1 }, { contacts: [{ phone: 'invalid' }] }, { area: 999 }, { purpose: 'SALE', monthlyRent: 5000 }])
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({ ...invalid, incompleteConfirmed: true })
        .expect(400);
    const edited = (
      await api()
        .patch('/api/inventory/' + initial.id)
        .set(headers())
        .send({ notes: 'Updated note', incompleteConfirmed: true, expectedRevision: initial.revision })
        .expect(200)
    ).body;
    expect(edited.revision).toBe(initial.revision + 1);
    expect(await db.inventoryItem.findUniqueOrThrow({ where: { id: initial.id } })).toMatchObject({
      houseNo: 'Private original',
      ownerPhone: '+919999999999',
      notes: 'Updated note',
    });
    await api()
      .patch('/api/inventory/' + initial.id)
      .set(headers())
      .send({ notes: 'Stale', incompleteConfirmed: true, expectedRevision: initial.revision })
      .expect(409);
    await api()
      .patch('/api/inventory/' + initial.id)
      .set(headers(foreign))
      .send({ notes: 'Forbidden', incompleteConfirmed: true })
      .expect(404);
    await api()
      .post('/api/inventory')
      .set(headers())
      .send({ incompleteConfirmed: true, directoryMonth: inventoryMonth(), ownerName: 'Must not become available' })
      .expect(400);
    await api()
      .post('/api/inventory')
      .set(headers())
      .send({ incompleteConfirmed: true, status: 'ACTIVE', availability: 'AVAILABLE', ownerName: 'Must not bypass availability' })
      .expect(400);
    await api()
      .patch('/api/inventory/' + initial.id)
      .set(headers())
      .send({ incompleteConfirmed: true, status: 'RENTED', availability: 'RENTED', expectedRevision: edited.revision })
      .expect(400);
  });

  it('allows explicit incomplete survey contact capture but rejects malformed phones and duplicate unit identities', async () => {
    const body = { incompleteConfirmed: true, clientMutationId: randomUUID(), contacts: [{ name: 'Recorded owner', role: 'OWNER' }], units: [{}] };
    const created = (await api().post('/api/inventory/survey-units').set(headers()).send(body).expect(201)).body;
    expect(created.items).toHaveLength(1);
    expect(await db.inventoryItem.findUniqueOrThrow({ where: { id: created.items[0].id } })).toMatchObject({
      houseNo: null,
      sector: null,
      status: 'DRAFT',
      availability: 'UNKNOWN',
    });
    expect(await db.inventoryContact.findFirst({ where: { inventoryId: created.items[0].id } })).toMatchObject({ name: 'Recorded owner', phone: null });
    await api()
      .post('/api/inventory/survey-units')
      .set(headers())
      .send({ ...body, clientMutationId: randomUUID(), contacts: [{ phone: 'bad', role: 'OWNER' }] })
      .expect(400);
    await api()
      .post('/api/inventory/survey-units')
      .set(headers())
      .send({ ...body, clientMutationId: randomUUID(), units: [{}, {}] })
      .expect(400);
    const noConfirmation = { clientMutationId: randomUUID(), contacts: body.contacts, units: [{}] };
    await api().post('/api/inventory/survey-units').set(headers()).send(noConfirmation).expect(400);
  });
});
