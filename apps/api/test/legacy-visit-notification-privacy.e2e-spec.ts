import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import { RealtimeGateway } from '../src/core/realtime/realtime.gateway';
import { VISIT_REMINDER_BODY } from '../src/core/notifications/notification-presentation';

describe('Legacy visit reminder presentation preserves durable history', () => {
  let app: INestApplication, db: PrismaService, org: string, recipient: string, token: string;
  let ids: string[], unrelated: string, otherRecipientNote: string;
  const secret = 'PRIVATE-LEGACY-ADDRESS https://meet.example.test/private-room';
  const stamp = Date.now().toString(36);
  const api = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: 'Bearer ' + token });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Isolated legacy notice privacy', slug: 'legacy-notice-' + stamp } })).id;
    const user = await db.user.create({
      data: { name: 'Notice recipient', email: `notice.${stamp}@e2e.test`, organizationId: org, role: 'BROKER_AGENT' },
      include: { organization: true },
    });
    recipient = user.id;
    token = (await app.get(AuthService).issue(user)).accessToken;
    const lead = await db.lead.create({ data: { organizationId: org, assignedToId: recipient, name: 'Notice client', phone: '+919755550001' } });
    const notes = await db.notification.createManyAndReturn({
      data: Array.from({ length: 53 }, (_, i) => ({
        userId: recipient,
        kind: 'VISIT_REMINDER',
        title: 'Historical visit ' + i,
        body: secret,
        link: '/broker/leads/' + lead.id,
        ...(i % 2 ? { data: { leadId: lead.id } } : {}),
      })),
    });
    ids = notes.map(({ id }) => id);
    unrelated = (await db.notification.create({ data: { userId: recipient, kind: 'SYSTEM', title: 'Unrelated note', body: secret } })).id;
    const other = await db.user.create({
      data: { name: 'Another recipient', email: `other-notice.${stamp}@e2e.test`, organizationId: org, role: 'BROKER_ADMIN' },
    });
    otherRecipientNote = (await db.notification.create({ data: { userId: other.id, kind: 'VISIT_REMINDER', title: 'Another account', body: secret } })).id;
  });
  afterAll(async () => {
    if (db && org) {
      const members = await db.user.findMany({ where: { organizationId: org }, select: { id: true } });
      await db.organization.delete({ where: { id: org } });
      await db.user.deleteMany({ where: { id: { in: members.map(({ id }) => id) } } });
    }
    await app?.close();
  });
  it('projects both pages of legacy bodies while preserving counts, unrelated kinds and stored history', async () => {
    const first = await api().get('/api/me/notifications').set(auth()).expect(200);
    expect(first.headers['cache-control']).toBe('private, no-store');
    expect(first.body.unreadCount).toBe(54);
    expect(first.body.items).toHaveLength(50);
    const next = await api().get('/api/me/notifications').query({ cursor: first.body.nextCursor }).set(auth()).expect(200);
    expect(next.body.nextCursor).toBeNull();
    const all = [...first.body.items, ...next.body.items];
    expect(all).toHaveLength(54);
    expect(all.filter((note: any) => note.kind === 'VISIT_REMINDER').every((note: any) => note.body === VISIT_REMINDER_BODY)).toBe(true);
    expect(all.find((note: any) => note.id === unrelated).body).toBe(secret);
    expect(all.some((note: any) => note.id === otherRecipientNote)).toBe(false);
    expect(await db.notification.count({ where: { id: { in: ids }, body: secret } })).toBe(53);
  });
  it('projects the opened response, retains history and read actions, and rejects another account', async () => {
    const opened = await api()
      .post('/api/me/notifications/' + ids[0] + '/open')
      .set(auth())
      .expect(201);
    expect(opened.headers['cache-control']).toBe('private, no-store');
    expect(opened.body.body).toBe(VISIT_REMINDER_BODY);
    const original = await db.notification.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(original.body).toBe(secret);
    expect(original.readAt).not.toBeNull();
    const unread = await api().get('/api/me/notifications?unread=true').set(auth()).expect(200);
    expect(unread.body.unreadCount).toBe(53);
    expect(unread.body.items.some((note: any) => note.id === ids[0])).toBe(false);
    const otherKind = await api()
      .post('/api/me/notifications/' + unrelated + '/open')
      .set(auth())
      .expect(201);
    expect(otherKind.body.body).toBe(secret);
    await api()
      .post('/api/me/notifications/' + otherRecipientNote + '/open')
      .set(auth())
      .expect(404);
  });
  it('also presents an old saved reminder safely on realtime dispatch without rewriting its original body', async () => {
    const original = await db.notification.findUniqueOrThrow({ where: { id: ids[1] } });
    const realtime = jest.spyOn(app.get(RealtimeGateway), 'toUser');
    try {
      await app.get(NotificationsService).dispatchSaved(original);
      expect(realtime).toHaveBeenCalledWith(recipient, 'notification', expect.objectContaining({ body: VISIT_REMINDER_BODY }));
      expect((await db.notification.findUniqueOrThrow({ where: { id: ids[1] } })).body).toBe(secret);
    } finally {
      realtime.mockRestore();
    }
  });
});
