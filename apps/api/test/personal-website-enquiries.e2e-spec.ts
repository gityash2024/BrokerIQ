import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { AuthService } from '../src/modules/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';

jest.mock('../src/config/env', () => {
  const actual = jest.requireActual('../src/config/env');
  return {
    ...actual,
    env: () => ({
      ...actual.env(),
      PERSONAL_WEBSITE_INBOX_ORG_SLUG: 'personal-website-inbox-test',
      PERSONAL_WEBSITE_INBOX_ORIGIN: 'https://olivestate.example.test',
    }),
  };
});

const route = '/api/public/personal-website-enquiries';
const origin = 'https://olivestate.example.test';
const slug = 'personal-website-inbox-test';

describe('Personal website enquiries', () => {
  let app: INestApplication;
  let database: PrismaService;
  let firmId: string;
  let owner: string;
  let outsider: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({imports: [AppModule]}).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    database = app.get(PrismaService);
    const auth = app.get(AuthService);
    async function admin(suffix: string, organizationSlug: string) {
      const org = await database.organization.create({ data: { slug: organizationSlug, name: 'Website inbox test' } });
      const user = await database.user.create({
        data: { name: suffix, email: suffix + randomUUID() + '@example.test', role: 'BROKER_ADMIN', organizationId: org.id },
        include: { organization: true },
      });
      return [org.id, (await auth.issue(user)).accessToken];
    }
    [firmId, owner] = await admin('recipient', slug);
    [, outsider] = await admin('other', 'other-' + slug);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('accepts configured origin, delivers enquiry and visit to the same tenant inbox, and deduplicates a retry', async () => {
    const api = request(app.getHttpServer());
    await api.options(route).set('Origin', origin).set('Access-Control-Request-Method','POST').expect(204)
      .expect('Access-Control-Allow-Origin', origin);
    const entry = { requestId: randomUUID(), kind: 'enquiry', name: 'Test visitor', phone: '9998000001',
      email: '', intent: 'Rent', locality: 'Sector 57', property: 'apartments', message: 'Apartment enquiry',
      visitDate: '', consent: true, fax: '' };
    await api.post(route).set('Origin', 'https://another.example.test').send(entry).expect(403);
    await api.post(route).set('Origin', origin).send({ ...entry, organizationId: 'other' }).expect(400);
    await api.post(route).set('Origin', origin).send(entry).expect(200, { ok: true });
    await api.post(route).set('Origin', origin).send(entry).expect(200, { ok: true });
    await api.post(route).set('Origin', origin).send({ ...entry, requestId: randomUUID(), kind: 'visit', visitDate: '2027-01-15' }).expect(200);
    const thread = await database.conversation.findFirstOrThrow({ where: { organizationId: firmId, channel: 'CHAT' } });
    expect(thread.unreadCount).toBe(2);
    expect(thread.lastPreview).toBe('Personal Website · Site visit request');
    const list = await api.get('/api/whatsapp/conversations?channel=CHAT&paginated=true').set('Authorization','Bearer ' + owner).expect(200);
    expect(list.body.items.map((item: {id:string})=>item.id)).toContain(thread.id);
    const messages = await api.get('/api/chat/threads/' + thread.id).set('Authorization','Bearer ' + owner).expect(200);
    expect(messages.body.items).toHaveLength(2);
    expect(messages.body.items.every((item: {meta:{tag:string}})=>item.meta.tag === 'Personal Website')).toBe(true);
    await api.get('/api/chat/threads/' + thread.id).set('Authorization','Bearer ' + outsider).expect(403);
    await api.post('/api/chat/threads/' + thread.id).set('Authorization','Bearer ' + owner).send({text:'This should not be marked sent.'}).expect(400);
  });
});
