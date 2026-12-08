import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { summarizeCrmSamples, writeCrmLoadCheckpoint } from './crm-load-metrics';

const loadEnabled = process.env.RUN_CRM_LOAD === 'true';
const requestedSessions = process.env.CRM_LOAD_SESSIONS ?? '20';
if (loadEnabled && (!/^[1-9]\d*$/.test(requestedSessions) || Number(requestedSessions) > 100))
  throw new Error('CRM_LOAD_SESSIONS must be a whole number from 1 to 100');
const sessionCount = loadEnabled ? Number(requestedSessions) : 20;

// Deliberately opt-in. env-setup rejects non-test databases before fixtures are written.
(loadEnabled ? describe : describe.skip)(`${sessionCount} authenticated CRM sessions, real PostgreSQL`, () => {
  let app: INestApplication, db: PrismaService, org: string;
  const actors: {
    id: string;
    token: string;
    refreshToken: string;
    leadId: string;
    inventoryId: string;
    inventoryIds: Set<string>;
    houseNo: string;
    ownerPhone: string;
    clientIp: string;
    override: 'NONE' | 'EXPIRE' | 'REVOKE';
    delegationId?: string;
  }[] = [];
  const stamp = randomUUID().slice(0, 8);
  const runId = randomUUID();
  const metricsPath = process.env.CRM_LOAD_METRICS_PATH || join(tmpdir(), `brokeriq-crm-metrics-${runId}.json`);
  const samples = { list: [] as number[], detail: [] as number[], mutation: [] as number[], refresh: [] as number[] };
  const failures = { list: 0, detail: 0, mutation: 0, refresh: 0 };
  let rounds = 0;
  let sectorFallback = false;
  const http = () => request(app.getHttpServer());
  const headers = (actor: (typeof actors)[number]) => ({
    Authorization: 'Bearer ' + actor.token,
    // configureApp already trusts one reverse proxy. Larger runs represent distinct
    // clients through that boundary; production per-IP throttles remain unchanged.
    ...(sessionCount > 20 ? { 'X-Forwarded-For': actor.clientIp } : {}),
  });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Isolated CRM load fixture', slug: 'crm-load-' + stamp } })).id;
    for (let index = 0; index < sessionCount; index++) {
      const user = await db.user.create({
        data: {
          name: 'Load session ' + index,
          email: `${index}.${stamp}@load.e2e.test`,
          role: index === 0 ? 'BROKER_ADMIN' : 'BROKER_AGENT',
          organizationId: org,
        },
        include: { organization: true },
      });
      const auth = await app.get(AuthService).issue(user);
      const leads = await db.lead.createManyAndReturn({
        data: Array.from({ length: 20 }, (_, n) => ({
          organizationId: org,
          assignedToId: user.id,
          name: `Session ${index} lead ${n}`,
          phone: `+9198${String(index).padStart(2, '0')}${String(n).padStart(6, '0')}`,
        })),
      });
      const createdAt = Date.now();
      const ownerPhone = `+9197${String(index).padStart(8, '0')}`;
      const properties = await db.inventoryItem.createManyAndReturn({
        data: Array.from({ length: 50 }, (_, n) => ({
          organizationId: org,
          assignedToId: user.id,
          createdById: user.id,
          sector: 'Sector 45',
          houseNo: `${index}-${n}`,
          unitLabel: `Private unit ${index}-${n}`,
          ownerPhone,
          ownerName: `Private load owner ${index}`,
          address: `Private house ${index}-${n}, Sector 45`,
          notes: `Private owner ${ownerPhone} at ${index}-${n}`,
          purpose: 'RENT',
          bhk: 2,
          monthlyRent: 25000,
          availability: 'UNKNOWN',
          // Keep the specially restricted first row visible in the normal first page.
          createdAt: new Date(createdAt - n),
        })),
      });
      const actor: (typeof actors)[number] = {
        id: user.id,
        token: auth.accessToken,
        refreshToken: auth.refreshToken,
        leadId: leads[0].id,
        inventoryId: properties[0].id,
        inventoryIds: new Set(properties.map((row) => row.id)),
        houseNo: properties[0].houseNo!,
        ownerPhone,
        clientIp: `192.0.2.${index + 1}`,
        override: index === 0 || index % 3 === 0 ? 'NONE' : index % 3 === 1 ? 'EXPIRE' : 'REVOKE',
      };
      actors.push(actor);
      if (index !== 0) {
        await db.inventoryDetailAccess.create({
          data: {
            inventoryId: actor.inventoryId,
            agentId: user.id,
            status: 'APPROVED',
            accessMode: 'HALF',
            editAllowed: true,
            reviewedById: actors[0].id,
            expiresAt: new Date(Date.now() + 12 * 3600_000),
          },
        });
        if (actor.override !== 'NONE') {
          const grant = await db.inventorySectorDelegation.create({
            data: {
              batchId: `load-${stamp}-${index}`,
              organizationId: org,
              agentId: user.id,
              sector: 'Sector 45',
              selectionVersion: `load-fixture-${stamp}-${index}`,
              reviewedById: actors[0].id,
              expiresAt: new Date(Date.now() + 12 * 3600_000),
              items: { create: { inventoryId: actor.inventoryId, inventoryRevision: properties[0].revision } },
            },
          });
          actor.delegationId = grant.id;
        }
      }
    }
  }, 120_000);
  afterAll(async () => {
    await app?.close();
  });

  async function measured<T>(kind: keyof typeof samples, run: () => Promise<T>) {
    const started = performance.now();
    try {
      return await run();
    } catch (error) {
      failures[kind]++;
      throw error;
    } finally {
      samples[kind].push(performance.now() - started);
    }
  }
  function assertPropertyProjection(row: Record<string, unknown>, actor: (typeof actors)[number], admin: boolean) {
    expect(row.id).toBe(actor.inventoryId);
    expect(row.organizationId).toBe(org);
    expect(row.monthlyRent).toBe(25000);
    expect(row.bhk).toBe(2);
    const full = admin || (!sectorFallback && actor.override !== 'NONE');
    if (full) {
      expect(row).toMatchObject({ detailAccessMode: 'FULL', assignedToId: actor.id, houseNo: actor.houseNo, ownerPhone: actor.ownerPhone });
      expect(row.detailAccessOrigin).toBe(admin ? 'OWN' : 'SECTOR');
    } else {
      expect(row).toMatchObject({
        detailAccessMode: 'HALF',
        detailAccessOrigin: 'PROPERTY',
        assignedToId: null,
        createdById: null,
        houseNo: null,
        unitLabel: null,
        ownerPhone: null,
        ownerName: null,
        address: null,
        notes: null,
        contacts: [],
        photoUrls: [],
        videoUrls: [],
        canEdit: true,
      });
      expect(JSON.stringify(row)).not.toContain(actor.ownerPhone);
      expect(JSON.stringify(row)).not.toContain(`Private house ${actor.houseNo}`);
    }
  }
  async function endSectorOverrides() {
    const expireIds = actors.filter((actor) => actor.override === 'EXPIRE').map((actor) => actor.delegationId!);
    const revokeIds = actors.filter((actor) => actor.override === 'REVOKE').map((actor) => actor.delegationId!);
    // Move only the isolated grants across their real server-time boundary. No fake
    // timers or workers: every following HTTP read must recompute effective access.
    const expired = await db.inventorySectorDelegation.updateMany({ where: { id: { in: expireIds } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const revoked = await db.inventorySectorDelegation.updateMany({ where: { id: { in: revokeIds } }, data: { revokedAt: new Date() } });
    expect(expired.count).toBe(expireIds.length);
    expect(revoked.count).toBe(revokeIds.length);
    sectorFallback = true;
  }
  async function round(write: boolean, refresh: boolean) {
    await Promise.all(
      actors.map(async (actor, index) => {
        if (refresh) {
          const result = await measured('refresh', () =>
            http().post('/api/auth/refresh').set(headers(actor)).send({ refreshToken: actor.refreshToken }).expect(200),
          );
          actor.token = result.body.accessToken;
          actor.refreshToken = result.body.refreshToken;
        }
        const leads = await measured('list', () => http().get('/api/leads?pageSize=30').set(headers(actor)).expect(200));
        const inventory = await measured('list', () => http().get('/api/inventory?pageSize=30').set(headers(actor)).expect(200));
        if (index !== 0) {
          expect(leads.body.items.every((row: { assignedToId: string }) => row.assignedToId === actor.id)).toBe(true);
          expect(inventory.body.total).toBe(50);
          expect(inventory.body.items).toHaveLength(30);
          for (const row of inventory.body.items) {
            // Privacy deliberately masks assignment on this one known Half record.
            // Every row must still belong to this Agent's exact fixture IDs.
            expect(actor.inventoryIds.has(row.id)).toBe(true);
            if (row.id === actor.inventoryId) assertPropertyProjection(row, actor, false);
            else expect(row.assignedToId).toBe(actor.id);
          }
          expect(inventory.body.items.some((row: { id: string }) => row.id === actor.inventoryId)).toBe(true);
        }
        const property = await measured('detail', () =>
          http()
            .get('/api/inventory/' + actor.inventoryId)
            .set(headers(actor))
            .expect(200),
        );
        assertPropertyProjection(property.body, actor, index === 0);
        const detail = await measured('detail', () =>
          http()
            .get('/api/leads/' + actor.leadId)
            .set(headers(actor))
            .expect(200),
        );
        expect(detail.body.id).toBe(actor.leadId);
        if (write)
          await measured('mutation', () =>
            http()
              .post('/api/follow-ups')
              .set(headers(actor))
              .send({
                leadId: actor.leadId,
                type: 'CALL',
                dueAt: new Date(Date.now() + 86400_000).toISOString(),
                clientMutationId: randomUUID(),
                note: 'Isolated load acceptance',
              })
              .expect(201),
          );
      }),
    );
    rounds++;
  }
  function metrics(kind: string, elapsedSeconds: number, cadence?: { maxGapSeconds: number }) {
    const summary = Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, summarizeCrmSamples(values)]));
    return {
      runId,
      kind,
      environment: 'ISOLATED_LOCAL_NEST_POSTGRESQL',
      concurrentSessions: actors.length,
      rounds,
      elapsedSeconds,
      summary,
      cadence,
      failures,
      sharing: {
        halfGrants: actors.length - 1,
        sectorExpiryCases: actors.filter((actor) => actor.override === 'EXPIRE').length,
        sectorRevokeCases: actors.filter((actor) => actor.override === 'REVOKE').length,
        fallbackApplied: sectorFallback,
      },
      clientAddressModel: sessionCount > 20 ? 'DISTINCT_TEST_NET_CLIENTS_BEHIND_CONFIGURED_PROXY' : 'SHARED_LOOPBACK',
      stagingAcceptance: false,
      providerOrDeviceAcceptance: false,
    };
  }
  async function checkpoint(
    kind: string,
    state: 'RUNNING' | 'REPORTING' | 'COMPLETED' | 'FAILED',
    elapsedSeconds: number,
    cadence?: { maxGapSeconds: number },
  ) {
    const payload = metrics(kind, elapsedSeconds, cadence);
    const path = kind === 'CRM_LOAD' ? `${metricsPath}.load.json` : metricsPath;
    await writeCrmLoadCheckpoint(path, { ...payload, state, capturedAt: new Date().toISOString(), rawSamples: samples });
    return payload;
  }
  async function report(kind: string, elapsedSeconds: number, cadence?: { maxGapSeconds: number }) {
    // Persist raw measurements before console formatting or final acceptance assertions.
    const payload = await checkpoint(kind, 'REPORTING', elapsedSeconds, cadence);
    console.log(JSON.stringify(payload));
    expect(payload.summary.list.p95Ms).toBeLessThanOrEqual(1000);
    expect(payload.summary.detail.p95Ms).toBeLessThanOrEqual(2000);
    expect(payload.summary.mutation.p95Ms).toBeLessThanOrEqual(2000);
  }
  it('measures populated list/detail/save requests and checks current Agent ownership under concurrency', async () => {
    const started = performance.now();
    let workloadPassed = false;
    try {
      for (let n = 0; n < 5; n++) {
        if (n === 2) await endSectorOverrides();
        await round(true, n === 0);
      }
      expect(await db.followUp.count({ where: { organizationId: org } })).toBe(actors.length * 5);
      expect(
        await db.inventoryDetailAccess.count({
          where: { inventory: { organizationId: org }, accessMode: 'HALF', status: 'APPROVED', expiresAt: { gt: new Date() } },
        }),
      ).toBe(actors.length - 1);
      const stored = await db.inventoryItem.findMany({
        where: { id: { in: actors.map((actor) => actor.inventoryId) } },
        select: { id: true, houseNo: true, ownerPhone: true, assignedToId: true },
      });
      for (const actor of actors)
        expect(stored.find((row) => row.id === actor.inventoryId)).toEqual({
          id: actor.inventoryId,
          houseNo: actor.houseNo,
          ownerPhone: actor.ownerPhone,
          assignedToId: actor.id,
        });
      expect(Object.values(failures).every((count) => count === 0)).toBe(true);
      workloadPassed = true;
    } finally {
      let reportPassed = false;
      try {
        await report('CRM_LOAD', (performance.now() - started) / 1000);
        reportPassed = true;
      } finally {
        await checkpoint('CRM_LOAD', workloadPassed && reportPassed ? 'COMPLETED' : 'FAILED', (performance.now() - started) / 1000);
      }
    }
  }, 120_000);

  (process.env.RUN_CRM_SOAK === 'true' ? it : it.skip)(
    'runs the representative two-hour read/write/refresh soak without starting providers',
    async () => {
      for (const values of Object.values(samples)) values.length = 0;
      for (const key of Object.keys(failures) as (keyof typeof failures)[]) failures[key] = 0;
      rounds = 0;
      const started = performance.now();
      let previousWallTime = Date.now();
      let maxGapMs = 0;
      let nextWrite = 0,
        nextRefresh = 0;
      let nextCheckpoint = 0;
      let completed = false;
      try {
        await checkpoint('CRM_TWO_HOUR_SOAK', 'RUNNING', 0, { maxGapSeconds: 0 });
        do {
          const elapsed = performance.now() - started;
          await round(elapsed >= nextWrite, elapsed >= nextRefresh);
          if (elapsed >= nextWrite) nextWrite = elapsed + 60_000;
          if (elapsed >= nextRefresh) nextRefresh = elapsed + 600_000;
          // Preserve production per-IP throttles and a measured ten-second cadence.
          await new Promise((resolve) => setTimeout(resolve, 10_000));
          const wallTime = Date.now();
          maxGapMs = Math.max(maxGapMs, wallTime - previousWallTime);
          previousWallTime = wallTime;
          if (performance.now() - started >= nextCheckpoint) {
            await checkpoint('CRM_TWO_HOUR_SOAK', 'RUNNING', (performance.now() - started) / 1000, { maxGapSeconds: maxGapMs / 1000 });
            nextCheckpoint = performance.now() - started + 60_000;
          }
        } while (performance.now() - started < 7200_000);
        await report('CRM_TWO_HOUR_SOAK', (performance.now() - started) / 1000, { maxGapSeconds: maxGapMs / 1000 });
        expect(rounds).toBeGreaterThanOrEqual(600);
        expect(maxGapMs).toBeLessThanOrEqual(30_000);
        completed = true;
      } finally {
        await checkpoint('CRM_TWO_HOUR_SOAK', completed ? 'COMPLETED' : 'FAILED', (performance.now() - started) / 1000, { maxGapSeconds: maxGapMs / 1000 });
      }
    },
    7320_000,
  );
});
