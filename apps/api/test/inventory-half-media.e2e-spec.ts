import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultRoleModuleGrants, inventoryMonth, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';

// Core providers read env() while AppModule is imported: select isolated storage first.
const root = mkdtempSync(join(tmpdir(), 'brokeriq-half-media-e2e-'));
process.env.MEDIA_ROOT = root;
process.env.PUBLIC_API_URL = 'http://localhost:3000';
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { LocalStorageService } from '../src/core/media/local-storage.service';
import { InventoryHalfMediaService } from '../src/modules/inventory/inventory-half-media.service';
import { env } from '../src/config/env';

describe('Admin approved Half media with real encrypted storage', () => {
  let app: INestApplication;
  let db: PrismaService;
  let storage: LocalStorageService;
  let service: InventoryHalfMediaService;
  let orgId: string;
  let foreignOrgId: string;
  let propertyId: string;
  let photo: Buffer;
  let video: Buffer;
  let photoKey: string;
  let videoKey: string;
  let photoUrl: string;
  let videoUrl: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const stamp = Date.now().toString(36);
  const marker = 'PRIVATE-CAMERA-OWNER-9812340987';
  const api = () => request(app.getHttpServer());
  const h = (actor = 'admin') => ({ Authorization: 'Bearer ' + actors[actor].token });
  const path = (url: string) => new URL(url).pathname;
  const detail = async () => (await api().get(`/api/inventory/${propertyId}`).set(h('agent')).expect(200)).body;
  const options = async () => (await api().get(`/api/inventory/${propertyId}/half-media`).set(h()).expect(200)).body;
  const review = async (media?: { kind: string; url: string; reviewToken?: string }[]) => {
    const current = await options();
    const selected = media ?? [current.media.find((row: any) => row.kind === 'PHOTO')];
    return api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(h())
      .send({
        expectedRevision: current.revision,
        privacyReviewed: true,
        media: selected.map((row) => ({
          kind: row.kind,
          url: row.url,
          reviewToken: row.reviewToken ?? current.media.find((item: any) => item.kind === row.kind && item.url === row.url)?.reviewToken,
        })),
      })
      .expect(201);
  };
  const approvePhoto = async () => {
    await review();
    return (await detail()).photoUrls[0] as string;
  };
  const signed = (claims: unknown) => {
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return (
      body +
      '.' +
      createHmac('sha256', env().JWT_ACCESS_SECRET)
        .update('inventory-half-media/v1.' + body)
        .digest('base64url') +
      '.webp'
    );
  };
  beforeAll(async () => {
    if (!/^brokeriq_(?:release_test|test)/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) throw new Error('Isolated test database required');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    storage = app.get(LocalStorageService);
    service = app.get(InventoryHalfMediaService);
    orgId = (await db.organization.create({ data: { name: 'Half media isolated regression', slug: 'half-media-' + stamp, onboarded: true } })).id;
    foreignOrgId = (await db.organization.create({ data: { name: 'Half media foreign isolation', slug: 'half-media-foreign-' + stamp, onboarded: true } })).id;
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
          organizationId: name === 'foreign' ? foreignOrgId : orgId,
          email: `${name}.half-media.${stamp}@e2e.test`,
          ...(role === 'BROKER_AGENT' ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role)] } : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    photo = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#65734e' } })
      .withExif({ IFD0: { Artist: marker, ImageDescription: marker } })
      .jpeg()
      .toBuffer();
    writeFileSync(join(root, 'subtitle.srt'), `1\n00:00:00,000 --> 00:00:00,800\n${marker}\n`);
    execFileSync(
      env().PROPERTY_VIDEO_FFMPEG ?? 'ffmpeg',
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=160x120:r=10:d=1',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-i',
        join(root, 'subtitle.srt'),
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-map',
        '2:s',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-c:s',
        'mov_text',
        '-metadata',
        'title=' + marker,
        '-metadata',
        'location=+28.4000+077.0000/',
        '-metadata:s:a:0',
        'title=' + marker,
        '-y',
        join(root, 'source.mp4'),
      ],
      { timeout: 15000 },
    );
    video = readFileSync(join(root, 'source.mp4'));
    photoKey = `listing/${actors.admin.id}/202612/${'a'.repeat(20)}`;
    videoKey = `listing/${actors.admin.id}/202612/${'b'.repeat(20)}`;
    await storage.store(photoKey, 'image/jpeg', photo, true);
    await storage.store(videoKey, 'video/mp4', video, true);
    photoUrl = env().PUBLIC_API_URL + '/api/media/f/' + photoKey;
    videoUrl = env().PUBLIC_API_URL + '/api/media/f/' + videoKey;
    propertyId = (
      await db.inventoryItem.create({
        data: {
          organizationId: orgId,
          createdById: actors.admin.id,
          sector: 'Sector 46',
          houseNo: marker,
          address: marker,
          notes: marker,
          ownerPhone: '+919812340987',
          photoUrls: [photoUrl],
          videoUrls: [videoUrl],
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: inventoryMonth(),
          propertyType: 'APARTMENT',
          purpose: 'RENT',
          bhk: 2,
          monthlyRent: 30000,
        },
      })
    ).id;
    await db.inventoryDetailAccess.create({
      data: { inventoryId: propertyId, agentId: actors.agent.id, status: 'APPROVED', accessMode: 'HALF', expiresAt: new Date(Date.now() + 3600000) },
    });
  });
  beforeEach(async () => {
    await db.inventoryHalfMedia.updateMany({ where: { inventoryId: propertyId, revokedAt: null }, data: { revokedAt: new Date() } });
    await db.inventoryItem.update({ where: { id: propertyId }, data: { deletedAt: null, assignedToId: null, photoUrls: [photoUrl], videoUrls: [videoUrl] } });
    await db.user.update({
      where: { id: actors.agent.id },
      data: {
        organizationId: orgId,
        deletedAt: null,
        status: 'ACTIVE',
        delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, 'BROKER_AGENT')],
      },
    });
    await db.organization.update({ where: { id: orgId }, data: { status: 'ACTIVE' } });
    await db.inventoryDetailAccess.update({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
      data: { status: 'APPROVED', accessMode: 'HALF', expiresAt: new Date(Date.now() + 3600000) },
    });
    await storage.store(photoKey, 'image/jpeg', photo, true);
    await storage.store(videoKey, 'video/mp4', video, true);
  });
  afterAll(async () => {
    if (db) {
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map((actor) => actor.id) } } });
      await db.organization.deleteMany({ where: { id: { in: [orgId, foreignOrgId].filter(Boolean) } } });
    }
    await app?.close();
    await rm(root, { recursive: true, force: true });
  });
  it('requires real Admin privacy review, current revision and current property media', async () => {
    const current = await options();
    const body = {
      expectedRevision: current.revision,
      privacyReviewed: true,
      media: [{ kind: 'PHOTO', url: current.media[0].url, reviewToken: current.media[0].reviewToken }],
    };
    await api().get(`/api/inventory/${propertyId}/half-media`).set(h('agent')).expect(403);
    await api().post(`/api/inventory/${propertyId}/half-media`).set(h('agent')).send(body).expect(403);
    await api().post(`/api/inventory/${propertyId}/half-media`).set(h('foreign')).send(body).expect(404);
    for (const input of [
      { ...body, privacyReviewed: false },
      { ...body, privacyReviewed: undefined },
      { ...body, sourceUrl: photoUrl },
      { ...body, media: [...body.media, ...body.media] },
      { ...body, media: [{ kind: 'PHOTO', url: 'https://example.test/private.jpg' }] },
      { ...body, media: [{ kind: 'PHOTO', url: photoUrl, extra: true }] },
    ])
      await api().post(`/api/inventory/${propertyId}/half-media`).set(h()).send(input).expect(400);
    await api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(h())
      .send({ ...body, expectedRevision: body.expectedRevision + 1 })
      .expect(409);
    expect(await detail()).toMatchObject({ photoUrls: [], videoUrls: [] });
  });
  it('returns only protected metadata-free branded photo bytes, preserving encrypted originals', async () => {
    const url = await approvePhoto();
    const result = await api()
      .get(path(url))
      .expect(200)
      .expect('Content-Type', /image\/webp/);
    expect(result.headers['cache-control']).toContain('no-store');
    expect(result.headers['referrer-policy']).toBe('no-referrer');
    const metadata = await sharp(result.body).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(result.body.includes(Buffer.from(marker))).toBe(false);
    expect((await storage.read(photoKey)).body.equals(photo)).toBe(true);
    expect(readFileSync(join(root, photoKey)).subarray(0, 4).toString()).toBe('BIQ1');
    const row = await detail();
    expect(JSON.stringify(row)).not.toContain(photoUrl);
    expect(JSON.stringify(row)).not.toContain(videoUrl);
    expect(JSON.stringify(row)).not.toContain(marker);
  });
  it('strips video metadata, subtitles and data while preserving video, audio and original source', async () => {
    const current = await options();
    await review(current.media.map(({ kind, url }: any) => ({ kind, url })));
    const row = await detail();
    const response = await api()
      .get(path(row.videoUrls[0]))
      .expect(200)
      .expect('Content-Type', /video\/mp4/);
    writeFileSync(join(root, 'result.mp4'), response.body);
    const result = JSON.parse(
      execFileSync(env().PROPERTY_VIDEO_FFPROBE ?? 'ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', join(root, 'result.mp4')], {
        encoding: 'utf8',
      }),
    );
    expect(result.streams.map((stream: any) => stream.codec_type)).toEqual(['video', 'audio']);
    expect(JSON.stringify(result)).not.toContain(marker);
    expect(JSON.stringify(result)).not.toContain('+28.4000');
    expect((await storage.read(videoKey)).body.equals(video)).toBe(true);
    await storage.store(videoKey, 'video/mp4', Buffer.from('replaced after approval'), true);
    expect((await api().get(path(row.videoUrls[0])).expect(200)).body.equals(response.body)).toBe(true);
  });
  it('binds Admin approval to frozen preview bytes and rejects a real signed PUT replacement before approval', async () => {
    const previousPhoto = await approvePhoto();
    const upload = storage.presign('listing', 'video/mp4', actors.admin.id);
    await api().put(path(upload.uploadUrl)).set('Content-Type', 'video/mp4').send(video).expect(200);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { videoUrls: [upload.publicUrl] } });
    // Keep an existing current approval so the rejected request must preserve it.
    const keepPhoto = await approvePhoto();
    const first = await options();
    const a = first.media.find((row: any) => row.kind === 'VIDEO');
    const aBytes = (await api().get(path(a.previewUrl)).set(h()).expect(200).expect('Cache-Control', 'private, no-store')).body as Buffer;
    const storedBefore = await db.inventoryHalfMedia.findMany({ where: { inventoryId: propertyId, revokedAt: null } });
    execFileSync(
      env().PROPERTY_VIDEO_FFMPEG ?? 'ffmpeg',
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=160x120:r=10:d=1',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=880:duration=1',
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-metadata',
        'title=Unreviewed replacement',
        '-y',
        join(root, 'replacement.mp4'),
      ],
      { timeout: 15000 },
    );
    const replacement = readFileSync(join(root, 'replacement.mp4'));
    await api().put(path(upload.uploadUrl)).set('Content-Type', 'video/mp4').send(replacement).expect(200);
    expect((await storage.read(upload.key)).body.equals(replacement)).toBe(true);
    // The old preview remains A even though the mutable original now contains B.
    expect((await api().get(path(a.previewUrl)).set(h()).expect(200)).body.equals(aBytes)).toBe(true);
    await api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(h())
      .send({ expectedRevision: first.revision, privacyReviewed: true, media: [{ url: a.url, kind: a.kind, reviewToken: a.reviewToken }] })
      .expect(409);
    expect(await db.inventoryHalfMedia.findMany({ where: { inventoryId: propertyId, revokedAt: null } })).toEqual(storedBefore);
    await api().get(path(keepPhoto)).expect(200);
    await api().get(path(previousPhoto)).expect(404);
    const second = await options();
    const b = second.media.find((row: any) => row.kind === 'VIDEO');
    const bBytes = (await api().get(path(b.previewUrl)).set(h()).expect(200)).body as Buffer;
    expect(createHash('sha256').update(bBytes).digest('hex')).not.toBe(createHash('sha256').update(aBytes).digest('hex'));
    writeFileSync(join(root, 'reviewed-b.mp4'), bBytes);
    const pixel = execFileSync(env().PROPERTY_VIDEO_FFMPEG ?? 'ffmpeg', [
      '-v',
      'error',
      '-i',
      join(root, 'reviewed-b.mp4'),
      '-frames:v',
      '1',
      '-vf',
      'scale=1:1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ]);
    expect(pixel[0]).toBeGreaterThan(pixel[2] + 100);
    await api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(h())
      .send({ expectedRevision: second.revision, privacyReviewed: true, media: [{ url: b.url, kind: b.kind, reviewToken: b.reviewToken }] })
      .expect(201);
    const published = await api()
      .get(path((await detail()).videoUrls[0]))
      .expect(200);
    expect(published.body.equals(bBytes)).toBe(true);
    expect(published.body.equals(aBytes)).toBe(false);
  });
  it('requires authenticated current Admin snapshot access and denies token substitution, expiry and lost snapshots', async () => {
    const current = await options();
    const photo = current.media.find((row: any) => row.kind === 'PHOTO');
    await api().get(path(photo.previewUrl)).expect(401);
    await api().get(path(photo.previewUrl)).set(h('agent')).expect(403);
    await api().get(path(photo.previewUrl)).set(h('foreign')).expect(404);
    const input = { expectedRevision: current.revision, privacyReviewed: true, media: [{ url: photo.url, kind: photo.kind, reviewToken: photo.reviewToken }] };
    const [body, signature] = photo.reviewToken.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    const makeToken = (value: unknown) => {
      const encoded = Buffer.from(JSON.stringify(value)).toString('base64url');
      return (
        encoded +
        '.' +
        createHmac('sha256', env().JWT_ACCESS_SECRET)
          .update('inventory-half-review/v1.' + encoded)
          .digest('base64url')
      );
    };
    for (const token of [
      body + '.' + signature.slice(0, -2) + 'xx',
      makeToken({ ...claims, exp: Date.now() - 1 }),
      makeToken({ ...claims, actorId: actors.foreign.id }),
      makeToken({ ...claims, kind: 'VIDEO' }),
      makeToken({ ...claims, inventoryId: 'other' }),
      makeToken({ ...claims, sourceHash: 'a'.repeat(64) }),
    ]) {
      await api()
        .post(`/api/inventory/${propertyId}/half-media`)
        .set(h())
        .send({ ...input, media: [{ ...input.media[0], reviewToken: token }] })
        .expect(409);
    }
    const owner = createHash('sha256').update(actors.admin.id).digest('hex').slice(0, 20);
    // Internal review snapshots must never be served by the generic public file endpoint.
    const rawPreview = `/api/media/f/halfpreview/${owner}/200001/${claims.previewId}`;
    await api().get(rawPreview).expect(404);
    await api().get(rawPreview).set(h('agent')).expect(404);
    await api().get(rawPreview).set(h()).expect(404);
    const cacheFile = join(root, 'halfpreview', owner, '200001', claims.previewId);
    await utimes(cacheFile, new Date(Date.now() - 700000), new Date(Date.now() - 700000));
    await options();
    // Regeneration uses the same identity and bytes, but a newly signed expiry; missing cache still fails closed.
    await rm(cacheFile);
    await api().post(`/api/inventory/${propertyId}/half-media`).set(h()).send(input).expect(409);
    expect((await detail()).photoUrls).toEqual([]);
  });
  it('bounds snapshot storage, clears expired previews and still permits revoke when previews cannot prepare', async () => {
    await approvePhoto();
    const owner = createHash('sha256').update(actors.admin.id).digest('hex').slice(0, 20);
    const directory = join(root, 'halfpreview', owner, '200001');
    await rm(directory, { recursive: true, force: true });
    const keys = Array.from(
      { length: 60 },
      (_, index) =>
        `halfpreview/${owner}/200001/${createHash('sha256')
          .update('quota-' + index)
          .digest('hex')
          .slice(0, 20)}`,
    );
    for (const key of keys) await storage.store(key, 'image/webp', Buffer.from('isolated quota fixture'), true);
    const limited = await options();
    expect(limited.media.every((row: any) => !row.previewUrl && !row.reviewToken)).toBe(true);
    expect(limited.media.some((row: any) => /limit/.test(row.previewError))).toBe(true);
    expect((await detail()).photoUrls).toHaveLength(1);
    await api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(h())
      .send({ expectedRevision: limited.revision, privacyReviewed: true, media: [] })
      .expect(201);
    expect((await detail()).photoUrls).toEqual([]);
    for (const key of keys) await utimes(join(root, key), new Date(Date.now() - 700000), new Date(Date.now() - 700000));
    const recovered = await options();
    expect(recovered.media.every((row: any) => row.previewUrl && row.reviewToken)).toBe(true);
    expect((await storage.read(photoKey)).body.equals(photo)).toBe(true);
  });

  it('rechecks the current Admin permission before serving frozen review bytes', async () => {
    const current = await options();
    const row = current.media.find((entry: any) => entry.kind === 'PHOTO');
    try {
      await db.user.update({ where: { id: actors.admin.id }, data: { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view'] } });
      await api().get(path(row.previewUrl)).set(h()).expect(403);
      await api()
        .post(`/api/inventory/${propertyId}/half-media`)
        .set(h())
        .send({ expectedRevision: current.revision, privacyReviewed: true, media: [{ url: row.url, kind: row.kind, reviewToken: row.reviewToken }] })
        .expect(403);
    } finally {
      await db.user.update({ where: { id: actors.admin.id }, data: { delegatedPermissions: [] } });
    }
  });

  it('rejects untrusted or credentialed video sources before fetching and never approves corrupt bytes', async () => {
    for (const url of [
      'http://169.254.169.254/latest/meta-data',
      'https://res.cloudinary.com.evil.test/acct/video/upload/private.mp4',
      'https://user:password@res.cloudinary.com/acct/video/upload/private.mp4',
      videoUrl + '?source=changed',
    ]) {
      await db.inventoryItem.update({ where: { id: propertyId }, data: { videoUrls: [url] } });
      const current = await options();
      await api()
        .post(`/api/inventory/${propertyId}/half-media`)
        .set(h())
        .send({ expectedRevision: current.revision, privacyReviewed: true, media: [{ kind: 'VIDEO', url }] })
        .expect(400);
    }
    await db.inventoryItem.update({ where: { id: propertyId }, data: { videoUrls: [videoUrl] } });
    const existing = await approvePhoto();
    await storage.store(videoKey, 'video/mp4', Buffer.from(marker), true);
    const current = await options();
    const failure = await api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(h())
      .send({ expectedRevision: current.revision, privacyReviewed: true, media: [{ kind: 'VIDEO', url: videoUrl }] })
      .expect(400);
    expect(JSON.stringify(failure.body)).not.toContain(marker);
    await api().get(path(existing)).expect(200);
    expect((await detail()).videoUrls).toEqual([]);
  });
  it('retains photo approval after safe numeric edits but invalidates it on private-field edits', async () => {
    const url = await approvePhoto();
    const before = await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } });
    await db.inventoryItem.update({ where: { id: propertyId }, data: { monthlyRent: 31000 } });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } })).privacyRevision).toBe(before.privacyRevision);
    await api().get(path(url)).expect(200);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { notes: marker + Date.now() } });
    await api().get(path(url)).expect(404);
    expect((await detail()).photoUrls).toEqual([]);
  });
  it('invalidates prior bytes when contacts, media or property deletion change', async () => {
    let url = await approvePhoto();
    await db.inventoryContact.create({ data: { inventoryId: propertyId, role: 'OWNER', name: marker, phone: '+919812340987' } });
    await api().get(path(url)).expect(404);
    url = await approvePhoto();
    await db.inventoryItem.update({ where: { id: propertyId }, data: { photoUrls: [] } });
    await api().get(path(url)).expect(404);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { photoUrls: [photoUrl] } });
    url = await approvePhoto();
    await db.inventoryItem.update({ where: { id: propertyId }, data: { deletedAt: new Date() } });
    await api().get(path(url)).expect(404);
  });
  it('revokes old URLs when Admin clears or replaces approvals', async () => {
    const url = await approvePhoto();
    await review([]);
    await api().get(path(url)).expect(404);
    await approvePhoto();
    await api().get(path(url)).expect(404);
  });
  it('fails closed on malformed, tampered, expired and other-recipient tokens', async () => {
    const url = await approvePhoto();
    const token = path(url).split('/').pop()!;
    const [body] = token.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    for (const invalid of [
      'invalid',
      signed(null),
      signed([]),
      token + '.extra',
      signed({ ...claims, exp: Date.now() - 1 }),
      signed({ ...claims, agentId: actors.other.id }),
      signed({ ...claims, approvalId: 'missing' }),
      signed({ ...claims, exp: 'never' }),
      token.replace(/.$/, 'x') + '.extra',
    ])
      await api()
        .get('/api/media/property-half/' + invalid)
        .expect(404);
    const changedBody = Buffer.from(JSON.stringify({ ...claims, agentId: actors.other.id })).toString('base64url');
    await api()
      .get('/api/media/property-half/' + token.replace(body, changedBody))
      .expect(404);
  });
  it('rechecks active recipient, firm membership, permissions, firm status and access expiry', async () => {
    const url = await approvePhoto();
    for (const data of [
      { status: 'SUSPENDED' as const },
      { deletedAt: new Date() },
      { organizationId: foreignOrgId },
      { delegatedPermissions: [ROLE_PERMISSIONS_MARKER] },
    ]) {
      await db.user.update({ where: { id: actors.agent.id }, data });
      await api().get(path(url)).expect(404);
      await db.user.update({
        where: { id: actors.agent.id },
        data: {
          status: 'ACTIVE',
          deletedAt: null,
          organizationId: orgId,
          delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, 'BROKER_AGENT')],
        },
      });
    }
    await db.organization.update({ where: { id: orgId }, data: { status: 'SUSPENDED' } });
    await api().get(path(url)).expect(404);
    await db.organization.update({ where: { id: orgId }, data: { status: 'ACTIVE' } });
    await db.inventoryDetailAccess.update({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await api().get(path(url)).expect(404);
  });
  it('shares only signed approved Half media with safe caption and closes the gallery on revoke', async () => {
    await approvePhoto();
    const user = { id: actors.agent.id, role: 'BROKER_AGENT' as const, orgId, email: 'agent@e2e.test' };
    const gallery = await service.createGallery(propertyId, user, { mediaMode: 'PHOTOS' });
    const result = await service.readGallery(gallery.id);
    expect(result.photos).toHaveLength(1);
    expect(result.videos).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(marker);
    expect(JSON.stringify(result)).not.toContain(photoUrl);
    await api().get(path(result.photos[0])).expect(200);
    await api()
      .get('/api/media/property-half/' + gallery.id)
      .expect(404);
    const created = (await api().post(`/api/inventory/${propertyId}/photo-gallery`).set(h('agent')).send({ mediaMode: 'PHOTOS' }).expect(201)).body;
    expect(created.url).toContain('/photos/h.');
    const sharedId = new URL(created.url).pathname.split('/').pop()!;
    const publicGallery = await api()
      .get('/api/public/photo-galleries/' + sharedId)
      .expect(200);
    expect(publicGallery.headers['cache-control']).toContain('no-store');
    expect(publicGallery.body.photos).toHaveLength(1);
    expect(JSON.stringify(publicGallery.body)).not.toContain(marker);
    await review([]);
    await expect(service.readGallery(gallery.id)).rejects.toThrow('access has ended');
    await api()
      .get('/api/public/photo-galleries/' + sharedId)
      .expect(404);
  });
  it('never promotes an old Half gallery to Full after grant expiry, even for real assignment', async () => {
    await approvePhoto();
    const user = { id: actors.agent.id, role: 'BROKER_AGENT' as const, orgId, email: 'agent@e2e.test' };
    const gallery = await service.createGallery(propertyId, user, { includeVideos: false });
    await db.inventoryItem.update({ where: { id: propertyId }, data: { assignedToId: actors.agent.id } });
    await db.inventoryDetailAccess.update({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await expect(service.readGallery(gallery.id)).rejects.toThrow('access has ended');
  });
});
