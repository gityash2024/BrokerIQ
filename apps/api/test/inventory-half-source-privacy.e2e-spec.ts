import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { defaultRoleModuleGrants, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';

const root = mkdtempSync(join(tmpdir(), 'brokeriq-half-sources-'));
process.env.MEDIA_ROOT = root;
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { LocalStorageService } from '../src/core/media/local-storage.service';
import { CryptoService } from '../src/core/settings/crypto.service';
import { ConnectService } from '../src/modules/connect/connect.service';

describe('Half access import evidence and Connect survey privacy', () => {
  let app: INestApplication;
  let db: PrismaService;
  let storage: LocalStorageService;
  let crypto: CryptoService;
  let connect: ConnectService;
  let orgId: string;
  let foreignOrgId: string;
  let propertyId: string;
  let leadId: string;
  let batchId: string;
  let entryId: string;
  let previewId: string;
  let metadataPreviewId: string;
  let unrelatedId: string;
  let eventId: string;
  let deviceId: string;
  let sectorId: string | undefined;
  const marker = 'PRIVATE-HOUSE-845-OWNER-9812340987';
  const actors: Record<string, { id: string; token: string }> = {};
  const api = () => request(app.getHttpServer());
  const h = (who = 'agent') => ({ Authorization: 'Bearer ' + actors[who].token });
  const agent = () => ({ id: actors.agent.id, role: 'BROKER_AGENT' as const, orgId, email: 'agent@e2e.test' });
  const sourcePaths = () => [`/api/imports/${batchId}`, `/api/imports/${batchId}/source`, `/api/imports/${batchId}/entries/${entryId}/attachments/0`];
  const setMode = (accessMode: 'HALF' | 'FULL') =>
    db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } }, data: { accessMode } });
  const sectorFull = async () => {
    const delegation = await db.inventorySectorDelegation.create({
      data: {
        organizationId: orgId,
        agentId: actors.agent.id,
        sector: 'Sector 46',
        selectionVersion: randomUUID(),
        batchId: randomUUID(),
        reviewedById: actors.admin.id,
        expiresAt: new Date(Date.now() + 3600000),
        items: { create: { inventoryId: propertyId, inventoryRevision: 1 } },
      },
    });
    sectorId = delegation.id;
  };
  const storedSurvey = () => [{ inventoryId: propertyId, field: 'floor', previous: marker, proposed: '2', evidence: marker, applied: false }];
  const evidence = marker + ' is a 3 BHK for rent on the 2nd floor.';
  const proposal = () => ({
    intent: 'OFFER' as const,
    address: marker,
    summary: evidence,
    evidence,
    bedrooms: 3,
    purpose: 'RENT' as const,
    floor: '2',
    confidence: 97,
    objections: [],
    commitments: [],
    preferences: [],
    nextSteps: [],
  });
  const suggestions = (apply: boolean) =>
    db.$transaction((tx) =>
      connect['surveySuggestions'](tx, { id: eventId, organizationId: orgId, userId: actors.agent.id, leadId }, proposal(), evidence, apply),
    );
  beforeAll(async () => {
    if (!/^brokeriq_(?:release_test|test)/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) throw new Error('Isolated test database required');
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    storage = app.get(LocalStorageService);
    crypto = app.get(CryptoService);
    connect = app.get(ConnectService);
    const stamp = randomUUID();
    orgId = (await db.organization.create({ data: { name: 'Half source isolated regression', slug: 'half-source-' + stamp, onboarded: true } })).id;
    foreignOrgId = (await db.organization.create({ data: { name: 'Half source foreign regression', slug: 'half-source-foreign-' + stamp } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
      ['other', 'BROKER_AGENT'],
      ['foreign', 'BROKER_ADMIN'],
    ] as const) {
      const user = await db.user.create({
        data: {
          name,
          role,
          email: `${name}.half-source.${stamp}@e2e.test`,
          organizationId: name === 'foreign' ? foreignOrgId : orgId,
          ...(role === 'BROKER_AGENT' ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role)] } : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    const archive = Buffer.from(zipSync({ '_chat.txt': Buffer.from(marker) }));
    const mediaRef = await storage.putSource(archive, 'application/zip', orgId);
    batchId = (
      await db.importBatch.create({
        data: {
          organizationId: orgId,
          createdById: actors.agent.id,
          sourceType: 'CHAT_EXPORT',
          sourceHash: randomUUID(),
          fileName: 'private-source.zip',
          mediaRef,
          rawText: marker,
          metadata: { contentType: 'application/zip' },
          status: 'COMPLETE',
        },
      })
    ).id;
    const attachment = Buffer.from(marker);
    const attachmentRef = await storage.putImportAttachment(attachment, 'text/plain', batchId, new Date());
    entryId = (
      await db.sourceEntry.create({
        data: {
          batchId,
          organizationId: orgId,
          entryKey: 'private-row',
          rawText: marker,
          extracted: [],
          ocr: { attachments: [{ index: 0, mediaRef: attachmentRef, sha256: createHash('sha256').update(attachment).digest('hex') }] },
        },
      })
    ).id;
    propertyId = (
      await db.inventoryItem.create({
        data: {
          organizationId: orgId,
          createdById: actors.agent.id,
          assignedToId: actors.agent.id,
          sourceEntryId: entryId,
          sourceUnitKey: 'unit-0',
          sourceType: 'SURVEY',
          address: marker,
          houseNo: marker,
          notes: marker,
          sector: 'Sector 46',
          status: 'DRAFT',
          verificationStatus: 'NEEDS_REVIEW',
        },
      })
    ).id;
    await db.inventoryDetailAccess.create({
      data: { inventoryId: propertyId, agentId: actors.agent.id, accessMode: 'HALF', status: 'APPROVED', expiresAt: new Date(Date.now() + 3600000) },
    });
    previewId = (
      await db.importBatch.create({
        data: {
          organizationId: orgId,
          createdById: actors.agent.id,
          sourceType: 'CHAT_EXPORT',
          sourceHash: randomUUID(),
          mediaRef,
          rawText: marker,
          metadata: { contentType: 'application/zip', previewOfImportId: batchId },
          status: 'NEEDS_REVIEW',
        },
      })
    ).id;
    metadataPreviewId = (
      await db.importBatch.create({
        data: {
          organizationId: orgId,
          createdById: actors.agent.id,
          sourceType: 'CHAT_EXPORT',
          sourceHash: randomUUID(),
          rawText: marker,
          metadata: { previewOfImportId: batchId },
          status: 'NEEDS_REVIEW',
        },
      })
    ).id;
    unrelatedId = (
      await db.importBatch.create({
        data: {
          organizationId: orgId,
          createdById: actors.agent.id,
          sourceType: 'TEXT',
          sourceHash: randomUUID(),
          rawText: 'Unrelated retained import',
          status: 'COMPLETE',
        },
      })
    ).id;
    leadId = (await db.lead.create({ data: { organizationId: orgId, assignedToId: actors.agent.id, name: 'Scoped source lead', phone: '+919811112233' } })).id;
    await db.siteVisit.create({ data: { organizationId: orgId, leadId, inventoryId: propertyId, scheduledAt: new Date() } });
    deviceId = (
      await db.connectDevice.create({
        data: {
          organizationId: orgId,
          userId: actors.agent.id,
          sessionId: randomUUID(),
          installId: randomUUID(),
          label: 'Source privacy test device',
          version: 1,
        },
      })
    ).id;
    eventId = (
      await db.connectEvent.create({
        data: {
          organizationId: orgId,
          userId: actors.agent.id,
          deviceId,
          leadId,
          kind: 'CALL',
          status: 'REVIEW',
          capturedAt: new Date(),
          fingerprint: randomUUID(),
          encryptedInput: crypto.encrypt(JSON.stringify({ text: 'Caller mentioned a property.' })),
          encryptedResult: crypto.encrypt(JSON.stringify({ survey: storedSurvey(), destinations: [] })),
        },
      })
    ).id;
  });
  beforeEach(async () => {
    await db.inventorySectorDelegation.deleteMany({ where: { organizationId: orgId } });
    sectorId = undefined;
    await setMode('HALF');
    await db.inventoryItem.update({
      where: { id: propertyId },
      data: { deletedAt: null, assignedToId: actors.agent.id, createdById: actors.agent.id, floor: marker, bhk: null, purpose: null },
    });
    await db.lead.update({ where: { id: leadId }, data: { assignedToId: actors.agent.id } });
    await db.connectEvent.update({
      where: { id: eventId },
      data: { encryptedResult: crypto.encrypt(JSON.stringify({ survey: storedSurvey(), destinations: [] })) },
    });
  });
  afterAll(async () => {
    if (db) {
      await db.connectEvent.deleteMany({ where: { organizationId: orgId } });
      await db.connectDevice.deleteMany({ where: { organizationId: orgId } });
      await db.brokerRequirement.deleteMany({ where: { organizationId: orgId } });
      await db.inventoryItem.deleteMany({ where: { organizationId: orgId } });
      await db.sourceEntry.deleteMany({ where: { batchId: { in: [batchId].filter(Boolean) } } });
      await db.importBatch.deleteMany({ where: { organizationId: orgId } });
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map(({ id }) => id) } } });
      await db.organization.deleteMany({ where: { id: { in: [orgId, foreignOrgId].filter(Boolean) } } });
    }
    await app?.close();
    await rm(root, { recursive: true, force: true });
  });
  it('blocks linked raw import details, source bytes, attachments and review for Half, even for the source creator', async () => {
    for (const path of sourcePaths()) await api().get(path).set(h()).expect(404);
    await api().post(`/api/imports/${batchId}/preview`).set(h()).expect(404);
    await api().post(`/api/imports/${batchId}/retry`).set(h()).expect(404);
    await api().patch(`/api/imports/entries/${entryId}`).set(h()).send({ entities: [] }).expect(404);
    const rows = (await api().get('/api/imports').set(h()).expect(200)).body;
    expect(rows.items.some((row: any) => row.id === batchId)).toBe(false);
    expect(rows.items.some((row: any) => row.id === unrelatedId)).toBe(true);
    for (const path of sourcePaths()) await api().get(path).set(h('admin')).expect(200);
    await api().get(`/api/imports/${batchId}`).set(h('foreign')).expect(404);
  });
  it('blocks historical raw-file aliases and metadata-only previews without hiding unrelated retained imports', async () => {
    for (const id of [previewId, metadataPreviewId]) await api().get(`/api/imports/${id}`).set(h()).expect(404);
    await api().get(`/api/imports/${previewId}/source`).set(h()).expect(404);
    const rows = (await api().get('/api/imports').set(h()).expect(200)).body.items;
    expect(rows.map((row: any) => row.id)).toEqual([unrelatedId]);
    await api().get(`/api/imports/${unrelatedId}`).set(h()).expect(200);
    await api().get(`/api/imports/${previewId}`).set(h('admin')).expect(200);
  });
  it('preserves direct source, attachments and historical preview access with Full or active Sector Full', async () => {
    for (const mode of ['FULL', 'SECTOR'] as const) {
      if (mode === 'FULL') await setMode('FULL');
      else {
        await setMode('HALF');
        await sectorFull();
      }
      for (const path of [...sourcePaths(), `/api/imports/${previewId}`, `/api/imports/${previewId}/source`, `/api/imports/${metadataPreviewId}`])
        await api().get(path).set(h()).expect(200);
      const rows = (await api().get('/api/imports').set(h()).expect(200)).body.items;
      expect(rows.some((row: any) => row.id === batchId)).toBe(true);
    }
    await db.inventorySectorDelegation.update({ where: { id: sectorId! }, data: { revokedAt: new Date() } });
    await api().get(`/api/imports/${batchId}/source`).set(h()).expect(404);
    await api().get(`/api/imports/${previewId}/source`).set(h()).expect(404);
  });
  it('hides persisted Connect private survey snapshots for Half while keeping the original encrypted result intact', async () => {
    const result = (await api().get(`/api/connect/events/${eventId}`).set(h()).expect(200)).body;
    expect(result.details.survey).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(marker);
    const stored = await db.connectEvent.findUniqueOrThrow({ where: { id: eventId } });
    expect(JSON.parse(crypto.decrypt(stored.encryptedResult!)).survey).toEqual(storedSurvey());
    expect((await api().get(`/api/connect/events/${eventId}`).set(h('admin')).expect(200)).body.details.survey).toEqual(storedSurvey());
    await api().get(`/api/connect/events/${eventId}`).set(h('other')).expect(404);
    await api().get(`/api/connect/events/${eventId}`).set(h('foreign')).expect(404);
  });
  it('restores Connect survey snapshots under Full and Sector Full and masks again after sector expiry', async () => {
    await setMode('FULL');
    expect((await api().get(`/api/connect/events/${eventId}`).set(h()).expect(200)).body.details.survey).toEqual(storedSurvey());
    await setMode('HALF');
    await sectorFull();
    expect((await api().get(`/api/connect/events/${eventId}`).set(h()).expect(200)).body.details.survey).toEqual(storedSurvey());
    await db.inventorySectorDelegation.update({ where: { id: sectorId! }, data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await api().get(`/api/connect/events/${eventId}`).set(h()).expect(200)).body.details.survey).toEqual([]);
  });
  it('does not generate or apply Connect survey suggestions through Half creator/assignment access', async () => {
    expect(await suggestions(true)).toEqual([]);
    expect(await suggestions(false)).toEqual([]);
    expect(await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId }, select: { bhk: true, floor: true } })).toEqual({ bhk: null, floor: marker });
    expect(await db.auditLog.count({ where: { entityId: propertyId, action: 'connect.survey.fill' } })).toBe(0);
  });
  it('preserves verified survey suggestions and safe filling for Full and active Sector Full', async () => {
    await setMode('FULL');
    const full = await suggestions(false);
    expect(full).toEqual(expect.arrayContaining([expect.objectContaining({ inventoryId: propertyId, field: 'floor', previous: marker, applied: false })]));
    await setMode('HALF');
    await sectorFull();
    const sector = await suggestions(true);
    expect(sector).toEqual(expect.arrayContaining([expect.objectContaining({ inventoryId: propertyId, field: 'bhk', proposed: 3, applied: true })]));
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } })).bhk).toBe(3);
    await db.inventorySectorDelegation.update({ where: { id: sectorId! }, data: { revokedAt: new Date() } });
    expect(await suggestions(true)).toEqual([]);
  });
  it('closes the converted requirement source and replay paths for Half and restores still-valid Full access', async () => {
    const mutation = 'half-requirement-' + randomUUID();
    const row = await db.brokerRequirement.create({
      data: {
        organizationId: orgId,
        createdById: actors.agent.id,
        assignedToId: actors.agent.id,
        convertedInventoryId: propertyId,
        convertedAt: new Date(),
        clientMutationId: mutation,
        intent: 'OFFER',
        title: marker,
        notes: marker,
        contactPhone: '+919812340987',
        offerDetails: { houseNo: marker, ownerPhone: '+919812340987' },
        provenance: { original: marker },
        propertyTypes: ['APARTMENT'],
        localityNames: ['Sector 46'],
        bedrooms: [2],
      },
    });
    const unrelated = await db.brokerRequirement.create({
      data: {
        organizationId: orgId,
        createdById: actors.agent.id,
        intent: 'UNKNOWN',
        title: 'Unlinked retained requirement',
        propertyTypes: [],
        localityNames: [],
        bedrooms: [],
      },
    });
    const path = '/api/broker-requirements/' + row.id;
    await api().get(path).set(h()).expect(404);
    const list = (await api().get('/api/broker-requirements').set(h()).expect(200)).body;
    expect(list.items.some((item: any) => item.id === row.id)).toBe(false);
    expect(list.items.some((item: any) => item.id === unrelated.id)).toBe(true);
    expect(JSON.stringify(list)).not.toContain(marker);
    expect((await api().get('/api/broker-requirements').query({ search: marker }).set(h()).expect(200)).body.total).toBe(0);
    await api().post('/api/broker-requirements').set(h()).send({ intent: 'UNKNOWN', title: 'Replay', clientMutationId: mutation }).expect(403);
    await api().patch(path).set(h()).send({ intent: 'UNKNOWN', title: 'Overwrite', expectedRevision: row.revision }).expect(404);
    expect((await api().get(path).set(h('admin')).expect(200)).body.contactPhone).toBe('+919812340987');
    await setMode('FULL');
    expect((await api().get(path).set(h()).expect(200)).body.notes).toBe(marker);
    await setMode('HALF');
    await sectorFull();
    expect((await api().get(path).set(h()).expect(200)).body.notes).toBe(marker);
    await db.inventorySectorDelegation.update({ where: { id: sectorId! }, data: { revokedAt: new Date() } });
    await api().get(path).set(h()).expect(404);
    expect((await db.brokerRequirement.findUniqueOrThrow({ where: { id: row.id } })).offerDetails).toEqual({ houseNo: marker, ownerPhone: '+919812340987' });
  });
});
