import { Injectable } from '@nestjs/common';
import { SOCIAL_NETWORK_LABELS, type SocialNetwork, type SocialPropertyView } from '@brokeriq/shared';
import { MetricoolProviderService } from './metricool-provider.service';
import type { MetricoolPayload, MetricoolRemotePost } from './metricool.client';
import { bufferChannels, createBufferPost, readBufferPost, removeBufferPost, uploadBufferMedia, bufferAssetsReady, BufferRequestError } from './buffer.client';
export type SocialCredentials = Record<string, unknown> & { provider: 'buffer' | 'metricool' };
@Injectable()
export class SocialProviderService {
  constructor(private readonly metricool: MetricoolProviderService) {}
  private buffer(c: SocialCredentials) {
    return { accessToken: String(c.apiToken), organizationId: String(c.userId) };
  }
  async discover(c: SocialCredentials) {
    if (c.provider === 'metricool') return this.metricool.discover(c);
    return (await bufferChannels(this.buffer(c)))
      .filter((x) => x.available && x.automatic)
      .map((x) => ({ externalId: x.id, name: `${x.name} · ${SOCIAL_NETWORK_LABELS[x.network]}`, networks: [x.network] }));
  }
  async create(
    c: SocialCredentials,
    brand: string,
    p: MetricoolPayload,
    media: SocialPropertyView['media'],
    beforePost?: () => Promise<void>,
  ): Promise<MetricoolRemotePost> {
    if (c.provider === 'metricool') {
      await beforePost?.();
      return this.metricool.create(c, brand, p);
    }
    if (p.providers.length !== 1) throw new BufferRequestError(true);
    const creds = this.buffer(c),
      assets = [];
    for (const m of media) {
      const uploaded = await uploadBufferMedia(creds, m.url, m.kind);
      if (!uploaded.ready) {
        // An unfinished asset is safe to retry after explicit review; no post-create request has occurred.
        throw new BufferRequestError(true);
      }
      assets.push({ id: uploaded.id, kind: m.kind });
    }
    if (assets.length) {
      const current = await bufferAssetsReady(
        creds,
        assets.map((a) => a.id),
      );
      if (assets.some((a) => !current.some((r) => r.id === a.id && r.status === 'ready' && r.type === (a.kind === 'VIDEO' ? 'video' : 'image'))))
        throw new BufferRequestError(true);
    }
    const r = await createBufferPost(creds, brand, p.text, assets, p.providers[0].network as SocialNetwork, undefined, beforePost);
    return {
      id: r.id,
      uuid: null,
      text: r.text,
      media: p.media,
      providers: [{ network: r.network, status: r.status, ...(r.publicUrl ? { publicUrl: r.publicUrl } : {}) }],
    };
  }
  async read(c: SocialCredentials, brand: string, id: string): Promise<MetricoolRemotePost> {
    if (c.provider === 'metricool') return this.metricool.read(c, brand, id);
    const r = await readBufferPost(this.buffer(c), brand, id);
    return {
      id: r.id,
      uuid: null,
      text: r.text,
      media: [],
      providers: [{ network: r.network, status: r.status, ...(r.publicUrl ? { publicUrl: r.publicUrl } : {}) }],
    };
  }
  async find(c: SocialCredentials, brand: string, start: string, end: string) {
    // Buffer exposes no documented client idempotency/correlation key. An ambiguous CREATE stays blocked.
    return c.provider === 'metricool' ? this.metricool.find(c, brand, start, end) : [];
  }
  async remove(c: SocialCredentials, brand: string, id: string) {
    if (c.provider === 'metricool') return this.metricool.remove(c, brand, id);
    return removeBufferPost(this.buffer(c), brand, id);
  }
}
