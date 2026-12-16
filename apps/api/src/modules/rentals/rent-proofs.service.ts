import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, RentPaymentClaim, Tenancy } from '@prisma/client';
import type { RentProofDraft, RentProofReview } from '@brokeriq/shared';
import sharp from 'sharp';
import type { RequestUser } from '../../common/decorators';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { istDay, randomToken, sha256 } from '../../common/utils';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { LeaseOperationsService } from '../owners/lease-operations.service';
import { env } from '../../config/env';
import { rentBills } from './rent-statement';

const receipt = (token: string) => env().PUBLIC_API_URL.replace(/\/$/, '') + `/api/public/rent-receipts/${token}/pdf`;
const selectPayment = { select: { token: true } } as const;
const proofFolder = (id: string) => `paymentproof/rent-${id}/`;

@Injectable()
export class RentProofsService {
  constructor(
    private readonly db: PrismaService,
    private readonly scope: LeaseOperationsService,
    private readonly store: LocalStorageService,
    private readonly notifications: NotificationsService,
  ) {}

  private async canReview(db: Prisma.TransactionClient, user: RequestUser, lease: Tenancy) {
    const member = await db.user.findFirst({
      where: { id: user.id, organizationId: lease.organizationId, status: 'ACTIVE', deletedAt: null, organization: { status: 'ACTIVE' } },
      select: { role: true, emailVerified: true },
    });
    if (user.role === 'PROPERTY_OWNER') return member?.role === 'PROPERTY_OWNER' && member.emailVerified;
    return user.role === 'BROKER_ADMIN' && !user.delegatedActor && !user.rolePermissions && member?.role === 'BROKER_ADMIN';
  }

  private view(claim: RentPaymentClaim & { payment?: { token: string } | null }) {
    return {
      id: claim.id,
      month: claim.month,
      amountPaise: claim.amountPaise,
      mode: claim.mode,
      paidOn: claim.paidOn,
      reference: claim.reference,
      status: claim.status,
      reviewNote: claim.reviewNote,
      hasProof: !!claim.proofMediaId,
      receiptUrl: claim.payment ? receipt(claim.payment.token) : null,
    };
  }

  private async statement(db: Prisma.TransactionClient, lease: Tenancy) {
    const payments = await db.rentPayment.findMany({ where: { tenancyId: lease.id }, select: { month: true, amount: true } });
    return rentBills(lease, payments);
  }

  async ledger(user: RequestUser, id: string) {
    return this.db.$transaction(
      async (db) => {
        const lease = await this.scope.scope(db, user, id);
        const review = user.role !== 'USER' && (await this.canReview(db, user, lease));
        if (user.role === 'PROPERTY_OWNER' && !review) throw new ForbiddenException('Verify your email to open rent payments');
        const [statement, claims] = await Promise.all([
          this.statement(db, lease),
          user.role === 'USER' || review
            ? db.rentPaymentClaim.findMany({
                where: { tenancyId: id, ...(user.role === 'USER' ? { tenantUserId: user.id } : { status: { not: 'DRAFT' } }) },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: 100,
                include: { payment: selectPayment },
              })
            : Promise.resolve([]),
        ]);
        return {
          statement: { ...statement, periods: statement.periods.slice(0, 24) },
          claims: claims.map((item) => this.view(item)),
          canReview: review,
          canSetOpening: review && user.role === 'BROKER_ADMIN',
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  private async locked<T>(user: RequestUser, id: string, run: (db: Prisma.TransactionClient, lease: Tenancy) => Promise<T>) {
    return this.db.$transaction(async (db) => {
      const candidate = await this.scope.scope(db, user, id);
      await db.$queryRaw`SELECT id FROM "Tenancy" WHERE id=${id} AND "organizationId"=${candidate.organizationId} FOR UPDATE`;
      return run(db, await this.scope.scope(db, user, id));
    });
  }

  async opening(user: RequestUser, id: string, trackingMonth: string, openingPaise: number) {
    return this.locked(user, id, async (db, lease) => {
      if (user.role !== 'BROKER_ADMIN' || !(await this.canReview(db, user, lease))) throw new ForbiddenException('Broker Admin access required');
      if (trackingMonth < istDay(lease.startDate).slice(0, 7) || trackingMonth > istDay(lease.endDate).slice(0, 7) || trackingMonth > istDay().slice(0, 7))
        throw new BadRequestException('Choose a tracking month within the lease and no later than the present month');
      if (await db.rentPaymentClaim.count({ where: { tenancyId: id, month: { lt: trackingMonth }, status: { in: ['PENDING', 'VERIFIED'] } } }))
        throw new ConflictException('Existing proof or verified receipts precede the selected month');
      await db.tenancy.update({ where: { id }, data: { rentTrackingMonth: trackingMonth, rentOpeningPaise: openingPaise } });
      await this.audit(db, user, lease, 'rent.opening.update', id, { trackingMonth, openingPaise });
      return { ok: true };
    });
  }

  async draft(user: RequestUser, id: string, input: RentProofDraft) {
    const month = input.month;
    const data = {
      month,
      amountPaise: input.amountPaise,
      paidOn: new Date(`${input.paidOn}T12:00:00+05:30`),
      mode: input.mode,
      reference: input.reference?.trim().toUpperCase() || null,
    };
    if (input.paidOn > istDay()) throw new BadRequestException('Payment date cannot be in the future');
    return this.locked(user, id, async (db, lease) => {
      const found = await db.rentPaymentClaim.findUnique({
        where: { tenancyId_tenantUserId_clientKey: { tenancyId: id, tenantUserId: user.id, clientKey: input.clientKey } },
      });
      if (found) {
        if (
          found.month !== month ||
          found.amountPaise !== data.amountPaise ||
          +found.paidOn !== +data.paidOn ||
          found.mode !== data.mode ||
          found.reference !== data.reference
        ) {
          throw new ConflictException('This submission ID was used for a different payment');
        }
        return this.view(found);
      }
      const bill = (await this.statement(db, lease)).periods.find((item) => item.month === month);
      if (!bill || !bill.outstandingPaise || data.amountPaise > bill.outstandingPaise)
        throw new BadRequestException('Select a bill and enter an amount within its outstanding balance');
      return this.view(await db.rentPaymentClaim.create({ data: { ...data, tenancyId: id, tenantUserId: user.id, clientKey: input.clientKey } }));
    });
  }

  private async own(db: Prisma.TransactionClient, id: string, leaseId: string, userId: string) {
    const claim = await db.rentPaymentClaim.findFirst({
      where: { id, tenancyId: leaseId, tenantUserId: userId, tenancy: { tenantUserId: userId } },
      include: { payment: selectPayment },
    });
    if (!claim) throw new NotFoundException('Rent payment proof was not found');
    return claim;
  }

  async upload(user: RequestUser, leaseId: string, id: string, contentType: string) {
    const claim = await this.own(this.db, id, leaseId, user.id);
    if (claim.status !== 'DRAFT') throw new ConflictException('This proof has already been submitted');
    if (!this.store.enabled) throw new IntegrationNotConfiguredException('private_storage');
    const { publicUrl: _url, key, ...ticket } = this.store.presign('paymentproof', contentType, `rent-${id}`);
    return { ...ticket, proofMediaId: key };
  }

  private async file(id: string, key: string) {
    if (!key.startsWith(proofFolder(id)) || !/^paymentproof\/rent-[a-zA-Z0-9_-]{1,64}\/\d{6}\/[a-zA-Z0-9]{20}$/.test(key))
      throw new NotFoundException('Proof not found');
    const item = await this.store.read(key, undefined, 10 * 1024 * 1024);
    if (item.contentType === 'application/pdf') {
      if (!item.body.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Invalid PDF proof');
    } else {
      const expected = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[item.contentType];
      const data =
        expected &&
        (await sharp(item.body)
          .metadata()
          .catch(() => null));
      if (!data || data.format !== expected) throw new BadRequestException('Invalid photo proof');
    }
    return { ...item, sha: sha256(item.body) };
  }

  async attach(user: RequestUser, leaseId: string, id: string, key: string) {
    return this.locked(user, leaseId, async (db, lease) => {
      const claim = await this.own(db, id, leaseId, user.id);
      if (claim.proofMediaId === key) return this.view(claim);
      if (claim.status !== 'DRAFT') throw new ConflictException('This proof has already been submitted');
      const item = await this.file(id, key);
      const existing = await db.rentPaymentClaim.findFirst({
        where: {
          tenancyId: leaseId,
          status: { in: ['PENDING', 'VERIFIED'] },
          OR: [{ proofSha256: item.sha }, ...(claim.reference ? [{ reference: claim.reference, mode: claim.mode }] : [])],
        },
        select: { id: true },
      });
      if (existing) throw new ConflictException('This payment proof or reference has already been submitted');
      const next = await db.rentPaymentClaim.update({ where: { id }, data: { proofMediaId: key, proofSha256: item.sha, status: 'PENDING' } });
      await this.audit(db, user, lease, 'rent.proof.submit', id);
      return this.view(next);
    });
  }

  async proof(user: RequestUser, leaseId: string, id: string) {
    const lease = await this.scope.scope(this.db, user, leaseId);
    if (!(await this.canReview(this.db, user, lease))) throw new ForbiddenException('Verified landlord or Broker Admin access required');
    const claim = await this.db.rentPaymentClaim.findFirst({ where: { id, tenancyId: leaseId, status: { not: 'DRAFT' } } });
    if (!claim?.proofMediaId || !claim.proofSha256) throw new NotFoundException('Proof not found');
    const item = await this.file(id, claim.proofMediaId);
    if (item.sha !== claim.proofSha256) throw new ConflictException('Rent proof integrity check failed');
    return item;
  }

  async review(user: RequestUser, leaseId: string, id: string, input: RentProofReview) {
    const record = await this.locked(user, leaseId, async (db, lease) => {
      if (!(await this.canReview(db, user, lease))) throw new ForbiddenException('Verified landlord or Broker Admin access required');
      const claim = await db.rentPaymentClaim.findFirst({ where: { id, tenancyId: leaseId }, include: { payment: selectPayment } });
      if (!claim) throw new NotFoundException('Rent payment proof was not found');
      const status = input.action === 'verify' ? 'VERIFIED' : 'REJECTED';
      if (claim.status === status) return { claim, changed: false };
      if (claim.status !== 'PENDING' || !claim.proofMediaId || !claim.proofSha256) throw new ConflictException('This rent payment proof is no longer pending');
      if (status === 'VERIFIED') {
        const item = await this.file(id, claim.proofMediaId);
        if (item.sha !== claim.proofSha256) throw new ConflictException('Rent proof integrity check failed');
        const bill = (await this.statement(db, lease)).periods.find((entry) => entry.month === claim.month);
        if (!bill || claim.amountPaise > bill.outstandingPaise) throw new ConflictException('The bill balance has changed. Review the latest balance');
        await db.rentPayment.create({
          data: {
            organizationId: lease.organizationId,
            tenancyId: leaseId,
            claimId: id,
            month: claim.month,
            amount: claim.amountPaise / 100,
            paidOn: claim.paidOn,
            mode: claim.mode,
            reference: claim.reference,
            receiptNo: `RR-${claim.month.replace('-', '')}-${id.slice(-10).toUpperCase()}`,
            token: randomToken(18),
            createdById: user.id,
          },
        });
        if (!lease.rentTrackingMonth) await db.tenancy.update({ where: { id: leaseId }, data: { rentTrackingMonth: claim.month } });
      }
      const next = await db.rentPaymentClaim.update({
        where: { id },
        data: { status, reviewedById: user.id, reviewedAt: new Date(), reviewNote: input.note },
        include: { payment: selectPayment },
      });
      await this.audit(db, user, lease, `rent.proof.${input.action}`, id, { amountPaise: claim.amountPaise, month: claim.month });
      return { claim: next, changed: true };
    });
    if (record.changed) {
      const claim = record.claim;
      await this.notifications
        .notify(claim.tenantUserId, {
          kind: claim.status === 'VERIFIED' ? 'RENT_RECEIPT' : 'RENT_PROOF_REJECTED',
          title: claim.status === 'VERIFIED' ? 'Rent receipt available' : 'Rent payment proof reviewed',
          body: claim.month,
          link: '/user/account/rent',
        })
        .catch(() => undefined);
    }
    return this.view(record.claim);
  }

  private audit(db: Prisma.TransactionClient, user: RequestUser, lease: Tenancy, action: string, id: string, meta?: Prisma.InputJsonObject) {
    return db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        organizationId: lease.organizationId,
        action,
        entity: 'Tenancy',
        entityId: lease.id,
        meta: { id, ...meta },
      },
    });
  }
}
