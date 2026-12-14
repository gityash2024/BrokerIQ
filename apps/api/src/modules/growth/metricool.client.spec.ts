import { BadGatewayException, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { discoverMetricoolBrands } from './metricool.client';

const credentials = { apiToken: 'isolated-provider-token', userId: '123' };
const transport = (response: Response) => jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValue(response);

describe('Read-only firm Metricool brand discovery', () => {
  it('uses only a fixed HTTPS origin, header secret and current account ID; returns minimal brand metadata', async () => {
    const http = transport(new Response(JSON.stringify([{ id: 91, label: 'QA firm', hash: 'private-provider-metadata', ownerUsername: 'private-owner' }])));
    await expect(discoverMetricoolBrands(credentials, http)).resolves.toEqual([{ externalId: '91', name: 'QA firm' }]);
    const [url, options] = http.mock.calls[0];
    expect(String(url)).toBe('https://app.metricool.com/api/admin/simpleProfiles?userId=123');
    expect(String(url)).not.toContain(credentials.apiToken);
    expect(options).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store', headers: { 'X-Mc-Auth': credentials.apiToken } });
    expect(options?.body).toBeUndefined();
  });
  it('does not send a request with missing/invalid firm identity or header injection', async () => {
    const http = transport(new Response('[]'));
    for (const input of [{}, { ...credentials, userId: '../other' }, { ...credentials, apiToken: 'token\r\ninjected' }])
      await expect(discoverMetricoolBrands(input, http)).rejects.toBeInstanceOf(BadRequestException);
    expect(http).not.toHaveBeenCalled();
  });
  it('returns an empty real account as empty and removes deleted/demo brands', async () => {
    await expect(discoverMetricoolBrands(credentials, transport(new Response('[]')))).resolves.toEqual([]);
    await expect(
      discoverMetricoolBrands(
        credentials,
        transport(
          new Response(
            JSON.stringify([
              { id: 1, label: 'Deleted', deleted: true },
              { id: 2, label: 'Demo', isDemo: true },
            ]),
          ),
        ),
      ),
    ).resolves.toEqual([]);
  });
  it.each([401, 403])('does not disclose provider error bodies or tokens on HTTP%s', async (status) => {
    const http = transport(new Response('private-body-' + credentials.apiToken, { status }));
    await expect(discoverMetricoolBrands(credentials, http)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(discoverMetricoolBrands(credentials, http)).rejects.not.toThrow(credentials.apiToken);
  });
  it.each(['{}', '[{"id":-1,"label":"invalid"}]', '[{"id":1,"label":"same"},{"id":1,"label":"duplicate"}]', '[{"id":1}]', 'x'.repeat(1024 * 1024 + 1)])(
    'rejects invalid or oversized brand metadata without returning partial brands',
    async (body) => {
      await expect(discoverMetricoolBrands(credentials, transport(new Response(body)))).rejects.toBeInstanceOf(BadGatewayException);
    },
  );
  it('sanitizes transport failures and does not retry any provider request', async () => {
    const http = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockRejectedValue(new Error('private-transport-' + credentials.apiToken));
    await expect(discoverMetricoolBrands(credentials, http)).rejects.not.toThrow(credentials.apiToken);
    expect(http).toHaveBeenCalledTimes(1);
  });
});
