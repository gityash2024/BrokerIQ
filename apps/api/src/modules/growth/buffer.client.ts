import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { SocialNetwork } from '@brokeriq/shared';

const identifier = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9_-]+$/);
export type BufferCredentials = { accessToken: string; organizationId: string };
export class BufferRequestError extends Error {
  constructor(
    readonly definite: boolean,
    readonly status?: number,
  ) {
    super(
      definite
        ? 'Buffer declined the request. Check connection, channel permissions and free-plan limits.'
        : 'Buffer response is uncertain. Verify provider status before retrying.',
    );
  }
}
async function responseJson(response: Response) {
  if (!response.body) throw new Error('Missing body');
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 2 * 1024 * 1024) throw new Error('Response limit');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
function token(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) throw new BadRequestException('Connect this firm’s Buffer account');
  return value;
}
/** The GraphQL document is application-owned; caller data is always a variable. No browser token use. */
export async function bufferQuery(
  accessToken: string,
  query: string,
  variables: Record<string, unknown> = {},
  transport: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const key = token(accessToken);
  try {
    const res = await transport('https://api.buffer.com', {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new BufferRequestError(res.status >= 400 && res.status < 500, res.status);
    }
    const body = z
      .object({ data: z.record(z.string(), z.unknown()).nullable().optional(), errors: z.array(z.unknown()).optional() })
      .parse(await responseJson(res));
    if (body.errors?.length || !body.data) throw new BufferRequestError(false);
    return body.data;
  } catch (e) {
    if (e instanceof BufferRequestError) throw e;
    throw new BufferRequestError(false);
  }
}
const organization = z.object({ id: identifier, name: z.string().min(1).max(160) });
export async function bufferOrganizations(accessToken: string, transport: typeof fetch = fetch) {
  const data = await bufferQuery(accessToken, 'query BrokerIQOrganizations { account { organizations { id name } } }', {}, transport);
  try {
    return z.object({ organizations: z.array(organization).max(1000) }).parse(data.account).organizations;
  } catch {
    throw new BadGatewayException('Buffer returned an invalid organization list');
  }
}
const serviceMap: Record<string, SocialNetwork> = {
  facebook: 'facebook',
  instagram: 'instagram',
  linkedin: 'linkedin',
  threads: 'threads',
  bluesky: 'bluesky',
  googlebusiness: 'gmb',
};
const channel = z.object({
  id: identifier,
  organizationId: identifier,
  name: z.string().min(1).max(160),
  service: z.string(),
  type: z.string(),
  isDisconnected: z.boolean(),
  isLocked: z.boolean(),
  isQueuePaused: z.boolean(),
  allowedActions: z.array(z.string()),
  metadata: z.object({ defaultToReminders: z.boolean().optional() }).nullable().optional(),
});
export type BufferChannel = { id: string; name: string; network: SocialNetwork; automatic: boolean; available: boolean };
export async function bufferChannels(c: BufferCredentials, transport: typeof fetch = fetch): Promise<BufferChannel[]> {
  identifier.parse(c.organizationId);
  const organizations = await bufferOrganizations(c.accessToken, transport);
  if (!organizations.some((o) => o.id === c.organizationId)) throw new BadRequestException('Choose an organization available to the connected Buffer account');
  const data = await bufferQuery(
    c.accessToken,
    `query BrokerIQChannels($organizationId: OrganizationId!) { channels(input: {organizationId:$organizationId}) { id organizationId name service type isDisconnected isLocked isQueuePaused allowedActions metadata { ... on InstagramMetadata { defaultToReminders } } } }`,
    { organizationId: c.organizationId },
    transport,
  );
  try {
    const rows = z.array(channel).max(1000).parse(data.channels);
    if (rows.some((r) => r.organizationId !== c.organizationId) || new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error();
    return rows
      .filter((r) => serviceMap[r.service])
      .map((r) => ({
        id: r.id,
        name: r.name,
        network: serviceMap[r.service],
        automatic: !(r.service === 'instagram' && r.type === 'profile') && !(r.service === 'facebook' && r.type === 'group') && !r.metadata?.defaultToReminders,
        available: !r.isDisconnected && !r.isLocked && !r.isQueuePaused && r.allowedActions.includes('scheduleUpdates'),
      }));
  } catch {
    throw new BadGatewayException('Buffer returned an invalid channel list');
  }
}
const post = z.object({
  id: identifier,
  text: z.string(),
  channelId: identifier,
  channelService: z.string(),
  status: z.string(),
  schedulingType: z.string().nullable(),
  notificationStatus: z.string().nullable(),
  externalLink: z.string().nullable(),
  channel: z.object({ organizationId: identifier }),
});
export type BufferPost = { id: string; text: string; channelId: string; network: SocialNetwork; status: string; publicUrl?: string };
const postFields = 'id text channelId channelService status schedulingType notificationStatus externalLink channel { organizationId }';
function safePost(value: unknown, c: BufferCredentials, channelId: string): BufferPost {
  try {
    const p = post.parse(value),
      network = serviceMap[p.channelService];
    if (p.channel.organizationId !== c.organizationId || p.channelId !== channelId || !network) throw new Error();
    const status =
      p.schedulingType === 'notification'
        ? 'AWAITING_CONFIRMATION'
        : ((
            { scheduled: 'PENDING', sent: 'PUBLISHED', sending: 'PUBLISHING', error: 'ERROR', draft: 'DRAFT', needs_approval: 'DRAFT' } as Record<
              string,
              string
            >
          )[p.status] ?? 'UNKNOWN');
    let publicUrl: string | undefined;
    if (p.externalLink) {
      const u = new URL(p.externalLink);
      if (u.protocol === 'https:' && !u.username && !u.password) publicUrl = u.toString();
    }
    return { id: p.id, text: p.text, channelId: p.channelId, network, status, ...(publicUrl ? { publicUrl } : {}) };
  } catch {
    throw new BufferRequestError(false);
  }
}
export async function readBufferPost(c: BufferCredentials, channelId: string, id: string, transport: typeof fetch = fetch) {
  identifier.parse(id);
  const data = await bufferQuery(c.accessToken, `query BrokerIQPost($input:PostInput!){post(input:$input){${postFields}}}`, { input: { id } }, transport);
  return safePost(data.post, c, channelId);
}
export type BufferAsset = { id: string; kind: 'PHOTO' | 'VIDEO' };
export async function createBufferPost(
  c: BufferCredentials,
  channelId: string,
  text: string,
  assets: BufferAsset[],
  network: SocialNetwork,
  transport: typeof fetch = fetch,
  beforePost?: () => Promise<void>,
) {
  const channels = await bufferChannels(c, transport),
    target = channels.find((x) => x.id === channelId);
  if (!target?.available || !target.automatic || target.network !== network) throw new BufferRequestError(true);
  const input = {
    channelId,
    text,
    schedulingType: 'automatic',
    mode: 'customScheduled',
    dueAt: new Date(Date.now() + 60000).toISOString(),
    assets: assets.map((a) => (a.kind === 'VIDEO' ? { video: { id: a.id } } : { image: { id: a.id } })),
    ...(network === 'instagram'
      ? { metadata: { instagram: { type: assets.some((a) => a.kind === 'VIDEO') ? 'reel' : 'post', shouldShareToFeed: true } } }
      : {}),
  };
  await beforePost?.();
  const data = await bufferQuery(
    c.accessToken,
    `mutation BrokerIQCreate($input:CreatePostInput!){createPost(input:$input){ __typename ... on PostActionSuccess {post{${postFields}}} ... on MutationError{message}}}`,
    { input },
    transport,
  );
  const result = data.createPost as Record<string, unknown> | undefined;
  if (result?.__typename !== 'PostActionSuccess') {
    if (typeof result?.message === 'string') throw new BufferRequestError(true);
    throw new BufferRequestError(false);
  }
  return safePost(result.post, c, channelId);
}
/** Only delete a known local post's pending provider queue entry, never an unrelated or sent post. */
export async function removeBufferPost(c: BufferCredentials, channelId: string, id: string, transport: typeof fetch = fetch) {
  const p = await readBufferPost(c, channelId, id, transport);
  if (p.status !== 'PENDING') throw new BufferRequestError(true);
  const data = await bufferQuery(
    c.accessToken,
    'mutation BrokerIQCancel($input:DeletePostInput!){deletePost(input:$input){__typename ... on DeletePostSuccess{id} ... on MutationError{message}}}',
    { input: { id } },
    transport,
  );
  const result = data.deletePost as Record<string, unknown> | undefined;
  if (result?.__typename !== 'DeletePostSuccess' || result.id !== id) throw new BufferRequestError(false);
}
/** Upload only server-projected, current public property media. No arbitrary user URL is accepted. */
export async function uploadBufferMedia(c: BufferCredentials, url: string, kind: 'PHOTO' | 'VIDEO', transport: typeof fetch = fetch) {
  const key = token(c.accessToken);
  try {
    const res = await transport('https://uploads.buffer.com/uploads/url', {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(40000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'wait=30' },
      body: JSON.stringify({ url, metadata: { name: kind === 'VIDEO' ? 'property.mp4' : 'property.webp', organizationId: c.organizationId } }),
    });
    if (!res.ok) throw new BufferRequestError(true, res.status);
    const value = z.object({ id: identifier, status: z.string() }).parse(await responseJson(res));
    return { id: value.id, ready: value.status === 'ready', failed: value.status === 'failed' };
  } catch (e) {
    if (e instanceof BufferRequestError) throw e;
    throw new BufferRequestError(false);
  }
}
export async function bufferAssetsReady(c: BufferCredentials, ids: string[], transport: typeof fetch = fetch) {
  const data = await bufferQuery(
    c.accessToken,
    'query BrokerIQAssets($input:AssetsInput!){assets(input:$input){edges{node{id status type}}}}',
    { input: { organizationId: c.organizationId, ids } },
    transport,
  );
  return z
    .object({ edges: z.array(z.object({ node: z.object({ id: identifier, status: z.string(), type: z.string() }) })) })
    .parse(data.assets)
    .edges.map((e) => e.node);
}
