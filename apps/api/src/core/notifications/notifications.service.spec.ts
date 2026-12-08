import { NotificationsService } from './notifications.service';

describe('Mobile notification delivery boundaries', () => {
  const token = (value: string) => ({ userId: 'recipient', token: value, platform: 'android' });
  let db: any;
  let service: NotificationsService;
  let send: jest.SpyInstance;
  beforeEach(() => {
    db = { pushToken: { findMany: jest.fn(), deleteMany: jest.fn() } };
    service = new NotificationsService(db, {} as any, { resolve: async () => null } as any, {} as any);
    send = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => jest.restoreAllMocks());
  const response = (data: unknown) => ({ ok: true, json: async () => ({ data }) }) as Response;

  it('fails a required mobile delivery without a device token and makes no provider request', async () => {
    db.pushToken.findMany.mockResolvedValue([]);
    await expect(service.push(['recipient'], 'Title', '', {}, {}, true, true)).rejects.toThrow('No registered mobile push token');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends once per device and keeps notification identity separate from untrusted custom data', async () => {
    db.pushToken.findMany.mockResolvedValue([token('ExpoPushToken[one]'), token('ExpoPushToken[one]')]);
    send.mockResolvedValue(response([{ status: 'ok', id: 'ticket' }]));
    await service.push(
      ['recipient'],
      'Title',
      'Body',
      { notificationId: 'wrong', recipientUserId: 'wrong' },
      {
        recipient: { notificationId: 'durable-id', recipientUserId: 'recipient' },
      },
      true,
      true,
    );
    const messages = JSON.parse(send.mock.calls[0][1].body);
    expect(messages).toHaveLength(1);
    expect(messages[0].data).toMatchObject({ notificationId: 'durable-id', recipientUserId: 'recipient' });
  });

  it('removes expired device tokens and fails when no active device accepted the required delivery', async () => {
    db.pushToken.findMany.mockResolvedValue([token('ExpoPushToken[expired]')]);
    send.mockResolvedValue(response([{ status: 'error', details: { error: 'DeviceNotRegistered' } }]));
    await expect(service.push(['recipient'], 'Title', '', {}, {}, true, true)).rejects.toThrow('No active mobile push token');
    expect(db.pushToken.deleteMany).toHaveBeenCalledWith({ where: { token: { in: ['ExpoPushToken[expired]'] } } });
  });

  it('does not report partial provider acceptance as a complete reminder delivery', async () => {
    db.pushToken.findMany.mockResolvedValue([token('ExpoPushToken[one]'), token('ExpoPushToken[two]')]);
    send.mockResolvedValue(response([{ status: 'ok' }, { status: 'error', details: { error: 'MessageRateExceeded' } }]));
    await expect(service.push(['recipient'], 'Title', '', {}, {}, true, true)).rejects.toThrow('did not accept every valid token');
  });

  it('fails closed for an empty success response rather than losing the reminder silently', async () => {
    db.pushToken.findMany.mockResolvedValue([token('ExpoPushToken[one]')]);
    send.mockResolvedValue(response([]));
    await expect(service.push(['recipient'], 'Title', '', {}, {}, true, true)).rejects.toThrow('did not accept every valid token');
  });

  it('does not automatically resend after a provider timeout that could have accepted the request', async () => {
    db.pushToken.findMany.mockResolvedValue([token('ExpoPushToken[one]')]);
    send.mockRejectedValue(new Error('Provider timeout'));
    await expect(service.push(['recipient'], 'Title', '', {}, {}, true, true)).rejects.toThrow('Provider timeout');
    expect(send).toHaveBeenCalledTimes(1);
    expect(db.pushToken.deleteMany).not.toHaveBeenCalled();
  });
});
