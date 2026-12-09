import { IntegrationTesterService } from './integration-tester.service';

describe('Stripe test connection diagnostic', () => {
  let settings: any, db: any, tester: IntegrationTesterService, fetchMock: jest.SpyInstance;
  beforeEach(() => {
    settings = {
      resolve: jest.fn().mockResolvedValue({ secretKey: 'sk_test_isolated_key', webhookSecret: 'whsec_isolated_endpoint' }),
      recordTest: jest.fn(),
    };
    db = { integrationLog: { create: jest.fn() } };
    tester = new IntegrationTesterService(settings, {} as any, {} as any, {} as any, db);
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ object: 'balance', livemode: false })));
  });
  afterEach(() => jest.restoreAllMocks());
  it('performs only the read-only sandbox balance call', async () => {
    await expect(tester.test('stripe_test', null, 'operator@isolated.test')).resolves.toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.stripe.com/v1/balance');
    expect(fetchMock.mock.calls[0][1].method).toBeUndefined();
    expect(db.integrationLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ success: true }) }));
  });
  it('blocks a live credential without sending it to the provider', async () => {
    settings.resolve.mockResolvedValue({ secretKey: 'sk_live_forbidden_key', webhookSecret: 'whsec_isolated_endpoint' });
    await expect(tester.test('stripe_test', null, 'operator@isolated.test')).resolves.toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('does not report a live or malformed balance as a valid test integration', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ object: 'balance', livemode: true })));
    await expect(tester.test('stripe_test', null, 'operator@isolated.test')).resolves.toMatchObject({ ok: false });
  });
  it('reports provider rejection without exposing API keys or its raw error payload', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'secret sk_test_do_not_echo' } }), { status: 401 }));
    const result = await tester.test('stripe_test', null, 'operator@isolated.test');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('HTTP 401');
    expect(result.message).not.toContain('sk_test_');
  });
});
