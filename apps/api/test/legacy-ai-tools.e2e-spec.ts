import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { AiService } from '../src/core/ai/ai.service';

/** Actual HTTP/PostgreSQL; only inference is deterministic and never contacts a provider. */
describe('Legacy AI rental drafts and description boundaries', () => {
  let app: INestApplication, db: PrismaService, admin: string, agent: string, other: string, blocked: string, firm: string, loc: string;
  const inference = { vision: jest.fn(), chat: jest.fn() };
  const uid = randomUUID(),
    headers = (token = admin) => ({ Authorization: 'Bearer ' + token });
  const api = () => request(app.getHttpServer());
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AiService)
      .useValue(inference)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    firm = (await db.organization.create({ data: { name: 'Isolated legacy AI verification', slug: 'legacy-ai-' + uid } })).id;
    const foreign = (await db.organization.create({ data: { name: 'Isolated legacy AI boundary', slug: 'legacy-other-' + uid } })).id;
    loc = (await db.locality.create({ data: { name: 'Isolated Sector 46', slug: 'legacy-sector-' + uid, latitude: 28.445, longitude: 77.05, highlights: [] } }))
      .id;
    for (const [name, role, organizationId, restrictions] of [
      ['admin', 'BROKER_ADMIN', firm, []],
      ['agent', 'BROKER_AGENT', firm, []],
      ['other', 'BROKER_ADMIN', foreign, []],
      ['blocked', 'BROKER_ADMIN', firm, ['ai', 'post']],
    ] as const) {
      const user = await db.user.create({
        data: { name, role, organizationId, email: `${name}.legacy.${uid}@e2e.test`, restrictions: [...restrictions] },
        include: { organization: true },
      });
      const token = (await app.get(AuthService).issue(user)).accessToken;
      if (name === 'admin') admin = token;
      else if (name === 'agent') agent = token;
      else if (name === 'other') other = token;
      else blocked = token;
    }
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    inference.vision.mockReset().mockResolvedValue(JSON.stringify({ rows: [], rawText: 'No recorded property' }));
    inference.chat.mockReset().mockResolvedValue('Reviewed property facts only.');
  });
  const row = (clientRowId = randomUUID()) => ({
    clientRowId,
    localityId: loc,
    propertyType: 'APARTMENT',
    price: 42000,
    bedrooms: 2,
    unit: 'QA-3',
    contactName: 'Recorded owner',
    contactPhone: '9811100001',
  });
  it('keeps scans as editable data and enforces output validation instead of a false empty success', async () => {
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    await api().post('/api/ai/scan').set(headers()).send({ image }).expect(201);
    expect(inference.vision.mock.calls[0][2]).toMatchObject({ freeOnly: true, feature: 'scanner' });
    expect(inference.vision.mock.calls[0][2].responseSchema).toBeDefined();
    inference.vision.mockResolvedValueOnce('not json');
    await api().post('/api/ai/scan').set(headers()).send({ image }).expect(400);
    inference.vision.mockResolvedValueOnce(JSON.stringify({ unexpected: 'not a scan' }));
    await api().post('/api/ai/scan').set(headers()).send({ image }).expect(400);
    expect(await db.listing.count({ where: { organizationId: firm } })).toBe(0);
  });
  it('makes a retry and concurrent duplicate import create one private draft, preserving all recorded fields', async () => {
    const payload = { rows: [row()], submit: false };
    const responses = await Promise.all([
      api().post('/api/ai/scan/import').set(headers()).send(payload),
      api().post('/api/ai/scan/import').set(headers()).send(payload),
    ]);
    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    expect(responses[0].body.ids).toEqual(responses[1].body.ids);
    const saved = await db.listing.findUniqueOrThrow({ where: { id: responses[0].body.ids[0] } });
    expect(saved).toMatchObject({
      status: 'DRAFT',
      price: 42000,
      localityId: loc,
      organizationId: firm,
      contactName: 'Recorded owner',
      contactPhone: '9811100001',
    });
    expect(await db.listing.count({ where: { organizationId: firm } })).toBe(1);
    await api()
      .post('/api/ai/scan/import')
      .set(headers())
      .send({ ...payload, rows: [{ ...payload.rows[0], price: 50000 }] })
      .expect(409);
  });
  it('retains partial row errors and supports the existing no-key caller without publishing', async () => {
    const good = row(),
      bad = { ...row(), localityId: null };
    const created = (
      await api()
        .post('/api/ai/scan/import')
        .set(headers())
        .send({ rows: [good, bad], submit: true })
        .expect(201)
    ).body;
    expect(created.created).toBe(1);
    expect(created.errors[0].index).toBe(1);
    expect(await db.listing.findUniqueOrThrow({ where: { id: created.ids[0] } })).toMatchObject({ status: 'PENDING_REVIEW' });
    const { clientRowId, ...legacy } = row();
    await api()
      .post('/api/ai/scan/import')
      .set(headers())
      .send({ rows: [legacy], submit: false })
      .expect(201);
    await api()
      .post('/api/ai/scan/import')
      .set(headers())
      .send({ rows: [{ ...legacy, price: -1 }], submit: false })
      .expect(400);
  });
  it('keeps same client row IDs independent across firms and creators', async () => {
    const entry = row();
    const a = (
      await api()
        .post('/api/ai/scan/import')
        .set(headers())
        .send({ rows: [entry] })
        .expect(201)
    ).body;
    const b = (
      await api()
        .post('/api/ai/scan/import')
        .set(headers(other))
        .send({ rows: [entry] })
        .expect(201)
    ).body;
    const c = (
      await api()
        .post('/api/ai/scan/import')
        .set(headers(agent))
        .send({ rows: [entry] })
        .expect(201)
    ).body;
    expect(new Set([a.ids[0], b.ids[0], c.ids[0]]).size).toBe(3);
  });
  it('returns description suggestions only and preserves restrictions and the form contract', async () => {
    const before = await db.listing.count({ where: { organizationId: firm } });
    await api().post('/api/listings/ai/description').set(headers()).send({ propertyType: 'APARTMENT', purpose: 'RENT', price: 42000 }).expect(201);
    expect(inference.chat.mock.calls[0][1]).toMatchObject({ freeOnly: true, feature: 'listing_description' });
    expect(await db.listing.count({ where: { organizationId: firm } })).toBe(before);
    await api().post('/api/listings/ai/description').set(headers(blocked)).send({ purpose: 'RENT' }).expect(403);
    await api()
      .post('/api/ai/scan/import')
      .set(headers(blocked))
      .send({ rows: [row()] })
      .expect(403);
    await api()
      .post('/api/ai/scan/import')
      .send({ rows: [row()] })
      .expect(401);
  });
});
