import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { hasDelegatedAccess, leaseOperationInputSchema, type LeaseOperation, type LeaseOperationInput, type LeaseOperationPatch } from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
import { requireOrg } from '../../common/utils';
import { PrismaService } from '../../prisma/prisma.service';
import { OwnersService } from './owners.service';

type Client = Prisma.TransactionClient;
@Injectable()
export class LeaseOperationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly owners: OwnersService,
  ) {}

  private async scope(tx: Client, user: RequestUser, id: string) {
    if (user.role === 'PROPERTY_OWNER') {
      const orgId = requireOrg(user);
      const lease = await tx.tenancy.findFirst({
        where: {
          id,
          organizationId: orgId,
          inventory: { ownerUserId: user.id, organizationId: orgId, deletedAt: null },
        },
      });
      if (!lease) throw new NotFoundException('Linked lease not found');
      if (
        lease.privacyInventoryIds.length &&
        (await tx.inventoryItem.count({
          where: {
            id: { in: lease.privacyInventoryIds },
            organizationId: orgId,
            ownerUserId: user.id,
            deletedAt: null,
          },
        })) !== lease.privacyInventoryIds.length
      )
        throw new NotFoundException('Linked lease not found');
      return lease;
    }
    if (user.role === 'USER') {
      const lease = await tx.tenancy.findFirst({ where: { id, tenantUserId: user.id } });
      if (!lease) throw new NotFoundException('Linked lease not found');
      return lease;
    }
    await this.owners.authorizeTenancy(requireOrg(user), id, user, tx);
    return tx.tenancy.findFirstOrThrow({ where: { id, organizationId: requireOrg(user) } });
  }

  private records(raw: Prisma.JsonValue | null): LeaseOperation[] {
    if (raw === null) return [];
    if (!Array.isArray(raw)) throw new ConflictException('Lease history needs review; existing records were preserved');
    // Unknown historical data is never silently discarded or overwritten.
    for (const entry of raw) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        typeof entry.id !== 'string' ||
        !Array.isArray(entry.history) ||
        typeof entry.version !== 'number' ||
        !leaseOperationInputSchema.safeParse({ clientMutationId: entry.clientMutationId, details: entry.details }).success
      )
        throw new ConflictException('Lease history needs review; existing records were preserved');
    }
    return raw as unknown as LeaseOperation[];
  }

  private billAuthority(user: RequestUser) {
    return user.role === 'PROPERTY_OWNER' || (user.role === 'BROKER_ADMIN' && !user.delegatedActor && !user.rolePermissions);
  }
  private manager(user: RequestUser) {
    return (
      user.role === 'PROPERTY_OWNER' ||
      (['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(user.role) &&
        hasDelegatedAccess(user.delegatedActor ? { ...user, role: 'SUB_BROKER_ADMIN' } : user, 'owners', 'view', 'edit'))
    );
  }

  async list(user: RequestUser, id: string) {
    const lease = await this.scope(this.db, user, id);
    const inspection = await this.db.tenancyInspection.findUnique({
      where: { tenancyId_kind: { tenancyId: id, kind: 'MOVE_OUT' } },
      select: { id: true, depositAmount: true, deductions: true, refundAmount: true, landlordConfirmedAt: true, tenantConfirmedAt: true, updatedAt: true },
    });
    return {
      items: this.records(lease.operations).slice().reverse(),
      canCreate: lease.status === 'ACTIVE' && this.manager(user),
      canManage: this.manager(user),
      canApproveBills: this.billAuthority(user),
      settlement: inspection
        ? {
            inspectionId: inspection.id,
            depositAmount: inspection.depositAmount,
            deductions: inspection.deductions,
            refundAmount: inspection.refundAmount,
            landlordConfirmedAt: inspection.landlordConfirmedAt,
            tenantConfirmedAt: inspection.tenantConfirmedAt,
            updatedAt: inspection.updatedAt,
          }
        : null,
    };
  }

  async create(user: RequestUser, id: string, input: LeaseOperationInput) {
    return this.db.$transaction(async (tx) => {
      const scoped = await this.scope(tx, user, id);
      await tx.$queryRaw`SELECT id FROM "Tenancy" WHERE id=${id} AND "organizationId"=${scoped.organizationId} FOR UPDATE`;
      const lease = await this.scope(tx, user, id);
      if (!this.manager(user)) throw new ForbiddenException('Lease edit permission required');
      const rows = this.records(lease.operations);
      const previous = rows.find((row) => row.clientMutationId === input.clientMutationId && row.createdById === user.id);
      if (previous) {
        if (!isDeepStrictEqual(previous.details, input.details)) throw new ConflictException('This request was already submitted with different details');
        return previous;
      }
      if (lease.status !== 'ACTIVE') throw new ConflictException('This lease is closed; its records remain available');
      const at = new Date().toISOString();
      const row: LeaseOperation = {
        id: randomUUID(),
        clientMutationId: input.clientMutationId,
        details: input.details,
        status: 'OPEN',
        version: 1,
        createdById: user.id,
        createdAt: at,
        updatedAt: at,
        history: [{ status: 'OPEN', actorId: user.id, at }],
      };
      await tx.tenancy.update({ where: { id }, data: { operations: JSON.parse(JSON.stringify([...rows, row])) } });
      await this.audit(tx, user, lease.organizationId, 'lease.operation.create', id, row.id);
      return row;
    });
  }

  async update(user: RequestUser, id: string, operationId: string, patch: LeaseOperationPatch) {
    return this.db.$transaction(async (tx) => {
      const scoped = await this.scope(tx, user, id);
      await tx.$queryRaw`SELECT id FROM "Tenancy" WHERE id=${id} AND "organizationId"=${scoped.organizationId} FOR UPDATE`;
      const lease = await this.scope(tx, user, id);
      const rows = this.records(lease.operations),
        index = rows.findIndex((row) => row.id === operationId);
      if (index < 0) throw new NotFoundException('Request not found');
      const previous = rows[index];
      if (!this.manager(user) && user.role !== 'USER') throw new ForbiddenException('Lease edit permission required');
      if (previous.version !== patch.expectedVersion) throw new ConflictException('The request changed; reopen it before updating');
      if (user.role === 'USER' && (previous.createdById !== user.id || patch.status !== 'CANCELLED' || previous.status !== 'OPEN'))
        throw new ForbiddenException('Only your open request can be cancelled');
      if (previous.details.type === 'UTILITY' && (patch.status !== 'CANCELLED' || previous.status === 'APPROVED') && !this.billAuthority(user))
        throw new ForbiddenException('The owner or Broker Admin must review bills');
      if (previous.details.type === 'UTILITY' && previous.status === 'APPROVED' && !this.billAuthority(user))
        throw new ForbiddenException('The owner or Broker Admin must review bill corrections');
      const allowed =
        previous.details.type === 'UTILITY'
          ? ['APPROVED', 'REJECTED', 'CANCELLED']
          : previous.details.type === 'MAINTENANCE'
            ? ['IN_PROGRESS', 'RESOLVED', 'CANCELLED']
            : ['APPROVED', 'REJECTED', 'CANCELLED'];
      if (
        !allowed.includes(patch.status) ||
        ['REJECTED', 'RESOLVED', 'CANCELLED'].includes(previous.status) ||
        (previous.status === 'APPROVED' && patch.status !== 'CANCELLED')
      )
        throw new BadRequestException('This request transition is not available');
      if (['REJECTED', 'CANCELLED'].includes(patch.status) && !patch.note?.trim()) throw new BadRequestException('Enter a reason for the record');
      const at = new Date().toISOString();
      const row: LeaseOperation = {
        ...previous,
        status: patch.status,
        version: previous.version + 1,
        updatedAt: at,
        history: [...previous.history, { status: patch.status, actorId: user.id, at, ...(patch.note ? { note: patch.note } : {}) }],
      };
      rows[index] = row;
      await tx.tenancy.update({ where: { id }, data: { operations: JSON.parse(JSON.stringify(rows)) } });
      await this.audit(tx, user, lease.organizationId, 'lease.operation.update', id, row.id);
      return row;
    });
  }

  async mine(user: RequestUser) {
    if (user.role !== 'PROPERTY_OWNER') throw new ForbiddenException('Owner workspace required');
    const orgId = requireOrg(user);
    const leases = await this.db.tenancy.findMany({
      where: { organizationId: orgId, inventory: { organizationId: orgId, ownerUserId: user.id, deletedAt: null } },
      orderBy: [{ status: 'asc' }, { endDate: 'asc' }],
      take: 300,
      select: {
        id: true,
        inventoryId: true,
        tenantName: true,
        rent: true,
        rentDueDay: true,
        startDate: true,
        endDate: true,
        status: true,
        terms: true,
        updatedAt: true,
        createdAt: true,
        inventory: { select: { id: true, propertyCode: true, houseNo: true, sector: true, unitLabel: true } },
      },
    });
    const items = [];
    for (const lease of leases) {
      try {
        await this.scope(this.db, user, lease.id);
        items.push(lease);
      } catch (e) {
        if (!(e instanceof NotFoundException)) throw e;
      }
    }
    return {
      items,
      activeLeases: items.filter((x) => x.status === 'ACTIVE').length,
      monthlyRent: Math.round(items.filter((x) => x.status === 'ACTIVE').reduce((sum, x) => sum + Math.round(x.rent * 100), 0)) / 100,
    };
  }

  private audit(tx: Client, user: RequestUser, organizationId: string, action: string, entityId: string, operationId: string) {
    return tx.auditLog.create({
      data: {
        organizationId,
        actorId: user.id,
        actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
        action,
        entity: 'Tenancy',
        entityId,
        meta: { operationId },
      },
    });
  }
}
