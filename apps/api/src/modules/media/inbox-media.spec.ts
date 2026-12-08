import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { chatMediaRange, MediaController } from './media.controller';
import { renderKyc } from '../../core/media/kyc-render';

jest.mock('../../core/media/kyc-render', () => ({
  renderKyc: jest.fn(async (_file, page) => ({ contentType: 'image/png', data: 'cGFnZQ==', page: Number(page ?? 1), pages: 2 })),
}));

describe('authenticated inbox attachment playback', () => {
  const body = Buffer.from('0123456789');
  let store: any, db: any, controller: MediaController;
  const response = () => {
    const res: any = { headers: {}, statusCode: 200 };
    res.setHeader = (key: string, value: unknown) => {
      res.headers[key] = value;
      return res;
    };
    res.status = (code: number) => {
      res.statusCode = code;
      return res;
    };
    res.end = jest.fn((data?: Buffer) => {
      res.body = data;
      return res;
    });
    res.json = jest.fn((data) => {
      res.body = data;
      return res;
    });
    return res;
  };
  const params = { kind: 'chat', owner: 'owner-a', month: '202612', id: 'abcdefghijklmnopqrst' };
  const req = (headers = {}, user: any = { id: 'owner-a', orgId: 'firm-a', role: 'BROKER_ADMIN' }) => ({ headers, user }) as any;
  beforeEach(() => {
    store = { enabled: true, isPrivate: () => true, read: jest.fn(async () => ({ contentType: 'audio/ogg; codecs=opus', body })) };
    db = { user: { findUnique: jest.fn(async () => ({ organizationId: 'firm-a' })) } };
    controller = new MediaController(store, {} as any, db, {} as any, {} as any);
    jest.clearAllMocks();
  });

  it.each([
    ['bytes=2-5', '2345', 'bytes 2-5/10'],
    ['bytes=6-', '6789', 'bytes 6-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
    ['bytes=0-999', '0123456789', 'bytes 0-9/10'],
  ])('serves an authorized seek %s without redirect or credentials in URLs', async (range, bytes, contentRange) => {
    const res = response();
    await controller.serve(params, undefined, undefined, undefined, req({ range }), res);
    expect(res.statusCode).toBe(206);
    expect(res.body.toString()).toBe(bytes);
    expect(res.headers).toMatchObject({
      'Content-Type': 'audio/ogg; codecs=opus',
      'Content-Range': contentRange,
      'Cache-Control': 'private, no-store',
      'Accept-Ranges': 'bytes',
      'Content-Length': bytes.length,
    });
  });
  it.each(['bytes=99-', 'bytes=4-2', 'bytes=-0', 'bytes=0-1,3-4', 'bytes=9007199254740992-', 'not-a-range'])('rejects an invalid range %s', async (range) => {
    const res = response();
    await controller.serve(params, undefined, undefined, undefined, req({ range }), res);
    expect(res.statusCode).toBe(416);
    expect(res.headers['Content-Range']).toBe('bytes */10');
  });
  it('serves full bytes when If-Range does not match', async () => {
    const res = response();
    await controller.serve(params, undefined, undefined, undefined, req({ range: 'bytes=2-', 'if-range': 'old-etag' }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(body);
  });
  it.each(['info', 'page', 'playback', 'text', undefined])('rejects anonymous access before reading bytes or metadata (%s)', async (render) => {
    await expect(controller.serve(params, undefined, render, undefined, req({ range: 'bytes=0-' }, null), response())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(store.read).not.toHaveBeenCalled();
  });
  it('keeps other firm media inaccessible even for metadata requests', async () => {
    await expect(
      controller.serve(params, undefined, 'info', undefined, req({}, { id: 'outside', orgId: 'firm-b', role: 'BROKER_ADMIN' }), response()),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.read).not.toHaveBeenCalled();
  });
  it('supports existing incoming scan attachments with the same private authorization', async () => {
    const scan = { ...params, kind: 'scan', owner: 'firm-a' };
    const info = response();
    await controller.serve(scan, undefined, 'info', undefined, req(), info);
    expect(info.body).toEqual({ contentType: 'audio/ogg; codecs=opus', bytes: 10 });
    const range = response();
    await controller.serve(scan, undefined, undefined, undefined, req({ range: 'bytes=0-3' }), range);
    expect(range.statusCode).toBe(206);
    expect(range.body.toString()).toBe('0123');
    await expect(controller.serve(scan, undefined, 'info', undefined, req({}, null), response())).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.serve(scan, undefined, 'info', undefined, req({}, { id: 'outside', orgId: 'firm-b', role: 'BROKER_ADMIN' }), response()),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('returns authenticated metadata and paginated PDF previews without making original public', async () => {
    store.read.mockResolvedValue({ contentType: 'application/pdf', body });
    const info = response();
    await controller.serve(params, undefined, 'info', undefined, req(), info);
    expect(info.body).toEqual({ contentType: 'application/pdf', bytes: 10 });
    const res = response();
    await controller.serve(params, undefined, 'page', '2', req(), res);
    expect(res.body).toMatchObject({ page: 2, pages: 2, contentType: 'image/png' });
    expect(renderKyc).toHaveBeenCalledWith({ contentType: 'application/pdf', body }, '2');
    expect(res.headers['Cache-Control']).toBe('private, no-store');
  });
  it('never renders arbitrary files as PDF or changes existing image responses', async () => {
    await expect(controller.serve(params, undefined, 'page', undefined, req(), response())).rejects.toBeInstanceOf(BadRequestException);
    store.read.mockResolvedValue({ contentType: 'image/webp', body });
    const res = response();
    await controller.serve(params, undefined, undefined, undefined, req({ range: 'bytes=2-' }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(body);
    expect(res.headers['Accept-Ranges']).toBeUndefined();
    expect(chatMediaRange('bytes=0-', 0)).toBeNull();
  });
});
