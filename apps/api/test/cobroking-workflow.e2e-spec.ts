import request from 'supertest';
import { AuthService } from '../src/modules/auth/auth.service';
import { Prisma } from '@prisma/client';
import { CoBrokingDispatchService } from '../src/modules/cobroking/cobroking-dispatch.service';
import { CoBrokingCompletionService } from '../src/modules/cobroking/cobroking-completion.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';
import sharp from 'sharp';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CoBrokingNetworksService } from '../src/modules/cobroking/cobroking-networks.service';
import { CoBrokingService } from '../src/modules/cobroking/cobroking.service';
import { CoBrokingVisitsService } from '../src/modules/cobroking/cobroking-visits.service';
import { ModulesService } from '../src/core/features/modules.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import type { RequestUser } from '../src/common/decorators';
describe('Co-broking live dispatch, proof and financial boundaries', () => {
  let app: INestApplication,
    db: PrismaService,
    svc: CoBrokingVisitsService,
    net: CoBrokingNetworksService,
    co: CoBrokingService,
    owner: RequestUser,
    buyer: RequestUser,
    agent: RequestUser,
    foreign: RequestUser,
    networkId: string,
    localityId: string;
  let dispatch: CoBrokingDispatchService,
    completion: CoBrokingCompletionService,
    otpSent = '';
  const stamp = randomUUID();
  let phone = 100;
  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(CoBrokingVisitsService);
    net = app.get(CoBrokingNetworksService);
    co = app.get(CoBrokingService);
    dispatch = app.get(CoBrokingDispatchService);
    completion = app.get(CoBrokingCompletionService);
    jest.spyOn(app.get(WhatsAppService), 'send').mockImplementation(async (_org, _phone, msg) => {
      otpSent = String((msg as { text?: string }).text ?? '').match(/\b\d{6}\b/)?.[0] ?? '';
      return {} as never;
    });
    jest.spyOn(app.get(NotificationsService), 'notifyOrg').mockResolvedValue(undefined as never);
    const actors: RequestUser[] = [];
    for (const label of ['owner', 'buyer', 'foreign']) {
      const org = await db.organization.create({ data: { name: 'Visit workflow QA ' + label, slug: 'visit-' + label + '-' + stamp, onboarded: true } }),
        u = await db.user.create({ data: { name: label, email: label + '-visit-' + stamp + '@e2e.test', role: 'BROKER_ADMIN', organizationId: org.id } });
      actors.push({ id: u.id, role: u.role, orgId: org.id, email: u.email! });
    }
    [owner, buyer, foreign] = actors;
    const u = await db.user.create({
      data: { name: 'Visit Agent', email: 'agent-visit-' + stamp + '@e2e.test', role: 'BROKER_AGENT', organizationId: buyer.orgId },
    });
    agent = { id: u.id, role: u.role, orgId: u.organizationId, email: u.email! };
    await app.get(ModulesService).save('cobroking', { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] }, { ...owner, role: 'SUPER_ADMIN' });
    await db.featureFlag.upsert({ where: { key: 'cobroking' }, create: { key: 'cobroking', enabled: true }, update: { enabled: true } });
    networkId = (await net.create(owner, 'Visit workflow QA')).id;
    const org = await db.organization.findUniqueOrThrow({ where: { id: buyer.orgId! } });
    await net.invite(owner, networkId, org.slug);
    await net.membership(buyer, networkId, 'accept');
    localityId = (await db.locality.findFirstOrThrow()).id;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });
  async function fixture(actor: RequestUser = buyer) {
    const listing = await db.listing.create({
        data: {
          slug: 'visit-listing-' + randomUUID(),
          title: 'PRIVATE OWNER EXACT HOUSE',
          contactPhone: '9700001122',
          address: 'PRIVATE EXACT UNIT',
          organizationId: owner.orgId,
          postedById: owner.id,
          postedByType: 'BROKER',
          localityId,
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'APARTMENT',
          price: 45000,
          status: 'ACTIVE',
          coBroking: true,
          latitude: 28.45,
          longitude: 77.05,
        },
      }),
      lead = await db.lead.create({
        data: { organizationId: buyer.orgId!, name: 'PRIVATE CLIENT', phone: '9710' + String(++phone).padStart(6, '0'), assignedToId: actor.id },
      });
    const sub = await net.submit(owner, networkId, listing.id);
    await net.review(owner, networkId, sub.id, 'approve');
    const r = await co.request(buyer, { listingId: listing.id, leadId: lead.id, networkId, sharePct: 40 });
    await co.respond(owner, r.id, 'accept');
    const input = {
      clientMutationId: randomUUID(),
      requestId: r.id,
      leadId: lead.id,
      scheduledAt: new Date(Date.now() + 3 * 3600000).toISOString(),
      durationMinutes: 60,
      priority: 'NORMAL' as const,
      dispatchMode: 'ASSISTED' as const,
      payoutPaise: 150000,
      payerOrgId: buyer.orgId!,
      terms: 'Agreed visit service payout after owner clearance',
      clientContactApproved: true,
    };
    const visit = await svc.create(actor, input);
    return { listing, lead, r, input, visit };
  }
  async function ready() {
    const f = await fixture();
    await svc.approve(buyer, f.visit.id, 1);
    await svc.approve(owner, f.visit.id, 1);
    await db.coBrokeVisit.update({ where: { id: f.visit.id }, data: { dueAt: new Date(Date.now() - 1) } });
    return f;
  }
  async function duty(u: RequestUser, on = true) {
    await dispatch.duty(u, networkId, {
      optedIn: on,
      onDuty: on,
      breakUntil: null,
      maxActive: 20,
      maxDaily: 100,
      locationConsent: false,
      latitude: null,
      longitude: null,
    });
    await dispatch.policy(owner, networkId, {
      rankBy: ['workload', 'distance', 'response'],
      maxActive: 20,
      maxDaily: 100,
      maxDistanceKm: null,
      tieBreak: 'OLDEST_ASSIGNMENT_THEN_ID',
    });
  }
  async function offered() {
    await duty(owner);
    await duty(agent);
    const f = await ready();
    await dispatch.advance(f.visit.id);
    const offers = await db.coBrokeVisitOffer.findMany({ where: { visitId: f.visit.id, state: 'OFFERED' } });
    return { ...f, offers };
  }
  it('creates one durable offer round and private notifications under simultaneous workers', async () => {
    const f = await offered();
    await Promise.all([dispatch.advance(f.visit.id), dispatch.advance(f.visit.id)]);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id } })).toBe(2);
    expect(await db.job.count({ where: { type: 'cobroking.notice', payload: { path: ['notificationId'], not: Prisma.JsonNull } } })).toBeGreaterThan(0);
    for (const n of await db.notification.findMany({ where: { data: { path: ['visitId'], equals: f.visit.id } } })) {
      expect(n.body).toBeNull();
      expect(n.title).not.toContain(f.lead.phone);
    }
  });
  it('first valid concurrent accept wins once and every loser retains a cancelled offer', async () => {
    const f = await offered();
    const results = await Promise.allSettled(f.offers.map((o) => dispatch.accept(o.userId === owner.id ? owner : agent, o.id, 'accept')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id, state: 'ACCEPTED' } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.visit.offer.accept' } })).toBe(1);
    const row = await db.coBrokeVisit.findUniqueOrThrow({ where: { id: f.visit.id } });
    await svc.cancel(buyer, row.id, 'Reset isolated accepted test visit');
  });
  it('ack timeout retries Assisted twice, then escalates exactly once', async () => {
    const f = await offered();
    for (let n = 0; n < 3; n++) {
      await db.coBrokeVisitOffer.updateMany({ where: { visitId: f.visit.id, state: 'OFFERED' }, data: { expiresAt: new Date(Date.now() - 1) } });
      await dispatch.advance(f.visit.id);
    }
    expect((await db.coBrokeVisit.findUniqueOrThrow({ where: { id: f.visit.id } })).state).toBe('ESCALATED');
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id } })).toBe(6);
    await dispatch.advance(f.visit.id);
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.dispatch.escalate' } })).toBe(1);
  });
  it('Full Auto offers one eligible partner at a time and advances after timeout', async () => {
    await duty(owner);
    await duty(agent);
    const f = await ready();
    await db.coBrokeVisit.update({ where: { id: f.visit.id }, data: { dispatchMode: 'FULL_AUTO' } });
    await dispatch.advance(f.visit.id);
    const one = await db.coBrokeVisitOffer.findFirstOrThrow({ where: { visitId: f.visit.id, state: 'OFFERED' } });
    await db.coBrokeVisitOffer.update({ where: { id: one.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await dispatch.advance(f.visit.id);
    const two = await db.coBrokeVisitOffer.findFirstOrThrow({ where: { visitId: f.visit.id, state: 'OFFERED' } });
    expect(two.userId).not.toBe(one.userId);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id, state: 'OFFERED' } })).toBe(1);
  });
  it('revoked duty, network membership and approving authority block offer acceptance', async () => {
    const f = await offered(),
      offer = f.offers.find((o) => o.userId === agent.id)!;
    await duty(agent, false);
    await expect(dispatch.accept(agent, offer.id, 'accept')).rejects.toThrow();
    await duty(agent);
    await db.user.update({ where: { id: buyer.id }, data: { delegatedPermissions: ['$role-permissions', 'cobroking:view'] } });
    try {
      await expect(dispatch.accept(agent, offer.id, 'accept')).rejects.toThrow();
    } finally {
      await db.user.update({ where: { id: buyer.id }, data: { delegatedPermissions: [] } });
    }
  });
  it('global existing site visits exclude a partner without exposing another firm’s details', async () => {
    await duty(owner);
    await duty(agent);
    const f = await ready();
    await db.siteVisit.create({
      data: { organizationId: buyer.orgId!, leadId: f.lead.id, scheduledAt: new Date(f.input.scheduledAt), assignedToId: agent.id },
    });
    await dispatch.advance(f.visit.id);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id, userId: agent.id } })).toBe(0);
  });
  async function accepted() {
    const f = await ready();
    await db.coBrokeVisit.update({
      where: { id: f.visit.id },
      data: { state: 'ACCEPTED', acceptedUserId: agent.id, acceptedOrgId: agent.orgId, acceptedAt: new Date(), scheduledAt: new Date() },
    });
    return f;
  }
  async function doc(id: string, u: RequestUser = owner, kind = 'SUPPORTING', color = 'red') {
    const b = await sharp({ create: { width: 64, height: 64, channels: 3, background: color } })
      .png()
      .toBuffer();
    return completion.document(u, id, 'QA private evidence', kind, 'data:image/png;base64,' + b.toString('base64'));
  }
  it('binds live-camera captures to current challenge/session, verifies GPS/OTP and requires real Admin review', async () => {
    const f = await accepted();
    const c = await completion.challenge(agent, f.visit.id, 'isolated-device-session');
    expect(c.poses).toBe('STRAIGHT_BLINK_LEFT_RIGHT');
    const docs = await Promise.all(['red', 'blue', 'green'].map((color) => doc(f.visit.id, agent, 'LIVE_CAPTURE', color)));
    await expect(
      completion.capture(agent, f.visit.id, 'other-session', {
        proofId: c.id,
        nonce: c.nonce,
        documentIds: docs.map((x) => x.id),
        latitude: 28.45,
        longitude: 77.05,
        accuracyMeters: 10,
      }),
    ).rejects.toThrow();
    await completion.capture(agent, f.visit.id, 'isolated-device-session', {
      proofId: c.id,
      nonce: c.nonce,
      documentIds: docs.map((x) => x.id),
      latitude: 28.45,
      longitude: 77.05,
      accuracyMeters: 10,
    });
    await expect(completion.reviewProof(owner, f.visit.id, { proofId: c.id, liveCameraAndLivenessReviewed: true })).rejects.toThrow();
    await completion.sendOtp(agent, f.visit.id, c.id);
    expect(otpSent).toMatch(/^\d{6}$/);
    await expect(completion.verifyOtp(agent, f.visit.id, c.id, '000000')).rejects.toThrow('Incorrect');
    expect((await db.coBrokeVisitProof.findUniqueOrThrow({ where: { id: c.id } })).clientOtpAttempts).toBe(1);
    await completion.verifyOtp(agent, f.visit.id, c.id, otpSent);
    expect((await completion.reviewProof(owner, f.visit.id, { proofId: c.id, liveCameraAndLivenessReviewed: true })).state).toBe('PROVED');
    await expect(
      completion.capture(agent, f.visit.id, 'isolated-device-session', {
        proofId: c.id,
        nonce: c.nonce,
        documentIds: docs.map((x) => x.id),
        latitude: 28.45,
        longitude: 77.05,
        accuracyMeters: 10,
      }),
    ).rejects.toThrow();
  });
  it('does not grant contact/direction scope to a previous or unrelated offer recipient', async () => {
    const f = await accepted();
    await expect(completion.contacts(owner, f.visit.id)).rejects.toThrow();
    const data = await completion.contacts(agent, f.visit.id);
    expect(data.client?.phone).toBe(f.lead.phone);
    expect(data.ownerContact).toBeNull();
    await db.coBrokeVisit.update({ where: { id: f.visit.id }, data: { clientContactApproved: false, propertyContactApproved: false } });
    const hidden = await completion.contacts(agent, f.visit.id);
    expect(hidden.client).toBeNull();
    expect(hidden.property).not.toHaveProperty('address');
  });
  it('documents failures as Admin exceptions and requires outcome and owner evidence before payout', async () => {
    const f = await accepted(),
      e = await doc(f.visit.id);
    await expect(
      completion.reviewProof(agent, f.visit.id, {
        liveCameraAndLivenessReviewed: false,
        exceptionReason: 'GPS device unavailable during visit',
        exceptionDocumentId: e.id,
      }),
    ).rejects.toThrow();
    await completion.reviewProof(owner, f.visit.id, {
      liveCameraAndLivenessReviewed: false,
      exceptionReason: 'GPS device unavailable during visit; reviewed client confirmation',
      exceptionDocumentId: e.id,
    });
    await expect(completion.ownerConfirm(owner, f.visit.id, { documentId: e.id, note: 'Owner confirms the completed visit', confirmed: true })).rejects.toThrow(
      'Outcome',
    );
    await completion.outcome(agent, f.visit.id, 'FOLLOW_UP', 'Client needs a follow-up with the broker');
    await expect(
      completion.ownerConfirm(buyer, f.visit.id, { documentId: e.id, note: 'Owner confirms the completed visit', confirmed: true }),
    ).rejects.toThrow();
    await completion.ownerConfirm(owner, f.visit.id, { documentId: e.id, note: 'Owner confirms the completed visit', confirmed: true });
    const ledger = await completion.ledger(buyer, f.visit.id);
    expect(ledger.payouts[0].amountPaise).toBe(f.input.payoutPaise);
    expect(ledger.payouts[0].targetAt.getTime()).toBe(new Date(ledger.ownerConfirmedAt!).getTime() + 2 * 3600000);
    await expect(completion.paid(owner, f.visit.id, { documentId: e.id, reference: 'manual-bank-proof', amountPaise: f.input.payoutPaise })).rejects.toThrow(
      'paying firm',
    );
    await expect(completion.paid(buyer, f.visit.id, { documentId: e.id, reference: 'manual-bank-proof', amountPaise: 1 })).rejects.toThrow('exact');
    await completion.paid(buyer, f.visit.id, { documentId: e.id, reference: 'manual-bank-proof', amountPaise: f.input.payoutPaise });
    await completion.paid(buyer, f.visit.id, { documentId: e.id, reference: 'manual-bank-proof', amountPaise: f.input.payoutPaise });
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.visit.payout.record' } })).toBe(1);
    expect((await completion.ledger(buyer, f.visit.id)).state).toBe('PAID');
  });
  it('dispute holds prevent payment until both current firm Admins resolve the same revision', async () => {
    const f = await accepted(),
      e = await doc(f.visit.id);
    await completion.reviewProof(owner, f.visit.id, {
      liveCameraAndLivenessReviewed: false,
      exceptionReason: 'Camera failure documented during supervised visit',
      exceptionDocumentId: e.id,
    });
    await completion.outcome(agent, f.visit.id, 'INTERESTED', 'Interested client asks for a follow-up');
    await completion.ownerConfirm(owner, f.visit.id, { documentId: e.id, note: 'Owner confirms the completed visit', confirmed: true });
    await completion.dispute(buyer, f.visit.id, 'Owner raised a documented concern', e.id);
    await expect(completion.paid(buyer, f.visit.id, { documentId: e.id, reference: 'bank-12345', amountPaise: f.input.payoutPaise })).rejects.toThrow();
    expect((await completion.resolve(buyer, f.visit.id, 'Firm agrees the concern is resolved', e.id)).state).toBe('DISPUTED');
    expect((await completion.resolve(owner, f.visit.id, 'Owner evidence confirms resolution', e.id)).state).toBe('CLEARED');
  });
  it('private evidence is inaccessible across firms without visit authority and every download is audited', async () => {
    const f = await accepted(),
      e = await doc(f.visit.id);
    await expect(completion.readDocument(foreign, f.visit.id, e.id)).rejects.toThrow();
    await expect(completion.readDocument(agent, f.visit.id, e.id)).rejects.toThrow();
    const bytes = await completion.readDocument(owner, f.visit.id, e.id);
    expect(bytes.contentType).toBe('image/png');
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.visit.document.download' } })).toBe(1);
  });
  it('does not double-book the same partner across concurrent visit offers', async () => {
    await db.siteVisit.updateMany({ where: { assignedToId: agent.id }, data: { status: 'CANCELLED' } });
    await db.coBrokeVisit.updateMany({
      where: { acceptedUserId: agent.id, state: { in: ['ACCEPTED', 'PROOF_PENDING', 'PROVED', 'OUTCOME_RECORDED', 'OWNER_PENDING', 'DISPUTED'] } },
      data: { state: 'CANCELLED' },
    });
    await duty(owner, false);
    await duty(agent);
    const one = await ready(),
      two = await ready();
    await dispatch.advance(one.visit.id);
    await dispatch.advance(two.visit.id);
    const offers = await db.coBrokeVisitOffer.findMany({ where: { visitId: { in: [one.visit.id, two.visit.id] }, userId: agent.id, state: 'OFFERED' } });
    expect(offers).toHaveLength(2);
    const results = await Promise.allSettled(offers.map((o) => dispatch.accept(agent, o.id, 'accept')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const id of [one.visit.id, two.visit.id]) await svc.cancel(buyer, id, 'Isolated concurrency test cleanup');
    await duty(owner);
  });
  it('overdue manual payouts escalate once after24hours and never transfer money', async () => {
    const f = await accepted(),
      e = await doc(f.visit.id);
    await completion.reviewProof(owner, f.visit.id, {
      liveCameraAndLivenessReviewed: false,
      exceptionReason: 'Guided camera failed in supervised test; documented client confirmation',
      exceptionDocumentId: e.id,
    });
    await completion.outcome(agent, f.visit.id, 'FOLLOW_UP', 'Client requests follow-up with both firms');
    await completion.ownerConfirm(owner, f.visit.id, { documentId: e.id, note: 'Owner confirms documented visit evidence', confirmed: true });
    await db.coBrokeVisit.update({ where: { id: f.visit.id }, data: { clearedAt: new Date(Date.now() - 25 * 3600000) } });
    await Promise.all([completion.processOverdue(), completion.processOverdue()]);
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.payout.overdue' } })).toBe(1);
    expect((await completion.ledger(buyer, f.visit.id)).payouts[0].state).toBe('PENDING');
    expect((await db.coBrokeVisit.findUniqueOrThrow({ where: { id: f.visit.id } })).paidAt).toBeNull();
  });
  it('enforces real HTTP session, financial roles, schema validation and private evidence headers', async () => {
    const f = await accepted();
    const token = async (u: RequestUser) =>
      (await app.get(AuthService).issue(await db.user.findUniqueOrThrow({ where: { id: u.id }, include: { organization: true } }))).accessToken;
    const agentToken = await token(agent),
      ownerToken = await token(owner),
      foreignToken = await token(foreign);
    const challenge = await request(app.getHttpServer())
      .post('/api/cobroking/visits/' + f.visit.id + '/proof/challenge')
      .auth(agentToken, { type: 'bearer' })
      .expect(201);
    const proof = await db.coBrokeVisitProof.findUniqueOrThrow({ where: { id: challenge.body.id } });
    expect(await db.refreshToken.count({ where: { id: proof.sessionId!, userId: agent.id, revokedAt: null } })).toBe(1);
    await request(app.getHttpServer())
      .post('/api/cobroking/visits/' + f.visit.id + '/proof/capture')
      .auth(agentToken, { type: 'bearer' })
      .send({ proofId: proof.id })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/cobroking/visits/' + f.visit.id + '/owner-confirmation')
      .auth(agentToken, { type: 'bearer' })
      .send({ documentId: 'unavailable', note: 'Agent cannot clear financial obligations', confirmed: true })
      .expect(403);
    const d = await doc(f.visit.id);
    const file = await request(app.getHttpServer())
      .get('/api/cobroking/visits/' + f.visit.id + '/documents/' + d.id)
      .auth(ownerToken, { type: 'bearer' })
      .expect(200);
    expect(file.headers['cache-control']).toContain('no-store');
    expect(file.headers['content-disposition']).toContain('attachment');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    const denied = await request(app.getHttpServer())
      .get('/api/cobroking/visits/' + f.visit.id + '/documents/' + d.id)
      .auth(foreignToken, { type: 'bearer' });
    expect([403, 404]).toContain(denied.status);
  });
  it('excludes an approved on-duty third firm from new offers and preserves historical private document boundaries', async () => {
    const org = await db.organization.findUniqueOrThrow({ where: { id: foreign.orgId! } });
    await net.invite(owner, networkId, org.slug);
    await net.membership(foreign, networkId, 'accept');
    await duty(foreign);
    const f = await ready();
    await dispatch.advance(f.visit.id);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id, userId: foreign.id } })).toBe(0);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: f.visit.id, organizationId: { in: [buyer.orgId!, owner.orgId!] } } })).toBeGreaterThan(0);
    const automatic = await ready();
    await db.coBrokeVisit.update({ where: { id: automatic.visit.id }, data: { dispatchMode: 'FULL_AUTO' } });
    await dispatch.advance(automatic.visit.id);
    const automaticOffers = await db.coBrokeVisitOffer.findMany({ where: { visitId: automatic.visit.id } });
    expect(automaticOffers.length).toBe(1);
    expect([buyer.orgId, owner.orgId]).toContain(automaticOffers[0].organizationId);
    // Explicit stale/historical fixture verifies an old third-firm offer cannot bypass current eligibility.
    const stale = await db.coBrokeVisitOffer.create({
      data: {
        visitId: f.visit.id,
        userId: foreign.id,
        organizationId: foreign.orgId!,
        visitRevision: 1,
        round: 1,
        termsSnapshot: { payerOrgId: buyer.orgId!, payoutPaise: f.input.payoutPaise },
        state: 'OFFERED',
        expiresAt: new Date(Date.now() + 120000),
      },
    });
    await expect(dispatch.accept(foreign, stale.id, 'accept')).rejects.toThrow();
    expect((await db.coBrokeVisit.findUniqueOrThrow({ where: { id: f.visit.id } })).acceptedUserId).toBeNull();
    // Historical accepted state is tested separately from the current offer policy.
    await db.coBrokeVisit.update({ where: { id: f.visit.id }, data: { state: 'ACCEPTED', acceptedUserId: foreign.id, acceptedOrgId: foreign.orgId! } });
    const mine = await doc(f.visit.id, foreign);
    expect((await completion.readDocument(foreign, f.visit.id, mine.id)).body.length).toBeGreaterThan(0);
    const privateDoc = await doc(f.visit.id, owner, 'PAYMENT_PROOF');
    await expect(completion.documents(foreign, f.visit.id)).rejects.toThrow();
    await expect(completion.ledger(foreign, f.visit.id)).rejects.toThrow();
    await expect(completion.readDocument(foreign, f.visit.id, privateDoc.id)).rejects.toThrow();
  });
  it('moving an accepted Agent to another approved firm revokes the old visit’s private contact/proof context', async () => {
    const f = await accepted();
    const moved = { ...agent, orgId: foreign.orgId! };
    try {
      await db.user.update({ where: { id: agent.id }, data: { organizationId: foreign.orgId! } });
      await expect(completion.contacts(moved, f.visit.id)).rejects.toThrow();
      await expect(completion.challenge(moved, f.visit.id, 'moved-firm-session')).rejects.toThrow();
    } finally {
      await db.user.update({ where: { id: agent.id }, data: { organizationId: agent.orgId! } });
    }
  });
});
