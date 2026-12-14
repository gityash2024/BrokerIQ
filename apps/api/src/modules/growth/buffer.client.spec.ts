import { bufferOrganizations, bufferChannels, createBufferPost, readBufferPost, removeBufferPost, bufferQuery, BufferRequestError } from './buffer.client';
const credentials = { accessToken: 'isolated-secret-token', organizationId: 'org_1' };
const channel = {
  id: 'channel_1',
  organizationId: 'org_1',
  name: 'Firm channel',
  service: 'facebook',
  type: 'page',
  isDisconnected: false,
  isLocked: false,
  isQueuePaused: false,
  allowedActions: ['scheduleUpdates'],
  metadata: null,
};
const post = {
  id: 'post_1',
  text: 'Approved caption',
  channelId: 'channel_1',
  channelService: 'facebook',
  status: 'scheduled',
  schedulingType: 'automatic',
  notificationStatus: null,
  externalLink: null,
  channel: { organizationId: 'org_1' },
};
const ok = (data: unknown) => new Response(JSON.stringify({ data }));
const transport = (...responses: Response[]) => jest.fn().mockImplementation(async () => responses.shift()!) as jest.MockedFunction<typeof fetch>;
describe('Buffer free publishing adapter', () => {
  it('uses fixed HTTPS endpoint, header authentication and variables', async () => {
    const t = transport(ok({ account: { organizations: [{ id: 'org_1', name: 'Firm' }] } }));
    expect(await bufferOrganizations(credentials.accessToken, t)).toEqual([{ id: 'org_1', name: 'Firm' }]);
    expect(t.mock.calls[0][0]).toBe('https://api.buffer.com');
    const options = t.mock.calls[0][1]!;
    expect(options).toMatchObject({ redirect: 'error', cache: 'no-store', headers: { Authorization: 'Bearer isolated-secret-token' } });
    expect(options.body).not.toContain('isolated-secret-token');
  });
  it('refuses a selected organization absent from the authorized account', async () => {
    const t = transport(ok({ account: { organizations: [{ id: 'other', name: 'Other' }] } }));
    await expect(bufferChannels(credentials, t)).rejects.toThrow(/organization/);
    expect(t).toHaveBeenCalledTimes(1);
  });
  it('projects channel availability and keeps reminder-only profiles distinct', async () => {
    const t = transport(
      ok({ account: { organizations: [{ id: 'org_1', name: 'Firm' }] } }),
      ok({
        channels: [
          channel,
          { ...channel, id: 'ig_1', service: 'instagram', type: 'profile' },
          { ...channel, id: 'fbgroup', type: 'group' },
          { ...channel, id: 'locked', isLocked: true },
        ],
      }),
    );
    expect(await bufferChannels(credentials, t)).toMatchObject([
      { automatic: true, available: true },
      { automatic: false },
      { automatic: false },
      { available: false },
    ]);
  });
  it('rejects cross-organization or duplicated channel metadata', async () => {
    for (const channels of [[{ ...channel, organizationId: 'other' }], [channel, channel]]) {
      const t = transport(ok({ account: { organizations: [{ id: 'org_1', name: 'Firm' }] } }), ok({ channels }));
      await expect(bufferChannels(credentials, t)).rejects.toThrow(/invalid channel/);
    }
  });
  it('honors disconnected and locked channels before attempting a mutation', async () => {
    const t = transport(ok({ account: { organizations: [{ id: 'org_1', name: 'Firm' }] } }), ok({ channels: [{ ...channel, isDisconnected: true }] }));
    await expect(createBufferPost(credentials, 'channel_1', 'Approved caption', [], 'facebook', t)).rejects.toMatchObject({ definite: true });
    expect(t).toHaveBeenCalledTimes(2);
  });
  it('creates one channel post using typed variables and distinguishes queued from sent', async () => {
    const t = transport(
      ok({ account: { organizations: [{ id: 'org_1', name: 'Firm' }] } }),
      ok({ channels: [channel] }),
      ok({ createPost: { __typename: 'PostActionSuccess', post } }),
    );
    const result = await createBufferPost(credentials, 'channel_1', 'Approved caption', [], 'facebook', t);
    expect(result.status).toBe('PENDING');
    const input = JSON.parse(String(t.mock.calls[2][1]!.body));
    expect(input.variables.input).toMatchObject({ text: 'Approved caption', channelId: 'channel_1', mode: 'customScheduled', schedulingType: 'automatic' });
    expect(input.query).not.toContain('Approved caption');
  });
  it('never treats a sent mobile reminder as automatically published', async () => {
    const t = transport(ok({ post: { ...post, status: 'sent', schedulingType: 'notification', notificationStatus: 'notified' } }));
    expect((await readBufferPost(credentials, 'channel_1', 'post_1', t)).status).toBe('AWAITING_CONFIRMATION');
  });
  it('checks stored post channel and organization on every status result', async () => {
    for (const changed of [{ channelId: 'other' }, { channel: { organizationId: 'other' } }]) {
      const t = transport(ok({ post: { ...post, ...changed } }));
      await expect(readBufferPost(credentials, 'channel_1', 'post_1', t)).rejects.toMatchObject({ definite: false });
    }
  });
  it('does not delete a post that has started delivery', async () => {
    const t = transport(ok({ post: { ...post, status: 'sent' } }));
    await expect(removeBufferPost(credentials, 'channel_1', 'post_1', t)).rejects.toMatchObject({ definite: true });
    expect(t).toHaveBeenCalledTimes(1);
  });
  it('confirms cancellation only for the exact returned pending post ID', async () => {
    const t = transport(ok({ post }), ok({ deletePost: { __typename: 'DeletePostSuccess', id: 'post_1' } }));
    await expect(removeBufferPost(credentials, 'channel_1', 'post_1', t)).resolves.toBeUndefined();
  });
  it('sanitizes provider errors and keeps ambiguous outcomes non-retryable', async () => {
    const t = transport(new Response('private details isolated-secret-token', { status: 500 }));
    await expect(bufferQuery(credentials.accessToken, 'mutation Example {}', {}, t)).rejects.toMatchObject({ definite: false });
    const unauthorized = transport(new Response('private details', { status: 401 }));
    await expect(bufferQuery(credentials.accessToken, 'query Example {}', {}, unauthorized)).rejects.toEqual(new BufferRequestError(true, 401));
  });
  it('limits response bytes and rejects malformed GraphQL success', async () => {
    for (const response of [
      new Response('x'.repeat(2100000)),
      ok({ createPost: null }),
      new Response(JSON.stringify({ errors: [{ message: 'secret-provider-details' }] })),
    ]) {
      const t = transport(response);
      await expect(bufferOrganizations(credentials.accessToken, t)).rejects.toThrow();
    }
  });
});
