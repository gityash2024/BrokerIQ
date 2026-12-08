import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, type BrokerInvite } from '@prisma/client';
import {
  hasDelegatedAccess,
  makeTranslator,
  type AdminBrokerFirmInviteInput,
  type AdminBrokerFirmInviteUpdate,
  type BrokerFirmInvite,
  type BrokerFirmInviteInput,
  type BrokerFirmInviteUpdate,
  type DelegatedAction,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../core/mail/mail.service';
import { requireOrg } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { BrokerInvitesService } from './broker-invites.service';

const include = {
  createdByOrg: { select: { name: true } },
  orgs: { select: { id: true, name: true, verification: true, createdAt: true }, orderBy: { createdAt: 'desc' as const } },
  deliveries: { orderBy: { requestedAt: 'desc' as const }, take: 1 },
} as const;
type InviteRow = Prisma.BrokerInviteGetPayload<{ include: typeof include }>;
const escape = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

@Injectable()
export class BrokerFirmInvitesService {
  constructor(
    private readonly db: PrismaService,
    private readonly invites: BrokerInvitesService,
    private readonly mail: MailService,
  ) {}

  private scope(user: RequestUser, action: DelegatedAction = 'view'): Prisma.BrokerInviteWhereInput {
    if (user.role === 'SUPER_ADMIN') return {};
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor || !hasDelegatedAccess(user, 'broker_referrals', 'view', action))
      throw new ForbiddenException('Full Broker Admin access and invitation permission are required');
    return { createdByOrgId: requireOrg(user) };
  }
  private status(row: BrokerInvite): BrokerFirmInvite['status'] {
    return !row.isActive ? 'REVOKED' : row.expiresAt && row.expiresAt <= new Date() ? 'EXPIRED' : row.uses >= row.maxUses ? 'EXHAUSTED' : 'ACTIVE';
  }
  private present(row: InviteRow): BrokerFirmInvite {
    const latest = row.deliveries[0];
    const stale = latest?.status === 'SENDING' && latest.requestedAt.getTime() < Date.now() - 300_000;
    return {
      id: row.id,
      code: row.code,
      note: row.note,
      email: row.email,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      expiresAt: row.expiresAt?.toISOString() ?? null,
      maxUses: row.maxUses,
      uses: row.uses,
      isActive: row.isActive,
      link: this.invites.inviteLink(row.code),
      status: this.status(row),
      grant: { planCode: row.grantPlanCode, days: row.grantDays, months: row.grantMonths },
      grantPlanCode: row.grantPlanCode,
      grantMonths: row.grantMonths,
      grantDays: row.grantDays,
      createdByOrg: row.createdByOrg,
      _count: { orgs: row.orgs.length },
      joined: row.orgs.map((org) => ({ ...org, createdAt: org.createdAt.toISOString() })),
      delivery: {
        id: latest?.id ?? null,
        status: stale ? 'UNCERTAIN' : ((latest?.status ?? 'NOT_SENT') as BrokerFirmInvite['delivery']['status']),
        requestedAt: latest?.requestedAt.toISOString() ?? null,
        sentAt: latest?.completedAt?.toISOString() ?? null,
        errorCode: latest?.errorCode ?? null,
      },
    };
  }
  private async row(user: RequestUser, id: string, action: DelegatedAction = 'view', tx: Prisma.TransactionClient | PrismaService = this.db) {
    const row = await tx.brokerInvite.findFirst({ where: { id, ...this.scope(user, action) }, include });
    if (!row) throw new NotFoundException('Invitation not found');
    return row;
  }
  private async audit(tx: Prisma.TransactionClient, user: RequestUser, action: string, id: string, meta: Prisma.InputJsonObject = {}) {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        organizationId: user.orgId,
        action: 'broker_invite.' + action,
        entity: 'BrokerInvite',
        entityId: id,
        meta,
      },
    });
  }
  async list(user: RequestUser) {
    const items = (
      await this.db.brokerInvite.findMany({
        where: this.scope(user),
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: user.role === 'SUPER_ADMIN' ? 500 : undefined,
      })
    ).map((row) => this.present(row));
    return {
      items,
      canManage: true,
      summary: {
        active: items.filter((i) => i.status === 'ACTIVE').length,
        joined: items.reduce((n, i) => n + i.joined.length, 0),
        expired: items.filter((i) => i.status === 'EXPIRED').length,
        revoked: items.filter((i) => i.status === 'REVOKED').length,
        exhausted: items.filter((i) => i.status === 'EXHAUSTED').length,
      },
      ...(user.role === 'SUPER_ADMIN' ? { leaderboard: await this.invites.leaderboard(20) } : {}),
    };
  }
  async create(user: RequestUser, body: BrokerFirmInviteInput | AdminBrokerFirmInviteInput) {
    this.scope(user, 'create');
    const admin = user.role === 'SUPER_ADMIN' ? (body as AdminBrokerFirmInviteInput) : null;
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          email: body.email || null,
          note: body.note || null,
          maxUses: body.maxUses,
          expiresAt: body.expiresAt ?? 'DEFAULT_7_DAYS',
          ...(admin
            ? { code: admin.code, grantPlanCode: admin.grantPlanCode, grantMonths: admin.grantMonths, grantDays: admin.grantDays, isActive: admin.isActive }
            : {}),
        }),
      )
      .digest('hex');
    const result = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`broker-invite-create:${user.id}`}))`;
      if (body.idempotencyKey) {
        const existing = await tx.brokerInvite.findUnique({
          where: { createdById_creationKey: { createdById: user.id, creationKey: body.idempotencyKey } },
          include,
        });
        if (existing) {
          if (existing.creationHash !== hash) throw new ConflictException('This invitation request changed. Review and create a new request.');
          if (user.role !== 'SUPER_ADMIN' && existing.createdByOrgId !== user.orgId) throw new NotFoundException('Invitation not found');
          return existing;
        }
      }
      const expiresAt = body.expiresAt === null ? null : body.expiresAt ? new Date(body.expiresAt) : new Date(Date.now() + 7 * 86400_000);
      if (expiresAt && expiresAt <= new Date()) throw new BadRequestException('Choose a future expiry');
      const grantDays = admin ? (admin.grantDays !== undefined ? admin.grantDays : admin.grantMonths !== undefined ? null : 30) : 30;
      const grantPlanCode = admin && admin.grantPlanCode !== undefined ? admin.grantPlanCode : 'BUSINESS';
      if (grantPlanCode && !(await tx.plan.findFirst({ where: { code: grantPlanCode, isActive: true } })))
        throw new BadRequestException('Select an active plan');
      const code = this.invites.normalize(admin?.code) || (await this.invites.uniqueCode('BIQ', tx));
      if (await tx.brokerInvite.findUnique({ where: { code } })) throw new ConflictException('This invitation code already exists');
      const row = await tx.brokerInvite.create({
        data: {
          code,
          email: body.email || null,
          note: body.note || null,
          maxUses: body.maxUses,
          expiresAt,
          grantPlanCode,
          grantDays,
          grantMonths: admin?.grantMonths ?? 1,
          isActive: admin?.isActive ?? true,
          createdById: user.id,
          createdByOrgId: user.role === 'SUPER_ADMIN' ? null : requireOrg(user),
          creationKey: body.idempotencyKey ?? null,
          creationHash: body.idempotencyKey ? hash : null,
        },
        include,
      });
      await this.audit(tx, user, 'create', row.id, { maxUses: row.maxUses, expiresAt: row.expiresAt?.toISOString() ?? null, grantDays: row.grantDays });
      return row;
    });
    return this.present(result);
  }
  async update(user: RequestUser, id: string, body: BrokerFirmInviteUpdate | AdminBrokerFirmInviteUpdate) {
    this.scope(user, 'edit');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "BrokerInvite" WHERE "id" = ${id} FOR UPDATE`;
      const before = await this.row(user, id, 'edit', tx);
      if (body.expectedUpdatedAt && before.updatedAt.getTime() !== new Date(body.expectedUpdatedAt).getTime())
        throw new ConflictException('Invitation changed. Refresh before saving.');
      if (body.maxUses !== undefined && body.maxUses < before.uses) throw new BadRequestException('Usage limit cannot be lower than joined firms');
      const expiresAt = body.expiresAt === undefined ? undefined : body.expiresAt === null ? null : new Date(body.expiresAt);
      if (expiresAt && expiresAt.getTime() !== before.expiresAt?.getTime() && expiresAt <= new Date()) throw new BadRequestException('Choose a future expiry');
      const a = user.role === 'SUPER_ADMIN' ? (body as AdminBrokerFirmInviteUpdate) : null;
      if (a?.grantPlanCode && !(await tx.plan.findFirst({ where: { code: a.grantPlanCode, isActive: true } })))
        throw new BadRequestException('Select an active plan');
      const row = await tx.brokerInvite.update({
        where: { id },
        data: {
          note: body.note,
          maxUses: body.maxUses,
          expiresAt,
          isActive: body.isActive,
          ...(a ? { email: a.email === '' ? null : a.email, grantPlanCode: a.grantPlanCode, grantMonths: a.grantMonths, grantDays: a.grantDays } : {}),
          updatedAt: new Date(Math.max(Date.now(), before.updatedAt.getTime() + 1)),
        },
        include,
      });
      await this.audit(tx, user, 'update', id, { previousUpdatedAt: before.updatedAt.toISOString() });
      return this.present(row);
    });
  }
  async revoke(user: RequestUser, id: string) {
    this.scope(user, 'delete');
    return this.db.$transaction(async (tx) => {
      const before = await this.row(user, id, 'delete', tx);
      await tx.brokerInvite.update({ where: { id }, data: { isActive: false } });
      await this.audit(tx, user, 'disable', before.id);
      return { ok: true };
    });
  }
  async send(user: RequestUser, id: string, idempotencyKey: string) {
    const initial = await this.row(user, id, 'send');
    const replay = await this.db.brokerInviteDelivery.findUnique({ where: { inviteId_idempotencyKey: { inviteId: id, idempotencyKey } } });
    if (replay) return this.present(initial);
    await this.mail.configuration(); // Missing credentials remain an integration/setup error, with no attempt spent.
    const claim = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "BrokerInvite" WHERE "id" = ${id} FOR UPDATE`;
      const row = await this.row(user, id, 'send', tx);
      if (await tx.brokerInviteDelivery.findUnique({ where: { inviteId_idempotencyKey: { inviteId: id, idempotencyKey } } })) return null;
      if (!row.email) throw new BadRequestException('Add a recipient email before sending');
      if (this.status(row) !== 'ACTIVE') throw new ConflictException('Only active invitations can be sent');
      if (row.deliveries.some((d) => ['SENDING', 'UNCERTAIN'].includes(d.status)))
        throw new ConflictException('Review the previous delivery outcome before sending again');
      if (row.deliveries.some((d) => d.status === 'ACCEPTED' && (d.completedAt ?? d.requestedAt).getTime() > Date.now() - 60_000))
        throw new ConflictException('Wait one minute before sending again');
      const delivery = await tx.brokerInviteDelivery.create({ data: { inviteId: id, requestedById: user.id, idempotencyKey } });
      await this.audit(tx, user, 'email.requested', id, { deliveryId: delivery.id });
      return { row, delivery };
    });
    if (!claim) return this.present(await this.row(user, id, 'send'));
    const requester = await this.db.user.findUnique({ where: { id: user.id }, select: { locale: true } });
    const locale = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'].includes(requester?.locale ?? '') ? requester!.locale : 'en';
    const t = makeTranslator(require(`@brokeriq/shared/dist/i18n/locales/${locale}.json`));
    const row = claim.row;
    const vars = {
      inviteTitle: t('Broker firm invitation'),
      invitationText: t('You are invited to create an independent broker firm.'),
      cta: t('Accept invitation'),
      independentText: t('Your firm stays independent. Network membership and publication approval are separate.'),
      planLabel: t('Plan'),
      expiryLabel: t('Invitation expires'),
      codeLabel: t('Invite code'),
      plan: escape(row.grantPlanCode ?? t('Default plan')),
      duration: escape(row.grantDays != null ? `${row.grantDays} ${t('days')}` : row.grantMonths ? `${row.grantMonths} ${t('months')}` : t('No expiry')),
      expiry: escape(
        row.expiresAt
          ? new Intl.DateTimeFormat(locale + '-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(row.expiresAt) + ' IST'
          : t('No expiry'),
      ),
      code: escape(row.code),
      link: escape(this.invites.inviteLink(row.code)),
    };
    let outcome: 'ACCEPTED' | 'REJECTED' | 'UNCERTAIN';
    try {
      outcome = await this.mail.sendTemplateOutcome('broker.firm-invite', row.email!, vars);
    } catch {
      outcome = 'UNCERTAIN';
    }
    await this.db.$transaction(async (tx) => {
      await tx.brokerInviteDelivery.update({
        where: { id: claim.delivery.id },
        data: {
          status: outcome === 'REJECTED' ? 'FAILED' : outcome,
          completedAt: new Date(),
          errorCode: outcome === 'ACCEPTED' ? null : outcome === 'REJECTED' ? 'PROVIDER_REJECTED' : 'OUTCOME_UNKNOWN',
        },
      });
      await this.audit(tx, user, 'email.result', id, { deliveryId: claim.delivery.id, outcome });
    });
    return this.present(await this.row(user, id, 'send'));
  }
  async reviewDelivery(user: RequestUser, id: string, body: { deliveryId: string; outcome: 'ACCEPTED' | 'FAILED'; reason: string }) {
    this.scope(user, 'send');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "BrokerInvite" WHERE "id" = ${id} FOR UPDATE`;
      const row = await this.row(user, id, 'send', tx),
        latest = row.deliveries[0];
      if (
        !latest ||
        latest.id !== body.deliveryId ||
        !(latest.status === 'UNCERTAIN' || (latest.status === 'SENDING' && latest.requestedAt.getTime() < Date.now() - 300_000))
      )
        throw new ConflictException('Delivery changed. Refresh before reviewing.');
      await tx.brokerInviteDelivery.update({
        where: { id: latest.id },
        data: { status: body.outcome, completedAt: new Date(), errorCode: 'MANUALLY_REVIEWED' },
      });
      await this.audit(tx, user, 'email.review', id, { deliveryId: latest.id, outcome: body.outcome, reason: body.reason });
      return this.present(await this.row(user, id, 'send', tx));
    });
  }
}
