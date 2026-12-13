import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { defaultRoleModuleGrants, ROLE_PERMISSIONS_MARKER, shareablePropertyPhotoUrls, shareablePropertyVideoUrls } from '@brokeriq/shared';

// Own isolated encrypted files, selected before AppModule reads configuration.
const mediaRoot = mkdtempSync(join(tmpdir(), 'brokeriq-agent-media-client-'));
process.env.MEDIA_ROOT = mediaRoot;
process.env.PUBLIC_API_URL = 'https://brokeriq-media.example';
process.env.PUBLIC_WEB_URL = 'https://brokeriq-media.example';
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { LocalStorageService } from '../src/core/media/local-storage.service';

/** A real HTTP/byte journey for the exact projections consumed by Web/native cards and players. */
describe('Agent property media permissions across approvals and Sector Full fallback', () => {
  let app: INestApplication, db: PrismaService, storage: LocalStorageService;
  let organizationId: string, adminId: string, agentId: string, propertyId: string;
  const tokens: Record<string, string> = {};
  const stamp = randomUUID();
  const api = () => request(app.getHttpServer());
  const headers = (actor = 'admin') => ({ Authorization: 'Bearer ' + tokens[actor] });
  const path = (url: string) => new URL(url).pathname;
  const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  let photo: Buffer, video: Buffer, photoUrl: string, videoUrl: string, photoKey: string, videoKey: string;
  const detail = async (actor = 'agent') =>
    (
      await api()
        .get('/api/inventory/' + propertyId)
        .set(headers(actor))
        .expect(200)
    ).body;
  const grant = async (accessMode: 'FULL' | 'HALF') =>
    api()
      .post(`/api/inventory/${propertyId}/access/grant`)
      .set(headers())
      .send({ agentIds: [agentId], accessMode, durationHours: 2 })
      .expect(201);
  const gallery = async (actor = 'agent') =>
    (await api().post(`/api/inventory/${propertyId}/photo-gallery`).set(headers(actor)).send({ mediaMode: 'BOTH' }).expect(201)).body;
  const readGallery = (url: string) => api().get('/api/public/photo-galleries/' + new URL(url).pathname.slice('/photos/'.length));
  const approve = async (kinds: string[]) => {
    const options = (await api().get(`/api/inventory/${propertyId}/half-media`).set(headers()).expect(200)).body;
    return api()
      .post(`/api/inventory/${propertyId}/half-media`)
      .set(headers())
      .send({
        expectedRevision: options.revision,
        privacyReviewed: true,
        media: options.media.filter((item: any) => kinds.includes(item.kind)).map(({ kind, url, reviewToken }: any) => ({ kind, url, reviewToken })),
      })
      .expect(201);
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    storage = app.get(LocalStorageService);
    organizationId = (await db.organization.create({ data: { name: 'Isolated agent media journey', slug: 'media-client-' + stamp, onboarded: true } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
      ['other', 'BROKER_AGENT'],
    ] as const) {
      const user = await db.user.create({
        data: {
          name,
          role,
          organizationId,
          email: `${name}.media-client.${stamp}@e2e.test`,
          ...(role === 'BROKER_AGENT' ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role)] } : {}),
        },
        include: { organization: true },
      });
      tokens[name] = (await app.get(AuthService).issue(user)).accessToken;
      if (name === 'admin') adminId = user.id;
      else if (name === 'agent') agentId = user.id;
    }
    photo = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#574d89' } })
      .jpeg()
      .toBuffer();
    const original = join(mediaRoot, 'test-original.mp4');
    execFileSync(
      'ffmpeg',
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=purple:s=160x120:r=10:d=0.6',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-y',
        original,
      ],
      { timeout: 15000 },
    );
    video = readFileSync(original);
    photoKey = `listing/${adminId}/202612/${'4'.repeat(20)}`;
    videoKey = `listing/${adminId}/202612/${'5'.repeat(20)}`;
    await storage.store(photoKey, 'image/jpeg', photo, true);
    await storage.store(videoKey, 'video/mp4', video, true);
    photoUrl = process.env.PUBLIC_API_URL + '/api/media/f/' + photoKey;
    videoUrl = process.env.PUBLIC_API_URL + '/api/media/f/' + videoKey;
    propertyId = (
      await db.inventoryItem.create({
        data: {
          organizationId,
          createdById: adminId,
          sourceType: 'SURVEY',
          sector: 'Sector 46',
          houseNo: 'PRIVATE-UNIT-CLIENT',
          ownerPhone: '+919999999999',
          status: 'DRAFT',
          availability: 'UNKNOWN',
          amenities: ['LIFT'],
          details: { tenantType: 'FAMILY', tenantTypes: ['FAMILY', 'BACHELORS'] },
          photoUrls: [photoUrl],
          videoUrls: [videoUrl],
        },
      })
    ).id;
  });
  afterAll(async () => {
    await app?.close();
    rmSync(mediaRoot, { recursive: true, force: true });
  });

  it('serves authorized Full and reviewed Half photo/video bytes, then restores only current grants after sector revoke and expiry', async () => {
    await api()
      .get('/api/inventory/' + propertyId)
      .set(headers('agent'))
      .expect(404);
    await grant('FULL');
    const full = await detail();
    expect(full).toMatchObject({ detailAccessMode: 'FULL', detailAccessOrigin: 'PROPERTY', videoUrls: [videoUrl] });
    expect(full.details).toMatchObject({ tenantTypes: ['FAMILY', 'BACHELORS'] });
    expect(full.photoUrls).toHaveLength(1);
    expect(full.photoUrls[0]).toContain('/api/media/property-photo/');
    const fullPhoto = await api()
      .get(path(full.photoUrls[0]))
      .expect(200)
      .expect('Content-Type', /image\/webp/);
    expect((await sharp(fullPhoto.body).metadata()).width).toBe(320);
    const fullVideo = await api()
      .get(path(full.videoUrls[0]))
      .expect(200)
      .expect('Content-Type', /video\/mp4/);
    expect(digest(fullVideo.body)).toBe(digest(video));
    const fullRange = await api().get(path(full.videoUrls[0])).set('Range', 'bytes=0-127').expect(206);
    expect(fullRange.headers['content-range']).toBe(`bytes 0-127/${video.length}`);
    expect(fullRange.body).toEqual(video.subarray(0, 128));
    await api().get(path(full.videoUrls[0])).set('Range', 'bytes=0-1,8-9').expect(416);

    expect(shareablePropertyPhotoUrls(full.photoUrls)).toHaveLength(1);
    expect(shareablePropertyVideoUrls(full.videoUrls)).toEqual([videoUrl]);
    const fullGallery = await gallery();
    expect(fullGallery.caption).not.toMatch(/Allowed tenants|Family|Bachelors/);
    const fullPublic = (await readGallery(fullGallery.url).expect(200)).body;
    expect(fullPublic).toMatchObject({ photos: full.photoUrls, videos: [videoUrl] });
    await expect(storage.read(photoKey, undefined, 1)).rejects.toThrow('Media exceeds preview limit');
    const fullPreviewPath = '/api/public/photo-galleries/' + new URL(fullGallery.url).pathname.slice('/photos/'.length) + '/preview.jpg';
    const fullPreview = await api()
      .get(fullPreviewPath)
      .expect(200)
      .expect('Content-Type', /image\/jpeg/);
    expect(await sharp(fullPreview.body).metadata()).toMatchObject({ width: 1200, height: 630 });
    const videoGallery = (await api().post(`/api/inventory/${propertyId}/photo-gallery`).set(headers()).send({ mediaMode: 'VIDEOS' }).expect(201)).body;
    const videoPreview = await api()
      .get('/api/public/photo-galleries/' + new URL(videoGallery.url).pathname.slice('/photos/'.length) + '/preview.jpg')
      .expect(200)
      .expect('Content-Type', /image\/jpeg/);
    expect(await sharp(videoPreview.body).metadata()).toMatchObject({ width: 1200, height: 630 });

    expect(fullPublic.caption).toContain('Lift: Yes');
    expect(fullPublic.caption).toContain('Media: Photos + video');
    expect(fullPublic.caption).not.toMatch(/Allowed tenants|Family|Bachelors/);
    expect(fullPublic).not.toHaveProperty('details');

    // Assignment cannot override an explicit still-valid individual Half restriction.
    await db.inventoryItem.update({ where: { id: propertyId }, data: { assignedToId: agentId } });
    await grant('HALF');
    expect(await detail()).toMatchObject({ detailAccessMode: 'HALF', photoUrls: [], videoUrls: [], houseNo: null, ownerPhone: null });
    await readGallery(fullGallery.url).expect(404);
    await api().get(`/api/inventory/${propertyId}/half-media`).set(headers('agent')).expect(403);
    await approve(['PHOTO']);
    const photoOnly = await detail();
    expect(photoOnly.photoUrls).toHaveLength(1);
    expect(photoOnly.videoUrls).toEqual([]);
    await api()
      .get(path(photoOnly.photoUrls[0]))
      .expect(200)
      .expect('Content-Type', /image\/webp/);

    await approve(['PHOTO', 'VIDEO']);
    await api().get(path(photoOnly.photoUrls[0])).expect(404);
    const half = await detail();
    expect(half.details).toMatchObject({ tenantTypes: ['FAMILY', 'BACHELORS'] });
    expect(half.photoUrls).toHaveLength(1);
    expect(half.videoUrls).toHaveLength(1);
    expect(JSON.stringify(half)).not.toContain(photoUrl);
    expect(JSON.stringify(half)).not.toContain(videoUrl);
    expect(shareablePropertyPhotoUrls(half.photoUrls)).toEqual(half.photoUrls);
    expect(shareablePropertyVideoUrls(half.videoUrls)).toEqual(half.videoUrls);
    const approvedPhoto = await api()
      .get(path(half.photoUrls[0]))
      .expect(200)
      .expect('Content-Type', /image\/webp/);
    expect((await sharp(approvedPhoto.body).metadata()).width).toBe(320);
    const approvedVideo = await api()
      .get(path(half.videoUrls[0]))
      .expect(200)
      .expect('Content-Type', /video\/mp4/);
    expect(approvedVideo.headers['cache-control']).toContain('no-store');
    const halfRange = await api().get(path(half.videoUrls[0])).set('Range', 'bytes=-128').expect(206);
    expect(halfRange.headers['cache-control']).toContain('no-store');
    expect(halfRange.body).toEqual(approvedVideo.body.subarray(-128));
    await api().get(path(half.videoUrls[0])).set('Range', 'bytes=999999999-').expect(416);

    const decoded = join(mediaRoot, 'approved-playback.mp4');
    writeFileSync(decoded, approvedVideo.body);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', decoded], { encoding: 'utf8' }));
    expect(probe.streams[0]).toMatchObject({ codec_type: 'video', codec_name: 'h264' });
    execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', decoded, '-f', 'null', '-'], { timeout: 15000 });
    const halfGallery = await gallery();
    const halfPreviewPath = '/api/public/photo-galleries/' + new URL(halfGallery.url).pathname.slice('/photos/'.length) + '/preview.jpg';
    const halfPreview = await api()
      .get(halfPreviewPath)
      .expect(200)
      .expect('Content-Type', /image\/jpeg/);
    expect(await sharp(halfPreview.body).metadata()).toMatchObject({ width: 1200, height: 630 });
    const halfVideoGallery = (await api().post(`/api/inventory/${propertyId}/photo-gallery`).set(headers('agent')).send({ mediaMode: 'VIDEOS' }).expect(201))
      .body;
    const halfVideoPreviewPath = '/api/public/photo-galleries/' + new URL(halfVideoGallery.url).pathname.slice('/photos/'.length) + '/preview.jpg';
    expect((await readGallery(halfVideoGallery.url).expect(200)).body.photos).toEqual([]);
    await api()
      .get(halfVideoPreviewPath)
      .expect(200)
      .expect('Content-Type', /image\/jpeg/);
    await api().get(fullPreviewPath).expect(404);

    expect(halfGallery.caption).not.toMatch(/Allowed tenants|Family|Bachelors/);
    expect((await readGallery(halfGallery.url).expect(200)).body.caption).not.toMatch(/Allowed tenants|Family|Bachelors/);
    expect((await readGallery(halfGallery.url).expect(200)).body.photos).toHaveLength(1);
    expect((await readGallery(halfGallery.url).expect(200)).body.videos).toHaveLength(1);
    await api()
      .get('/api/inventory/' + propertyId)
      .set(headers('other'))
      .expect(404);

    const individualBefore = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId } } });
    const preview = (
      await api()
        .get('/api/inventory/access/sector-preview')
        .set(headers())
        .query({ sector: 'Sector 46', scope: 'SURVEY_PENDING', durationHours: 1 })
        .expect(200)
    ).body;
    const delegated = (
      await api()
        .post('/api/inventory/access/sector-grant')
        .set(headers())
        .send({
          sector: 'Sector 46',
          scope: 'SURVEY_PENDING',
          durationHours: 1,
          agentIds: [agentId],
          requestId: preview.requestId,
          previewToken: preview.previewToken,
          selectionVersion: preview.selectionVersion,
        })
        .expect(201)
    ).body;
    const sectorFull = await detail();
    expect(sectorFull).toMatchObject({ detailAccessMode: 'FULL', detailAccessOrigin: 'SECTOR', videoUrls: [videoUrl] });
    await api().get(path(sectorFull.photoUrls[0])).expect(200);
    await api().get(path(sectorFull.videoUrls[0])).expect(200);
    expect(await db.inventoryDetailAccess.findUniqueOrThrow({ where: { id: individualBefore.id } })).toEqual(individualBefore);
    await readGallery(halfGallery.url).expect(404);
    const sector = await db.inventorySectorDelegation.findFirstOrThrow({ where: { batchId: delegated.batchId } });
    await api()
      .post('/api/inventory/access/sector-delegations/' + sector.id + '/review')
      .set(headers())
      .send({ action: 'revoke', expectedRevision: sector.revision })
      .expect(201);
    expect(await detail()).toMatchObject({ detailAccessMode: 'HALF' });
    const fallback = await detail();
    await api().get(path(fallback.photoUrls[0])).expect(200);
    await api().get(path(fallback.videoUrls[0])).expect(200);
    await readGallery(fullGallery.url).expect(404);
    await readGallery(halfGallery.url).expect(200);

    await db.inventoryItem.update({ where: { id: propertyId }, data: { assignedToId: null } });
    await db.inventoryDetailAccess.update({ where: { id: individualBefore.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await api()
      .get('/api/inventory/' + propertyId)
      .set(headers('agent'))
      .expect(404);
    await api().get(path(fallback.photoUrls[0])).expect(404);
    await api().get(path(fallback.videoUrls[0])).expect(404);
    await api().get(path(fallback.videoUrls[0])).set('Range', 'bytes=0-127').expect(404);
    await readGallery(halfGallery.url).expect(404);
    await api().get(halfPreviewPath).expect(404);
    await api().get(halfVideoPreviewPath).expect(404);
    const expired = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { id: individualBefore.id } });
    expect(expired.accessMode).toBe('HALF');
    expect(expired.expiresAt!.getTime()).toBeLessThan(Date.now());
    expect(digest((await storage.read(photoKey)).body)).toBe(digest(photo));
    expect(digest((await storage.read(videoKey)).body)).toBe(digest(video));
  });
});
