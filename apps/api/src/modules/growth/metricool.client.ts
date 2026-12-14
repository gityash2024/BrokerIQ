import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { socialNetworks, type SocialNetwork } from '@brokeriq/shared';

export type MetricoolBrand = { externalId: string; name: string; networks: SocialNetwork[] };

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
  if (response.status === 401 || response.status === 403) throw new BadRequestException('Check this firm’s Metricool API access and account credentials');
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
      const keys: Record<SocialNetwork, string> = {
        facebook: 'facebook',
        instagram: 'instagram',
        linkedin: 'linkedinCompany',
        threads: 'threads',
        bluesky: 'bluesky',
        gmb: 'gmb',
      };
      brands.push({ externalId: id, name, networks: socialNetworks.filter((n) => typeof row[keys[n]] === 'string' && String(row[keys[n]]).trim().length > 0) });
    }
    return brands;
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new BadGatewayException('Metricool returned an invalid brand list; reconnect before selecting a brand');
  } finally {
    reader.releaseLock();
  }
}

export class MetricoolRequestError extends Error {
  constructor(
    readonly definite: boolean,
    readonly httpStatus?: number,
  ) {
    super(
      definite
        ? 'Metricool declined this request; review the connection and post requirements'
        : 'Metricool response is uncertain; check provider status before retrying',
    );
  }
}
export type MetricoolRemotePost = {
  id: string;
  uuid: string | null;
  text: string;
  media: string[];
  providers: { network: string; status: string; publicUrl?: string }[];
};
export type MetricoolPayload = {
  uuid: string;
  text: string;
  media: string[];
  publicationDate: { dateTime: string; timezone: string };
  providers: { network: string }[];
  autoPublish: true;
  saveExternalMediaFiles: true;
  draft: false;
  facebookData?: { type: string };
  instagramData?: { type: string };
};
function remotePost(value: unknown, brandId: string): MetricoolRemotePost {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid provider post');
  const v = value as Record<string, unknown>;
  if (!Number.isSafeInteger(v.id) || Number(v.id) < 1 || typeof v.text !== 'string' || !Array.isArray(v.providers) || !v.providers.length)
    throw new Error('Invalid provider identity');
  if (v.targetBrandId != null && String(v.targetBrandId) !== brandId) throw new Error('Brand mismatch');
  const statuses = ['PUBLISHED', 'PUBLISHING', 'PENDING', 'AWAITING_CONFIRMATION', 'ERROR', 'DRAFT'];
  const providers = v.providers.map((row: unknown) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid provider status');
    const p = row as Record<string, unknown>;
    if (typeof p.network !== 'string') throw new Error('Missing network');
    let publicUrl: string | undefined;
    if (typeof p.publicUrl === 'string') {
      try {
        const u = new URL(p.publicUrl);
        if (u.protocol === 'https:' && !u.username && !u.password) publicUrl = u.toString();
      } catch {
        /* Invalid provider links are not returned. */
      }
    }
    return { network: p.network, status: statuses.includes(String(p.status)) ? String(p.status) : 'UNKNOWN', ...(publicUrl ? { publicUrl } : {}) };
  });
  return {
    id: String(v.id),
    uuid: typeof v.uuid === 'string' ? v.uuid : null,
    text: v.text,
    media: Array.isArray(v.media) && v.media.every((x) => typeof x === 'string') ? v.media : [],
    providers,
  };
}
async function schedulerCall(
  credentials: Record<string, unknown>,
  brandId: string,
  method: 'GET' | 'POST' | 'DELETE',
  suffix: string,
  body?: MetricoolPayload,
  query?: Record<string, string>,
  transport: typeof fetch = fetch,
): Promise<unknown> {
  if (
    typeof credentials.apiToken !== 'string' ||
    !credentials.apiToken ||
    /[\r\n]/.test(credentials.apiToken) ||
    !/^[1-9]\d*$/.test(String(credentials.userId)) ||
    !/^[1-9]\d*$/.test(brandId) ||
    !/^(?:\/[1-9]\d*)?$/.test(suffix)
  )
    throw new BadRequestException('Current firm account and verified brand are required');
  const url = new URL('https://app.metricool.com/api/v2/scheduler/posts' + suffix);
  url.searchParams.set('userId', String(credentials.userId));
  url.searchParams.set('blogId', brandId);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  try {
    const res = await transport(url, {
      method,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: { 'X-Mc-Auth': credentials.apiToken, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new MetricoolRequestError(res.status >= 400 && res.status < 500, res.status);
    }
    if (method === 'DELETE') {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    if (!res.body) throw new Error('Missing body');
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 2 * 1024 * 1024) throw new Error('Limit');
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  } catch (e) {
    if (e instanceof MetricoolRequestError) throw e;
    throw new MetricoolRequestError(false);
  }
}
export async function createMetricoolPost(credentials: Record<string, unknown>, brandId: string, payload: MetricoolPayload, transport: typeof fetch = fetch) {
  const value = await schedulerCall(credentials, brandId, 'POST', '', payload, undefined, transport);
  try {
    const raw = value as { data: unknown };
    return remotePost(raw.data, brandId);
  } catch {
    throw new MetricoolRequestError(false);
  }
}
export async function readMetricoolPost(credentials: Record<string, unknown>, brandId: string, id: string, transport: typeof fetch = fetch) {
  const value = await schedulerCall(credentials, brandId, 'GET', '/' + id, undefined, undefined, transport);
  try {
    return remotePost((value as { data: unknown }).data, brandId);
  } catch {
    throw new MetricoolRequestError(false);
  }
}
export async function findMetricoolPosts(credentials: Record<string, unknown>, brandId: string, start: string, end: string, transport: typeof fetch = fetch) {
  const value = await schedulerCall(credentials, brandId, 'GET', '', undefined, { start, end, timezone: 'UTC' }, transport);
  try {
    const data = (value as { data: unknown }).data;
    if (!Array.isArray(data) || data.length > 1000) throw new Error();
    return data.map((v) => remotePost(v, brandId));
  } catch {
    throw new MetricoolRequestError(false);
  }
}
export async function removeMetricoolPost(credentials: Record<string, unknown>, brandId: string, id: string, transport: typeof fetch = fetch) {
  await schedulerCall(credentials, brandId, 'DELETE', '/' + id, undefined, undefined, transport);
}
