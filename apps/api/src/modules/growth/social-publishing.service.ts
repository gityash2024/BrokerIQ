import { BadRequestException, HttpException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { Prisma, type SocialBrand, type SocialPublication } from '@prisma/client';
import { hasDelegatedAccess, socialProviderState, type SocialDraftInput, type SocialGrantInput, type SocialPropertyView } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../core/settings/settings.service';
import { JobsService } from '../../core/jobs/jobs.service';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { SocialActorService } from './social-actor.service';
import { SocialSourceService, socialHash } from './social-source.service';
import { SocialProviderService, type SocialCredentials } from './social-provider.service';
import { BufferConnectionService } from './buffer-connection.service';
import { BufferRequestError } from './buffer.client';
import { MetricoolRequestError, type MetricoolRemotePost, type MetricoolPayload } from './metricool.client';

type User = Pick<RequestUser, 'id' | 'orgId'>;
type Actor = Awaited<ReturnType<SocialActorService['current']>>;
const editable = ['DRAFT', 'REVIEW', 'APPROVED', 'FAILED', 'NEEDS_REVIEW'];
const terminal = ['PUBLISHED', 'FAILED', 'CANCELLED'];
const mediaOf = (p: SocialPublication) => p.mediaSnapshot as SocialPropertyView['media'];
/** Every mutating path shares the firm's DB lock, including queue claims and provider calls. */
@Injectable()
export class SocialPublishingService implements OnModuleInit {
  constructor(
    private readonly db: PrismaService,
    private readonly actors: SocialActorService,
    private readonly settings: SettingsService,
    private readonly sources: SocialSourceService,
    private readonly provider: SocialProviderService,
    private readonly jobs: JobsService,
    private readonly buffer: BufferConnectionService,
  ) {}
  onModuleInit() {
    this.jobs.register('social.publish', (p) => this.dispatch(String(p.publicationId), Number(p.revision)));
    this.jobs.register('social.status', async (p) => {
      const row = await this.db.socialPublication.findUnique({ where: { id: String(p.publicationId) } });
      if (row && !terminal.includes(row.status)) {
        const result = await this.refresh({ id: row.publishedById ?? row.createdById, orgId: row.organizationId }, row.id, row.revision);
        if (!terminal.includes(result.status)) await this.poll(row.id, row.revision, Math.min(10, Math.max(0, Number(p.round) || 0)));
      }
    });
  }
  private locked<T>(orgId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`social:${orgId}`}))`;
        return fn(tx);
      },
      { timeout: 45000, maxWait: 10000 },
    );
  }
  private async credentials(orgId: string, provider = 'metricool'): Promise<SocialCredentials> {
    if (provider === 'buffer') {
      const c = await this.buffer.credentials(orgId);
      return { provider: 'buffer', apiToken: c.accessToken, userId: c.organizationId, connectionId: c.connectionId };
    }
    const c = await this.settings.resolveOrganizationOnly('metricool', orgId);
    if (!c) throw new IntegrationNotConfiguredException('metricool');
    return { ...c, provider: 'metricool' };
  }
  private fingerprint(c: Record<string, unknown>) {
    return createHmac('sha256', Buffer.from(env().ENCRYPTION_MASTER_KEY, 'hex'))
      .update(JSON.stringify([c.provider, c.userId, c.provider === 'buffer' ? c.connectionId : c.apiToken]))
      .digest('hex');
  }
  private async checkedCredentials(b: SocialBrand) {
    const c = await this.credentials(b.organizationId, b.provider);
    if (!b.enabled || b.accountId !== String(c.userId) || b.credentialHash !== this.fingerprint(c))
      throw new ConflictException('Reconnect this firm’s Metricool brands before publishing');
    return c;
  }
  private async authority(a: Actor, b: SocialBrand, networks: readonly string[], action: 'view' | 'approve' | 'publish' = 'view') {
    if (b.organizationId !== a.orgId || !b.enabled || networks.some((n) => !b.networks.includes(n)))
      throw new ForbiddenException('This brand or channel is not available in your firm');
    if (this.actors.fullAdmin(a, action)) return true;
    const g = await this.db.socialBrandGrant.findUnique({ where: { brandId_userId: { brandId: b.id, userId: a.id } } });
    if (g && (!g.enabled || g.organizationId !== a.orgId || networks.some((n) => !g.networks.includes(n))))
      throw new ForbiddenException('Current brand/channel permission is required');
    if (action === 'view') return true;
    if (!g || (action === 'approve' ? !g.canApprove : !g.canPublish)) throw new ForbiddenException('A firm Admin must delegate this brand action');
    return true;
  }
  async brands(user: User) {
    const a = await this.actors.current(user);
    const rows = await this.db.socialBrand.findMany({
      where: { organizationId: a.orgId },
      include: { grants: { where: { userId: a.id } } },
      orderBy: { name: 'asc' },
    });
    return {
      canManage: this.actors.fullAdmin(a, 'sync'),
      configured: !!(await this.buffer.status(user)).connected,
      settingsPath: '/broker/social',
      brands: rows
        .filter((b) => this.actors.fullAdmin(a, 'sync') || (b.enabled && (!b.grants[0] || b.grants[0].enabled)))
        .map((b) => {
          const g = b.grants[0];
          return {
            id: b.id,
            provider: b.provider,
            name: b.name,
            networks: b.networks.filter((n) => !g || g.networks.includes(n)),
            revision: b.revision,
            enabled: b.enabled,
            verifiedAt: b.verifiedAt.toISOString(),
            canManage: this.actors.fullAdmin(a, 'assign'),
            canApprove: this.actors.fullAdmin(a, 'approve') || !!g?.canApprove,
            canPublish: this.actors.fullAdmin(a, 'publish') || !!g?.canPublish,
          };
        }),
    };
  }
  async discover(user: User, provider: 'buffer' | 'metricool' = 'buffer') {
    const a = await this.actors.current(user, 'sync');
    if (!this.actors.fullAdmin(a, 'sync')) throw new ForbiddenException('Only a firm Admin can verify social channels');
    const c = await this.credentials(a.orgId, provider),
      hash = this.fingerprint(c),
      brands = await this.provider.discover(c);
    await this.locked(a.orgId, async (tx) => {
      await this.actors.current(user, 'sync');
      if (this.fingerprint(await this.credentials(a.orgId, provider)) !== hash) throw new ConflictException('Connection changed; verify again');
      const current = await tx.socialBrand.findMany({ where: { organizationId: a.orgId, provider } });
      for (const b of current) {
        if (b.accountId !== String(c.userId) || !brands.some((x) => x.externalId === b.externalId))
          await tx.socialBrand.update({ where: { id: b.id }, data: { enabled: false, revision: { increment: 1 } } });
      }
      for (const b of brands) {
        const old = current.find((x) => x.accountId === String(c.userId) && x.externalId === b.externalId),
          changed = !old || !old.enabled || old.credentialHash !== hash || old.name !== b.name || socialHash(old.networks) !== socialHash(b.networks);
        await tx.socialBrand.upsert({
          where: { organizationId_provider_accountId_externalId: { organizationId: a.orgId, provider, accountId: String(c.userId), externalId: b.externalId } },
          create: {
            organizationId: a.orgId,
            provider,
            accountId: String(c.userId),
            externalId: b.externalId,
            credentialHash: hash,
            name: b.name,
            networks: b.networks,
          },
          update: {
            credentialHash: hash,
            name: b.name,
            networks: b.networks,
            enabled: true,
            verifiedAt: new Date(),
            ...(changed ? { revision: { increment: 1 } } : {}),
          },
        });
      }
      await this.audit(tx, a, 'social.brands.verify', a.orgId, { count: brands.length });
    });
    return this.brands(user);
  }
  async setBrand(user: User, id: string, expectedRevision: number, enabled: boolean) {
    const a = await this.actors.current(user, 'assign');
    if (!this.actors.fullAdmin(a, 'assign')) throw new ForbiddenException();
    await this.locked(a.orgId, async (tx) => {
      const b = await tx.socialBrand.findFirst({ where: { id, organizationId: a.orgId, revision: expectedRevision } });
      if (!b) throw new ConflictException('Brand changed; reload');
      if (enabled) await this.checkedCredentials({ ...b, enabled: true });
      await tx.socialBrand.update({ where: { id }, data: { enabled, revision: { increment: 1 } } });
      await this.audit(tx, a, 'social.brand.update', id, { enabled });
    });
    return this.brands(user);
  }
  async grants(user: User, id: string) {
    const a = await this.actors.current(user, 'assign');
    if (!this.actors.fullAdmin(a, 'assign')) throw new ForbiddenException();
    if (!(await this.db.socialBrand.findFirst({ where: { id, organizationId: a.orgId } }))) throw new NotFoundException();
    return {
      members: await this.db.user.findMany({
        where: { organizationId: a.orgId, status: 'ACTIVE', deletedAt: null, role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] } },
        select: { id: true, name: true, role: true },
      }),
      grants: await this.db.socialBrandGrant.findMany({
        where: { brandId: id, organizationId: a.orgId },
        select: { userId: true, networks: true, canApprove: true, canPublish: true, enabled: true },
      }),
    };
  }
  async grant(user: User, id: string, input: SocialGrantInput) {
    const a = await this.actors.current(user, 'assign');
    if (!this.actors.fullAdmin(a, 'assign')) throw new ForbiddenException();
    await this.locked(a.orgId, async (tx) => {
      const b = await tx.socialBrand.findFirst({ where: { id, organizationId: a.orgId, revision: input.expectedBrandRevision } });
      if (!b) throw new ConflictException('Brand changed; reload');
      const target = await this.actors.current({ id: input.userId, orgId: a.orgId });
      if (input.networks.some((n) => !b.networks.includes(n))) throw new BadRequestException('Select connected brand channels');
      await tx.socialBrandGrant.upsert({
        where: { brandId_userId: { brandId: id, userId: target.id } },
        create: {
          organizationId: a.orgId,
          brandId: id,
          userId: target.id,
          networks: input.networks,
          canApprove: input.canApprove,
          canPublish: input.canPublish,
          enabled: input.enabled,
        },
        update: { networks: input.networks, canApprove: input.canApprove, canPublish: input.canPublish, enabled: input.enabled },
      });
      await tx.socialBrand.update({ where: { id }, data: { revision: { increment: 1 } } });
      await this.audit(tx, a, 'social.brand.delegate', id, {
        userId: target.id,
        networks: input.networks,
        canApprove: input.canApprove,
        canPublish: input.canPublish,
        enabled: input.enabled,
      });
    });
    return this.grants(user, id);
  }
  async properties(user: User, q: string) {
    const a = await this.actors.current(user, 'create');
    return this.sources.list(a.orgId, q);
  }
  async property(user: User, id: string) {
    const a = await this.actors.current(user, 'create');
    return this.sources.get(a.orgId, id);
  }
  private approvalHash(
    p: Pick<
      SocialPublication,
      'title' | 'text' | 'networks' | 'mediaIds' | 'mediaSnapshot' | 'sourceHash' | 'brandRevision' | 'scheduledAt' | 'timezone' | 'revision'
    >,
  ) {
    return socialHash({
      title: p.title,
      text: p.text,
      networks: p.networks,
      mediaIds: p.mediaIds,
      media: p.mediaSnapshot,
      source: p.sourceHash,
      brand: p.brandRevision,
      schedule: p.scheduledAt?.toISOString() ?? null,
      timezone: p.timezone,
      revision: p.revision,
    });
  }
  private validate(input: SocialDraftInput, source: SocialPropertyView) {
    const media = input.mediaIds.map((id) => {
      const m = source.media.find((m) => m.id === id);
      if (!m) throw new BadRequestException('Selected media is no longer available');
      return m;
    });
    if (!input.text && !media.length) throw new BadRequestException('Add a caption or approved property media');
    const videos = media.filter((m) => m.kind === 'VIDEO');
    if (videos.length && (media.length !== 1 || input.networks.some((n) => !['facebook', 'instagram', 'linkedin'].includes(n))))
      throw new BadRequestException('Use one video with Facebook, Instagram or LinkedIn');
    if (input.networks.includes('instagram') && !media.length) throw new BadRequestException('Instagram needs a photo or video');
    if (input.scheduledAt && new Date(input.scheduledAt).getTime() < Date.now() + 60000)
      throw new BadRequestException('Choose a schedule at least one minute ahead');
    return media;
  }
  async save(user: User, input: SocialDraftInput, id?: string) {
    const a = await this.actors.current(user, id ? 'edit' : 'create');
    const created = await this.locked(a.orgId, async (tx) => {
      const hash = socialHash(input);
      if (!id) {
        const old = await tx.socialPublication.findUnique({
          where: { organizationId_createdById_clientMutationId: { organizationId: a.orgId, createdById: a.id, clientMutationId: input.clientMutationId } },
        });
        if (old) {
          if (old.mutationHash !== hash) throw new ConflictException('This save key was already used for different content');
          return old.id;
        }
      }
      const b = await tx.socialBrand.findFirst({ where: { id: input.brandId, organizationId: a.orgId, enabled: true } });
      if (!b) throw new NotFoundException('Choose a verified firm brand');
      await this.authority(a, b, input.networks);
      await this.checkedCredentials(b);
      const source = await this.sources.get(a.orgId, input.listingId),
        media = this.validate(input, source);
      const data = {
        brandId: b.id,
        listingId: source.id,
        title: input.title,
        text: input.text,
        networks: input.networks,
        mediaIds: input.mediaIds,
        mediaSnapshot: media as Prisma.InputJsonValue,
        sourceHash: source.sourceHash,
        brandRevision: b.revision,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        timezone: input.timezone,
      };
      if (id) {
        const old = await this.scoped(tx, a, id);
        this.expect(old, input.expectedRevision);
        if (old.createdById !== a.id && !this.actors.fullAdmin(a, 'edit')) throw new ForbiddenException('Only the creator or firm Admin can edit this draft');
        if (
          !editable.includes(old.status) ||
          old.remoteId ||
          (await tx.socialPublishAttempt.count({ where: { publicationId: id, state: { in: ['STARTED', 'UNKNOWN', 'ACCEPTED'] } } }))
        )
          throw new ConflictException('Reconcile or cancel provider work before creating another revision');
        await tx.socialPublication.update({
          where: { id },
          data: { ...data, status: 'DRAFT', revision: { increment: 1 }, approvedById: null, approvedAt: null, approvedHash: null, lastError: null },
        });
      } else {
        id = (
          await tx.socialPublication.create({
            data: { ...data, organizationId: a.orgId, createdById: a.id, clientMutationId: input.clientMutationId, mutationHash: hash },
          })
        ).id;
      }
      await this.audit(tx, a, 'social.draft.save', id, { networks: input.networks });
      return id;
    });
    return this.get(user, created);
  }
  private async scoped(tx: Prisma.TransactionClient, a: Actor, id: string) {
    const p = await tx.socialPublication.findFirst({ where: { id, organizationId: a.orgId }, include: { brand: true } });
    if (!p) throw new NotFoundException();
    if (p.brand.enabled) await this.authority(a, p.brand, p.networks);
    else if (!this.actors.fullAdmin(a, 'view') && p.createdById !== a.id) throw new NotFoundException();
    if (p.createdById !== a.id && !this.actors.fullAdmin(a, 'view')) {
      const canReview = await this.authority(a, p.brand, p.networks, 'approve').catch(() => false),
        canPublish = await this.authority(a, p.brand, p.networks, 'publish').catch(() => false);
      if (!canReview && !canPublish) throw new NotFoundException();
    }
    return p;
  }
  private expect(p: SocialPublication, r?: number) {
    if (r !== p.revision) throw new ConflictException('This post changed; reload before continuing');
  }
  async list(user: User) {
    const a = await this.actors.current(user);
    const rows = await this.db.socialPublication.findMany({ where: { organizationId: a.orgId }, orderBy: { updatedAt: 'desc' }, take: 100 });
    const visible = [];
    for (const p of rows) {
      try {
        visible.push(await this.get(user, p.id));
      } catch (e) {
        if (!(e instanceof ForbiddenException || e instanceof NotFoundException)) throw e;
      }
    }
    return visible;
  }
  async get(user: User, id: string) {
    const a = await this.actors.current(user),
      p = await this.scoped(this.db, a, id),
      listing = await this.db.listing.findFirst({ where: { id: p.listingId, organizationId: a.orgId }, select: { id: true, title: true, propertyCode: true } }),
      attempts = await this.db.socialPublishAttempt.findMany({
        where: { publicationId: id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, operation: true, state: true, createdAt: true, error: true },
      });
    return {
      id: p.id,
      title: p.title,
      text: p.text,
      networks: p.networks,
      mediaIds: p.mediaIds,
      media: mediaOf(p),
      status: p.status,
      revision: p.revision,
      scheduledAt: p.scheduledAt,
      timezone: p.timezone,
      brand: { id: p.brand.id, name: p.brand.name, provider: p.brand.provider },
      listing,
      createdById: p.createdById,
      approvedById: p.approvedById,
      approvedAt: p.approvedAt,
      updatedAt: p.updatedAt,
      lastError: p.lastError,
      remoteId: p.remoteId,
      providerStatuses: p.providerStatuses ?? [],
      canEdit:
        p.brand.enabled &&
        editable.includes(p.status) &&
        !p.remoteId &&
        (p.createdById === a.id || this.actors.fullAdmin(a, 'edit')) &&
        hasDelegatedAccess(a, 'social_autopost', 'edit'),
      canApprove: await this.authority(a, p.brand, p.networks, 'approve').catch(() => false),
      canPublish: await this.authority(a, p.brand, p.networks, 'publish').catch(() => false),
      attempts,
    };
  }
  async transition(user: User, id: string, revision: number, action: 'submit' | 'approve' | 'queue' | 'cancel') {
    const a = await this.actors.current(user, action === 'submit' ? 'edit' : 'view');
    if (action === 'cancel') return this.cancel(user, id, revision);
    await this.locked(a.orgId, async (tx) => {
      const p = await this.scoped(tx, a, id);
      this.expect(p, revision);
      const source = await this.sources.get(a.orgId, p.listingId);
      if (p.sourceHash !== source.sourceHash || p.brandRevision !== p.brand.revision)
        throw new ConflictException('Property or brand changed; edit and review this draft again');
      await this.checkedCredentials(p.brand);
      if (action === 'submit') {
        if (p.createdById !== a.id && !this.actors.fullAdmin(a, 'edit')) throw new ForbiddenException();
        if (p.status !== 'DRAFT') throw new ConflictException('Only a draft can be submitted');
        await tx.socialPublication.update({ where: { id }, data: { status: 'REVIEW', submittedAt: new Date() } });
      } else if (action === 'approve') {
        await this.authority(a, p.brand, p.networks, 'approve');
        if (p.status !== 'REVIEW') throw new ConflictException('Submit the current draft for review first');
        await tx.socialPublication.update({
          where: { id },
          data: { status: 'APPROVED', approvedById: a.id, approvedAt: new Date(), approvedHash: this.approvalHash(p) },
        });
      } else {
        await this.authority(a, p.brand, p.networks, 'publish');
        if (p.status !== 'APPROVED') throw new ConflictException('Approve this exact revision first');
        await this.publicationAuthority(p);
        await tx.socialPublication.update({ where: { id }, data: { status: 'QUEUED', publishedById: a.id, lastError: null } });
        await tx.job.createMany({
          data: [
            {
              type: 'social.publish',
              payload: { publicationId: id, revision },
              key: `social.publish:${id}:${revision}`,
              maxAttempts: 1,
              runAt: p.scheduledAt ?? new Date(),
            },
          ],
          skipDuplicates: true,
        });
      }
      await this.audit(tx, a, `social.${action}`, id, { revision });
    });
    return this.get(user, id);
  }
  private async publicationAuthority(p: SocialPublication & { brand: SocialBrand }) {
    const currentBrand = await this.db.socialBrand.findFirst({
      where: { id: p.brandId, organizationId: p.organizationId, enabled: true, revision: p.brandRevision },
    });
    if (!currentBrand) throw new ConflictException('Brand access changed; review again');
    if (!p.approvedById || p.approvedHash !== this.approvalHash(p) || p.brandRevision !== p.brand.revision)
      throw new ConflictException('Approval or brand changed; review again');
    const creator = await this.actors.current({ id: p.createdById, orgId: p.organizationId }, 'create'),
      approver = await this.actors.current({ id: p.approvedById, orgId: p.organizationId });
    await this.authority(creator, currentBrand, p.networks);
    await this.authority(approver, currentBrand, p.networks, 'approve');
    const source = await this.sources.get(p.organizationId, p.listingId);
    if (source.sourceHash !== p.sourceHash) throw new ConflictException('Property changed; review the draft again');
    return this.checkedCredentials(currentBrand);
  }
  private async audit(tx: Prisma.TransactionClient, a: Actor, action: string, id: string, meta: Record<string, unknown>) {
    await tx.auditLog.create({
      data: {
        organizationId: a.orgId,
        actorId: a.id,
        actorRole: a.role,
        action,
        entity: 'SocialPublication',
        entityId: id,
        meta: meta as Prisma.InputJsonValue,
      },
    });
  }
  private payload(p: SocialPublication): MetricoolPayload {
    const media = mediaOf(p),
      video = media.some((m) => m.kind === 'VIDEO');
    return {
      uuid: p.providerUuid,
      text: p.text,
      media: media.map((m) => m.url),
      publicationDate: { dateTime: new Date(Date.now() + 60000).toISOString().slice(0, 19), timezone: 'UTC' },
      providers: p.networks.map((network) => ({ network })),
      autoPublish: true,
      saveExternalMediaFiles: true,
      draft: false,
      ...(p.networks.includes('facebook') ? { facebookData: { type: video ? 'REEL' : 'POST' } } : {}),
      ...(p.networks.includes('instagram') ? { instagramData: { type: video ? 'REEL' : 'POST' } } : {}),
    };
  }
  private verifyRemote(p: SocialPublication & { brand: SocialBrand }, r: MetricoolRemotePost) {
    if (
      (p.brand.provider === 'metricool' && r.uuid !== p.providerUuid) ||
      r.text !== p.text ||
      socialHash([...r.providers.map((x) => x.network)].sort()) !== socialHash([...p.networks].sort())
    )
      throw new MetricoolRequestError(false);
  }
  async dispatch(id: string, revision: number) {
    const row = await this.db.socialPublication.findUnique({ where: { id } });
    if (!row) return;
    await this.locked(row.organizationId, async (tx) => {
      const p = await tx.socialPublication.findUnique({ where: { id }, include: { brand: true } });
      if (!p || p.revision !== revision || p.status !== 'QUEUED') return;
      let credentials: SocialCredentials;
      try {
        credentials = await this.publicationAuthority(p);
        const publisher = await this.actors.current({ id: p.publishedById!, orgId: p.organizationId });
        await this.authority(publisher, p.brand, p.networks, 'publish');
        if (p.scheduledAt && p.scheduledAt.getTime() > Date.now() + 1000) return;
        if (p.scheduledAt && p.scheduledAt.getTime() < Date.now() - 15 * 60000) throw new ConflictException('Scheduled time passed; review and reschedule');
      } catch {
        await tx.socialPublication.update({
          where: { id },
          data: { status: 'NEEDS_REVIEW', lastError: 'Current permission, property, connection or approval changed. Review before publishing.' },
        });
        return;
      }
      const payload = this.payload(p);
      await tx.socialPublication.update({ where: { id }, data: { status: 'DISPATCHING', dispatchedAt: new Date() } });
      const attempt = await tx.socialPublishAttempt.create({ data: { publicationId: id, revision, operation: 'CREATE', requestHash: socialHash(payload) } });
      // Commit the uncertain boundary before an external POST. A crash can never retry CREATE blindly.
      return { p, credentials, payload, attemptId: attempt.id };
    }).then(async (claim) => {
      if (!claim) return;
      const { p, credentials, payload, attemptId } = claim;
      try {
        await this.publicationAuthority(p);
        const publisher = await this.actors.current({ id: p.publishedById!, orgId: p.organizationId });
        await this.authority(publisher, p.brand, p.networks, 'publish');
        const remote = await this.provider.create(credentials, p.brand.externalId, payload, mediaOf(p), async () => {
          await this.publicationAuthority(p);
          const latest = await this.actors.current({ id: p.publishedById!, orgId: p.organizationId });
          const brand = await this.db.socialBrand.findUniqueOrThrow({ where: { id: p.brandId } });
          await this.authority(latest, brand, p.networks, 'publish');
        });
        this.verifyRemote(p, remote);
        await this.locked(p.organizationId, async (tx) => {
          await tx.socialPublishAttempt.update({ where: { id: attemptId }, data: { state: 'ACCEPTED', remoteId: remote.id, completedAt: new Date() } });
          await tx.socialPublication.update({
            where: { id },
            data: { status: socialProviderState(remote.providers), remoteId: remote.id, providerStatuses: remote.providers, lastError: null },
          });
        });
        await this.poll(id, revision, 0);
      } catch (e) {
        const definite = e instanceof HttpException || ((e instanceof MetricoolRequestError || e instanceof BufferRequestError) && e.definite);
        await this.locked(p.organizationId, async (tx) => {
          await tx.socialPublishAttempt.update({
            where: { id: attemptId },
            data: {
              state: definite ? 'DECLINED' : 'UNKNOWN',
              error: definite ? 'Provider declined the request. Review before retrying.' : 'Provider acceptance is uncertain. Reconcile before retrying.',
              completedAt: new Date(),
            },
          });
          await tx.socialPublication.update({
            where: { id },
            data: {
              status: definite ? 'FAILED' : 'UNCERTAIN',
              lastError: definite
                ? 'Provider declined the request. Edit and submit for review again.'
                : 'Provider acceptance is uncertain; refresh status. Do not create a duplicate post.',
            },
          });
        });
      }
    });
  }
  private async poll(id: string, revision: number, round: number) {
    if (round >= 10) return;
    await this.jobs.enqueue(
      'social.status',
      { publicationId: id, revision, round: round + 1 },
      { key: `social.status:${id}:${revision}:${round}`, runAt: new Date(Date.now() + 60000), maxAttempts: 1 },
    );
  }
  async refresh(user: User, id: string, revision: number) {
    const a = await this.actors.current(user);
    await this.locked(a.orgId, async (tx) => {
      const p = await this.scoped(tx, a, id);
      this.expect(p, revision);
      if (!p.remoteId && !['DISPATCHING', 'UNCERTAIN'].includes(p.status)) return;
      if (p.status === 'DISPATCHING' && p.dispatchedAt && Date.now() - p.dispatchedAt.getTime() < 90000)
        throw new ConflictException('Provider request is still in progress');
      await this.authority(a, p.brand, p.networks, 'publish');
      const c = await this.checkedCredentials(p.brand);
      let remote: MetricoolRemotePost | undefined;
      if (p.remoteId) remote = await this.provider.read(c, p.brand.externalId, p.remoteId);
      else {
        const at = p.dispatchedAt ?? p.updatedAt;
        const matches = (
          await this.provider.find(
            c,
            p.brand.externalId,
            new Date(at.getTime() - 3600000).toISOString().slice(0, 19),
            new Date(at.getTime() + 3600000).toISOString().slice(0, 19),
          )
        ).filter((r) => r.uuid === p.providerUuid);
        if (matches.length === 1) remote = matches[0];
      }
      if (!remote) {
        await tx.socialPublication.update({
          where: { id },
          data: { status: 'UNCERTAIN', lastError: 'No confirmed provider match. Publishing remains blocked to prevent duplicates.' },
        });
        return;
      }
      this.verifyRemote(p, remote);
      await tx.socialPublishAttempt.updateMany({
        where: { publicationId: id, revision, state: { in: ['STARTED', 'UNKNOWN'] } },
        data: { state: 'ACCEPTED', remoteId: remote.id, completedAt: new Date() },
      });
      await tx.socialPublication.update({
        where: { id },
        data: { remoteId: remote.id, status: socialProviderState(remote.providers), providerStatuses: remote.providers, lastError: null },
      });
      await this.audit(tx, a, 'social.status.refresh', id, { revision, status: socialProviderState(remote.providers) });
    });
    return this.get(user, id);
  }
  private async cancel(user: User, id: string, revision: number) {
    const a = await this.actors.current(user);
    await this.locked(a.orgId, async (tx) => {
      const p = await this.scoped(tx, a, id);
      this.expect(p, revision);
      if (p.createdById === a.id && !hasDelegatedAccess(a, 'social_autopost', 'delete'))
        throw new ForbiddenException('Current draft deletion permission is required');
      if (p.createdById !== a.id && !this.actors.fullAdmin(a, 'delete')) await this.authority(a, p.brand, p.networks, 'publish');
      if (['DRAFT', 'REVIEW', 'APPROVED', 'QUEUED', 'FAILED', 'NEEDS_REVIEW'].includes(p.status) && !p.remoteId) {
        await tx.socialPublication.update({ where: { id }, data: { status: 'CANCELLED' } });
        await tx.job.deleteMany({ where: { key: `social.publish:${id}:${revision}`, status: 'PENDING' } });
      } else {
        if (!p.remoteId) throw new ConflictException('Reconcile the uncertain provider request before cancelling');
        await this.authority(a, p.brand, p.networks, 'publish');
        const c = await this.checkedCredentials(p.brand),
          remote = await this.provider.read(c, p.brand.externalId, p.remoteId);
        this.verifyRemote(p, remote);
        if (!remote.providers.every((x) => x.status === 'PENDING'))
          throw new ConflictException('Provider delivery has started. Cancellation cannot be guaranteed.');
        const attempt = await tx.socialPublishAttempt.create({
          data: { publicationId: id, revision, operation: 'CANCEL', requestHash: socialHash({ id: p.remoteId }) },
        });
        try {
          await this.provider.remove(c, p.brand.externalId, p.remoteId);
          await tx.socialPublishAttempt.update({ where: { id: attempt.id }, data: { state: 'ACCEPTED', completedAt: new Date() } });
          await tx.socialPublication.update({ where: { id }, data: { status: 'CANCELLED' } });
        } catch {
          await tx.socialPublishAttempt.update({ where: { id: attempt.id }, data: { state: 'UNKNOWN', completedAt: new Date() } });
          await tx.socialPublication.update({
            where: { id },
            data: { status: 'CANCEL_UNCERTAIN', lastError: 'Provider cancellation is uncertain; verify status in Metricool.' },
          });
        }
      }
      await this.audit(tx, a, 'social.cancel', id, { revision });
    });
    return this.get(user, id);
  }
}
