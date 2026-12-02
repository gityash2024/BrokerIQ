import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Private Inbox folders: ownership, all channels and atomic moves (isolated PostgreSQL)', () => {
  let app: INestApplication, db: PrismaService, org: string, otherOrg: string;
  let admin: any, agent: any, peer: any, foreign: any, delegated: any, customer: any, otherCustomer: any;
  let chats: any[], hidden: any, foreignChat: any, customerChat: any, otherCustomerChat: any, first: any, second: any;
  const base = '/api/messaging/folders',
    own = '/api/chat/folders',
    auth = (actor: any) => ({ Authorization: 'Bearer ' + actor.token });
  const http = () => request(app.getHttpServer());
  const uid = `${Date.now()}-${Math.random()}`;
  async function actor(role: any, organizationId: string | null, delegatedPermissions: string[] = []) {
    const user = await db.user.create({
      data: { role, organizationId, name: 'Isolated personal folder fixture', email: `folders.${Math.random()}.${uid}@e2e.test`, delegatedPermissions },
      include: { organization: true },
    });
    return { ...user, token: (await app.get(AuthService).issue(user)).accessToken };
  }
  async function create(actor = admin, name = 'Work', endpoint = base) {
    return (await http().post(endpoint).set(auth(actor)).send({ name, color: '#059669' }).expect(201)).body;
  }
  function move(actor: any, ids: string[], folderId: string | null, extra: any = {}, endpoint = base) {
    return http()
      .post(endpoint + '/move')
      .set(auth(actor))
      .send({ conversationIds: ids, folderId, scope: endpoint === own ? 'PERSONAL' : 'BROKER', ...extra });
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Folder scope fixture', slug: 'folders-' + uid } })).id;
    otherOrg = (await db.organization.create({ data: { name: 'Other folder fixture', slug: 'folders-other-' + uid } })).id;
    admin = await actor('BROKER_ADMIN', org);
    agent = await actor('BROKER_AGENT', org);
    peer = await actor('BROKER_AGENT', org);
    foreign = await actor('BROKER_ADMIN', otherOrg);
    delegated = await actor('SUB_BROKER_ADMIN', org, ['inbox:view']);
    customer = await actor('USER', null);
    otherCustomer = await actor('USER', null);
    const lead = await db.lead.create({
      data: { organizationId: org, assignedToId: agent.id, name: 'Owned category fixture', phone: '+919600000001', source: 'HOUSING' },
    });
    const peerLead = await db.lead.create({
      data: { organizationId: org, assignedToId: peer.id, name: 'Peer category fixture', phone: '+919600000002', source: 'HOUSING' },
    });
    chats = [];
    for (const channel of ['WHATSAPP', 'CHAT', 'SMS', 'EMAIL'] as const)
      chats.push(
        await db.conversation.create({
          data: { organizationId: org, channel, leadId: lead.id, contactKey: 'own-' + channel + uid, contactName: 'Owned category fixture', unreadCount: 3 },
        }),
      );
    hidden = await db.conversation.create({ data: { organizationId: org, channel: 'WHATSAPP', leadId: peerLead.id, contactKey: 'peer-' + uid } });
    foreignChat = await db.conversation.create({ data: { organizationId: otherOrg, channel: 'SMS', contactKey: 'foreign-' + uid } });
    customerChat = await db.conversation.create({ data: { organizationId: org, channel: 'CHAT', userId: customer.id, contactKey: customer.id } });
    otherCustomerChat = await db.conversation.create({
      data: { organizationId: org, channel: 'CHAT', userId: otherCustomer.id, contactKey: otherCustomer.id },
    });
  });
  afterAll(async () => {
    await app?.close();
  });
  it('starts with All/Unfiled data and creates only user-named private folders', async () => {
    const before = await http()
      .get(base + '?scope=BROKER&channel=WHATSAPP')
      .set(auth(admin))
      .expect(200);
    expect(before.body.folders).toEqual([]);
    expect(before.body.allCount).toBe(2);
    first = await create();
    second = await create(admin, 'Follow up');
    const privateList = await http()
      .get(base + '?scope=BROKER&channel=WHATSAPP')
      .set(auth(agent))
      .expect(200);
    expect(privateList.body.folders).toEqual([]);
    expect(privateList.body.allCount).toBe(1);
    await create(agent, 'Work'); // Same name is valid for a different owner.
    await http().post(base).set(auth(admin)).send({ name: 'Ｗｏｒｋ', color: '#059669' }).expect(409);
    await http().post(base).set(auth(admin)).send({ name: ' ', color: '#059669' }).expect(400);
  });
  it('moves all four channels without changing conversation content, unread counts or lead assignments', async () => {
    const before = await db.conversation.findMany({ where: { id: { in: chats.map((chat) => chat.id) } }, orderBy: { id: 'asc' } });
    await move(
      admin,
      chats.map((chat) => chat.id),
      first.id,
    ).expect(201);
    const after = await db.conversation.findMany({ where: { id: { in: chats.map((chat) => chat.id) } }, orderBy: { id: 'asc' } });
    expect(after).toEqual(before);
    for (const chat of chats) {
      const result = await http()
        .get(`/api/whatsapp/conversations?channel=${chat.channel}&folder=${first.id}&q=Owned&unread=true&paginated=true`)
        .set(auth(admin))
        .expect(200);
      expect(result.body.items.map((item: any) => item.id)).toEqual([chat.id]);
    }
    expect((await db.lead.findUniqueOrThrow({ where: { id: chats[0].leadId } })).assignedToId).toBe(agent.id);
  });
  it('preserves each owner’s independent membership and keeps one custom folder per user/chat', async () => {
    const agentFolder = (
      await http()
        .get(base + '?scope=BROKER&channel=WHATSAPP')
        .set(auth(agent))
        .expect(200)
    ).body.folders[0];
    await move(agent, [chats[0].id], agentFolder.id).expect(201);
    await move(admin, [chats[0].id], second.id, { expectedFolders: { [chats[0].id]: first.id } }).expect(201);
    const rows = await db.inboxFolderEntry.findMany({ where: { conversationId: chats[0].id } });
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.userId === admin.id)?.folderId).toBe(second.id);
    expect(rows.find((row) => row.userId === agent.id)?.folderId).toBe(agentFolder.id);
    await move(admin, [chats[0].id], first.id, { expectedFolders: { [chats[0].id]: first.id } }).expect(409);
  });
  it('rejects foreign folders and atomic mixed-access moves without partial changes', async () => {
    await http()
      .patch(base + '/' + first.id)
      .set(auth(agent))
      .send({ name: 'Intrusion', color: '#059669', revision: first.revision })
      .expect(404);
    await move(agent, [chats[0].id], first.id).expect(404);
    await move(admin, [chats[0].id, foreignChat.id], first.id).expect(404);
    const agentFolder = (
      await http()
        .get(base + '?scope=BROKER&channel=WHATSAPP')
        .set(auth(agent))
        .expect(200)
    ).body.folders[0];
    await move(agent, [chats[0].id, hidden.id], agentFolder.id).expect(404);
    expect(
      (await db.inboxFolderEntry.findUniqueOrThrow({ where: { userId_conversationId: { userId: admin.id, conversationId: chats[0].id } } })).folderId,
    ).toBe(second.id);
    await http()
      .get('/api/whatsapp/conversations?folder=' + first.id)
      .set(auth(foreign))
      .expect(404);
  });
  it('lets view-only delegated users organise their own visible chats while send permissions stay denied', async () => {
    const folder = await create(delegated, 'Private delegated work');
    await move(delegated, [chats[0].id], folder.id).expect(201);
    await http().post('/api/whatsapp/send').set(auth(delegated)).send({ conversationId: chats[0].id, text: 'Never sent' }).expect(403);
  });
  it('renames with a revision check, archives only a folder and preserves All/Unfiled chats', async () => {
    const updated = await http()
      .patch(base + '/' + second.id)
      .set(auth(admin))
      .send({ name: 'Reviewed', color: '#9333ea', revision: second.revision })
      .expect(200);
    await http()
      .patch(base + '/' + second.id)
      .set(auth(admin))
      .send({ name: 'Stale update', color: '#9333ea', revision: second.revision })
      .expect(409);
    await http()
      .delete(base + '/' + second.id)
      .set(auth(admin))
      .send({ revision: updated.body.revision })
      .expect(200);
    const all = await http().get('/api/whatsapp/conversations?channel=WHATSAPP&paginated=true').set(auth(admin)).expect(200);
    expect(all.body.items.some((item: any) => item.id === chats[0].id)).toBe(true);
    const unfiled = await http().get('/api/whatsapp/conversations?channel=WHATSAPP&folder=UNFILED&paginated=true').set(auth(admin)).expect(200);
    expect(unfiled.body.items.some((item: any) => item.id === chats[0].id)).toBe(true);
    expect(await db.conversation.count({ where: { id: { in: chats.map((chat) => chat.id) } } })).toBe(4);
    const replacement = await create(admin, 'Reviewed');
    expect(replacement.id).not.toBe(second.id);
    expect(await db.inboxFolderEntry.count({ where: { folderId: replacement.id } })).toBe(0);
  });
  it('supports personal customer chats without exposing another customer’s folders or conversations', async () => {
    const folder = await create(customer, 'My broker conversations', own);
    await move(customer, [customerChat.id], folder.id, {}, own).expect(201);
    await move(customer, [otherCustomerChat.id], folder.id, {}, own).expect(404);
    const threads = await http()
      .get('/api/chat/threads?folder=' + folder.id)
      .set(auth(customer))
      .expect(200);
    expect(threads.body.map((item: any) => item.id)).toEqual([customerChat.id]);
    await http()
      .get('/api/chat/threads?folder=' + folder.id)
      .set(auth(otherCustomer))
      .expect(404);
    const counts = await http()
      .get(own + '?scope=PERSONAL&channel=CHAT')
      .set(auth(customer))
      .expect(200);
    expect(counts.body.allCount).toBe(1);
    expect(counts.body.folders[0].count).toBe(1);
    await http()
      .get(base + '?scope=BROKER')
      .set(auth(customer))
      .expect(403);
  });
  it('removes membership without deleting chats and returns only accessible assignments', async () => {
    await move(admin, [chats[1].id], null).expect(201);
    expect(await db.conversation.findUnique({ where: { id: chats[1].id } })).not.toBeNull();
    const assignments = await http()
      .post(base + '/assignments')
      .set(auth(admin))
      .send({ scope: 'BROKER', conversationIds: chats.map((chat) => chat.id) })
      .expect(201);
    expect(assignments.body.assignments[chats[1].id]).toBeNull();
    await http()
      .post(base + '/assignments')
      .set(auth(agent))
      .send({ scope: 'BROKER', conversationIds: [hidden.id] })
      .expect(404);
  });
});
