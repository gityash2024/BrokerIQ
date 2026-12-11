import sharp from 'sharp';
import { NotificationImageService } from './notification-image.service';
import { pushDevicePlatform } from '@brokeriq/shared';

describe('Recipient-bound notification image URLs', () => {
  let service: NotificationImageService, db: any, body: Buffer, actor: any, token: any;
  beforeEach(async () => {
    body = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#abc' } })
      .png()
      .toBuffer();
    actor = { organizationId: 'firm', sessionVersion: 1 };
    token = {
      id: 'token-id',
      userId: 'user',
      updatedAt: new Date(),
      platform: pushDevicePlatform('android', { richImages: true, propertyAccessSound: false }, 'session-id'),
    };
    db = { pushToken: { findFirst: jest.fn().mockResolvedValue(token) }, refreshToken: { findFirst: jest.fn().mockResolvedValue({ id: 'session-id' }) } };
    service = new NotificationImageService(db, {} as any, {} as any, {} as any, {} as any);
    jest.spyOn(service as any, 'source').mockImplementation(async () => ({ body, user: actor }));
  });
  const raw = (url: string) => new URL(url).pathname.split('/').at(-1)!;
  it('creates an opaque expiring URL and returns only resized metadata-free JPEG bytes', async () => {
    const url = (await service.issue('notification-id', token))!;
    expect(url).not.toContain('notification-id');
    expect(url).not.toContain('firm');
    const result = await service.read(raw(url));
    expect((await sharp(result).metadata()).format).toBe('jpeg');
    expect(db.refreshToken.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'session-id', userId: 'user', revokedAt: null, sessionVersion: 1 }) }),
    );
  });
  it('denies future fetch after logout/token reassignment, revoked session or firm/session version change', async () => {
    const url = (await service.issue('notification-id', token))!;
    db.pushToken.findFirst.mockResolvedValueOnce(null);
    await expect(service.read(raw(url))).rejects.toThrow();
    db.refreshToken.findFirst.mockResolvedValueOnce(null);
    await expect(service.read(raw(url))).rejects.toThrow();
    actor.organizationId = 'other';
    await expect(service.read(raw(url))).rejects.toThrow();
    actor.organizationId = 'firm';
    actor.sessionVersion++;
    await expect(service.read(raw(url))).rejects.toThrow();
  });
  it('rejects tampering, expiry and changes to currently permitted bytes', async () => {
    const url = (await service.issue('notification-id', token))!;
    const encoded = raw(url);
    const at = Math.floor(encoded.length / 2);
    await expect(service.read(encoded.slice(0, at) + (encoded[at] === 'A' ? 'B' : 'A') + encoded.slice(at + 1))).rejects.toThrow();
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    await expect(service.read(encoded)).rejects.toThrow();
    now.mockRestore();
    body = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#123' } })
      .png()
      .toBuffer();
    await expect(service.read(encoded)).rejects.toThrow();
  });
  it('does not emit an image URL when projection/storage fails, preserving text fallback', async () => {
    jest.mocked((service as any).source).mockRejectedValueOnce(new Error('Revoked media'));
    expect(await service.issue('notification-id', token)).toBeNull();
  });
});
