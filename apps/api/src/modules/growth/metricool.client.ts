import { BadGatewayException, BadRequestException, UnauthorizedException } from '@nestjs/common';

export type MetricoolBrand = { externalId: string; name: string };

/** Read-only discovery. Inputs come only from the current firm's encrypted Settings. */
export async function discoverMetricoolBrands(credentials: Record<string, unknown>, transport: typeof fetch = fetch): Promise<MetricoolBrand[]> {
  const { apiToken, userId } = credentials;
  if (typeof apiToken !== 'string' || !apiToken.trim() || /[\r\n]/.test(apiToken) || typeof userId !== 'string' || !/^[1-9]\d*$/.test(userId))
    throw new BadRequestException('Save the firm Metricool API token and numeric account user ID');
  const url = new URL('https://app.metricool.com/api/admin/simpleProfiles');
  url.searchParams.set('userId', userId);
  let response: Response;
  try {
    response = await transport(url, {
      method: 'GET',
      headers: { 'X-Mc-Auth': apiToken, Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BadGatewayException('Metricool brand discovery is unavailable; no publishing request was made');
  }
  if (response.status === 401 || response.status === 403) throw new UnauthorizedException('Check this firm’s Metricool API access and account credentials');
  if (!response.ok || !response.body) throw new BadGatewayException('Metricool brand discovery returned an unavailable response');
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 1024 * 1024) throw new Error('Response limit');
      chunks.push(value);
    }
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!Array.isArray(data) || data.length > 1000) throw new Error('Invalid brand list');
    const ids = new Set<string>(),
      brands: MetricoolBrand[] = [];
    for (const item of data) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid brand');
      const row = item as Record<string, unknown>;
      if (row.deleted === true || row.isDemo === true) continue;
      if (!Number.isSafeInteger(row.id) || Number(row.id) <= 0) throw new Error('Invalid brand ID');
      const id = String(row.id),
        name = typeof row.label === 'string' && row.label.trim() ? row.label.trim() : typeof row.title === 'string' ? row.title.trim() : '';
      if (!name || name.length > 160 || ids.has(id)) throw new Error('Invalid brand identity');
      ids.add(id);
      brands.push({ externalId: id, name });
    }
    return brands;
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new BadGatewayException('Metricool returned an invalid brand list; reconnect before selecting a brand');
  } finally {
    reader.releaseLock();
  }
}
