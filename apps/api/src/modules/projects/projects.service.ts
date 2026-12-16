import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type ProjectReservation, type ProjectUnit } from '@prisma/client';
import { normalizeIndianPhone, slugify, type projectReservationRequestSchema, type saleProjectSchema, type saleProjectUnitSchema } from '@brokeriq/shared';
import type { z } from 'zod';
import type { RequestUser } from '../../common/decorators';
import { AccessService } from '../../core/access/access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { requireOrg, shortCode } from '../../common/utils';

type SaleProjectInput = z.infer<typeof saleProjectSchema>;
type SaleUnitInput = z.infer<typeof saleProjectUnitSchema>;
type ReservationInput = z.infer<typeof projectReservationRequestSchema>;
const MILLIS_PER_HOUR = 3_600_000;
const unitLabelKey = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const expired = (row: Pick<ProjectReservation, 'status' | 'holdUntil'>, now: Date) => row.status === 'HELD' && !!row.holdUntil && row.holdUntil <= now;
const presentUnit = <T extends ProjectUnit>(unit: T) => ({
  ...unit,
  pricePaise: Number(unit.pricePaise),
  bookingPaise: Number(unit.bookingPaise),
});
const presentReservation = <T extends ProjectReservation>(row: T, now = new Date()) => ({
  id: row.id,
  unitId: row.unitId,
  holdUntil: row.holdUntil,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  status: expired(row, now) ? 'EXPIRED' : row.status,
  pricePaise: Number(row.pricePaise),
  bookingPaise: Number(row.bookingPaise),
});

@Injectable()
export class ProjectsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  firm(user: RequestUser) {
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor || user.rolePermissions) throw new ForbiddenException('Full Broker Admin access is required');
    return requireOrg(user);
  }

  list(user: RequestUser) {
    return this.db.project.findMany({
      where: { organizationId: this.firm(user) },
      include: { builder: { select: { name: true } }, locality: { select: { name: true } }, _count: { select: { towers: true } } },
      take: 100,
      orderBy: { updatedAt: 'desc' },
    });
  }

  async detail(user: RequestUser, id: string) {
    const row = await this.db.project.findFirst({
      where: { id, organizationId: this.firm(user) },
      include: {
        builder: { select: { name: true } },
        locality: { select: { name: true } },
        towers: { orderBy: { name: 'asc' }, include: { units: { orderBy: { label: 'asc' } } } },
      },
    });
    if (!row) throw new NotFoundException('Project not found');
    return { ...row, towers: row.towers.map((tower) => ({ ...tower, units: tower.units.map(presentUnit) })) };
  }

  async save(user: RequestUser, input: SaleProjectInput, projectId?: string) {
    const orgId = this.firm(user);
    await this.access.assertAllowed(user, 'post');
    if (input.minPrice != null && input.maxPrice != null && input.minPrice > input.maxPrice)
      throw new BadRequestException('Minimum price must be less than or equal to the maximum');
    const { builderName, possessionDate, brochureUrl, ...fields } = input;
    return this.db.$transaction(async (tx) => {
      if (projectId) await this.lockOwnedProject(tx, projectId, orgId);
      const builder = await tx.builder.upsert({
        where: { name: builderName },
        update: {},
        create: { name: builderName, slug: `${slugify(builderName) || 'builder'}-${shortCode(5).toLowerCase()}` },
      });
      const data = { ...fields, builderId: builder.id, possessionDate: possessionDate ? new Date(possessionDate) : null, brochureUrl: brochureUrl || null };
      const row = projectId
        ? await tx.project.update({ where: { id: projectId }, data })
        : await tx.project.create({
            data: { ...data, organizationId: orgId, slug: `${slugify(input.name) || 'project'}-${shortCode(6).toLowerCase()}`, isActive: false },
          });
      await this.audit(tx, user, orgId, projectId ? 'project.edit' : 'project.create', 'Project', row.id);
      return row;
    });
  }

  async publish(user: RequestUser, id: string, published: boolean) {
    const orgId = this.firm(user);
    if (published) await this.access.assertAllowed(user, 'post');
    return this.db.$transaction(async (tx) => {
      await this.lockOwnedProject(tx, id, orgId);
      const project = await tx.project.findUniqueOrThrow({ where: { id }, select: { organization: { select: { status: true } } } });
      if (published && project.organization?.status !== 'ACTIVE') throw new ConflictException('The firm must be active');
      const result = await tx.project.update({ where: { id }, data: { isActive: published } });
      await this.audit(tx, user, orgId, published ? 'project.publish' : 'project.withdraw', 'Project', id);
      return result;
    });
  }

  async addTower(user: RequestUser, projectId: string, name: string) {
    const orgId = this.firm(user);
    await this.access.assertAllowed(user, 'post');
    return this.db.$transaction(async (tx) => {
      await this.lockOwnedProject(tx, projectId, orgId);
      const nameKey = unitLabelKey(name);
      const tower = await tx.projectTower.upsert({ where: { projectId_nameKey: { projectId, nameKey } }, update: {}, create: { projectId, name, nameKey } });
      return tower;
    });
  }

  async saveUnit(user: RequestUser, projectId: string, towerId: string, input: SaleUnitInput, unitId?: string) {
    const orgId = this.firm(user);
    await this.access.assertAllowed(user, 'post');
    return this.db.$transaction(async (tx) => {
      await this.lockOwnedProject(tx, projectId, orgId);
      const tower = await tx.projectTower.findFirst({ where: { id: towerId, projectId }, select: { id: true } });
      if (!tower) throw new NotFoundException('Tower not found');
      if (unitId) {
        await this.lockUnit(tx, unitId);
        const row = await tx.projectUnit.findFirst({ where: { id: unitId, towerId } });
        if (!row) throw new NotFoundException('Unit not found');
        const allocated = await tx.projectReservation.findFirst({
          where: { unitId, OR: [{ status: 'HELD', holdUntil: { gt: new Date() } }, { status: { in: ['BOOKED', 'SOLD'] } }] },
          select: { id: true },
        });
        if (allocated) throw new ConflictException('Unit has an active reservation or completed sale');
      }
      const data = { ...input, labelKey: unitLabelKey(input.label), pricePaise: BigInt(input.pricePaise), bookingPaise: BigInt(input.bookingPaise) };
      const unit = unitId ? await tx.projectUnit.update({ where: { id: unitId }, data }) : await tx.projectUnit.create({ data: { ...data, towerId } });
      await this.audit(tx, user, orgId, unitId ? 'project.unit.update' : 'project.unit.add', 'ProjectUnit', unit.id);
      return presentUnit(unit);
    });
  }

  async publicUnits(slug: string) {
    const project = await this.db.project.findFirst({
      where: { slug, isActive: true, organization: { status: 'ACTIVE' } },
      select: {
        towers: {
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            units: {
              where: { isListed: true },
              orderBy: { label: 'asc' },
              select: {
                id: true,
                label: true,
                configuration: true,
                floor: true,
                areaSqFt: true,
                pricePaise: true,
                bookingPaise: true,
                reservations: {
                  where: { OR: [{ status: 'HELD', holdUntil: { gt: new Date() } }, { status: { in: ['BOOKED', 'SOLD'] } }] },
                  select: { status: true },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });
    return (project?.towers ?? []).flatMap((tower) =>
      tower.units.map(({ reservations, pricePaise, bookingPaise, ...unit }) => ({
        ...unit,
        tower: tower.name,
        pricePaise: Number(pricePaise),
        bookingPaise: Number(bookingPaise),
        availability: reservations[0]?.status ?? 'AVAILABLE',
      })),
    );
  }

  async request(user: RequestUser, input: ReservationInput) {
    await this.access.assertAllowed(user, 'enquire');
    const customer = await this.db.user.findFirstOrThrow({
      where: { id: user.id, role: 'USER', status: 'ACTIVE', deletedAt: null },
      select: { emailVerified: true, name: true, email: true, phone: true },
    });
    if (!customer.emailVerified) throw new ForbiddenException('Verify your email before requesting a reservation');
    const phone = normalizeIndianPhone(input.phone ?? customer.phone);
    if (!phone) throw new BadRequestException('Enter a valid number for the booking');
    await this.access.assertNotBlocked({ phone, email: customer.email });
    return this.db.$transaction(async (tx) => {
      const requestScope = `project-reservation:${user.id}:${input.requestKey}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${requestScope}, 0))`;
      const previous = await tx.projectReservation.findUnique({ where: { customerId_requestKey: { customerId: user.id, requestKey: input.requestKey } } });
      if (previous) {
        if (previous.unitId !== input.unitId) throw new ConflictException('This request belongs to another unit');
        return presentReservation(previous);
      }
      await this.lockUnit(tx, input.unitId);
      const unit = await tx.projectUnit.findFirst({
        where: { id: input.unitId, isListed: true, tower: { project: { isActive: true, organization: { status: 'ACTIVE' } } } },
        include: { tower: { include: { project: { select: { name: true, organizationId: true } } } } },
      });
      if (!unit?.tower.project.organizationId) throw new NotFoundException('Unit is unavailable');
      const organizationId = unit.tower.project.organizationId;
      const now = new Date();
      await this.expireHolds(tx, unit.id, now);
      const yours = await tx.projectReservation.findFirst({
        where: { unitId: unit.id, customerId: user.id, status: { in: ['REQUESTED', 'HELD', 'BOOKED', 'SOLD'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (yours) return presentReservation(yours, now);
      const taken = await tx.projectReservation.count({ where: { unitId: unit.id, status: { in: ['HELD', 'BOOKED', 'SOLD'] } } });
      if (taken) throw new ConflictException('This unit is currently unavailable');

      // Use the existing firm Lead keyed by phone and preserve its assignment and notes.
      const lead = await tx.lead.upsert({
        where: { organizationId_phone: { organizationId, phone } },
        create: { organizationId, phone, name: customer.name, email: customer.email, source: 'WEBSITE', sourceDetail: 'Project reservation' },
        update: { lastActivityAt: now, deletedAt: null },
        select: { id: true },
      });
      const row = await tx.projectReservation.create({
        data: {
          customerId: user.id,
          organizationId,
          unitId: unit.id,
          leadId: lead.id,
          requestKey: input.requestKey,
          pricePaise: unit.pricePaise,
          bookingPaise: unit.bookingPaise,
        },
      });
      await tx.activity.create({
        data: {
          organizationId,
          leadId: lead.id,
          type: 'ENQUIRY',
          content: `Reservation requested · ${unit.tower.project.name} · ${unit.tower.name} / ${unit.label}`,
          meta: { projectReservationId: row.id },
        },
      });
      return presentReservation(row, now);
    });
  }

  async reservations(user: RequestUser, scope: 'firm' | 'customer') {
    const where = scope === 'firm' ? { organizationId: this.firm(user) } : { customerId: user.id };
    const rows = await this.db.projectReservation.findMany({
      where,
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: {
        unit: {
          select: {
            label: true,
            tower: {
              select: {
                name: true,
                project: {
                  select: { id: true, name: true, slug: true, sellerAccount: { select: { sellerName: true, liveMode: true } } },
                },
              },
            },
          },
        },
        bookingPayments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, paidAt: true } },
      },
    });
    const now = new Date();
    return rows.map((row) => {
      const reservation = { ...presentReservation(row, now), unit: row.unit, payment: row.bookingPayments[0] ?? null };
      return scope === 'firm' ? { ...reservation, leadId: row.leadId, dealId: row.dealId } : reservation;
    });
  }

  async hold(user: RequestUser, id: string, hours: number) {
    const orgId = this.firm(user);
    return this.db.$transaction(async (tx) => {
      const original = await this.firmReservation(tx, orgId, id);
      await this.lockOwnedProject(tx, original.unit.tower.project.id, orgId);
      await this.lockUnit(tx, original.unitId);
      const now = new Date();
      await this.expireHolds(tx, original.unitId, now);
      const row = await this.firmReservation(tx, orgId, id);
      if (!row.unit.isListed || !row.unit.tower.project.isActive || row.organization.status !== 'ACTIVE')
        throw new ConflictException('Publish the project and unit before approving this request');
      if (row.status === 'HELD') return presentReservation(row, now);
      if (row.status !== 'REQUESTED') throw new ConflictException('This reservation is no longer pending');
      if (row.pricePaise !== row.unit.pricePaise || row.bookingPaise !== row.unit.bookingPaise)
        throw new ConflictException('The price changed. Ask the buyer to request the updated price.');
      if (await tx.projectReservation.count({ where: { unitId: row.unitId, status: { in: ['HELD', 'BOOKED', 'SOLD'] } } }))
        throw new ConflictException('Another buyer has this unit reserved');
      const held = await tx.projectReservation.update({
        where: { id },
        data: { status: 'HELD', holdUntil: new Date(now.getTime() + hours * MILLIS_PER_HOUR) },
      });
      await this.audit(tx, user, orgId, 'project.reservation.hold', 'ProjectReservation', id);
      return presentReservation(held, now);
    });
  }

  async cancel(user: RequestUser, id: string, scope: 'firm' | 'customer') {
    const where = scope === 'firm' ? { organizationId: this.firm(user) } : { customerId: user.id };
    return this.db.$transaction(async (tx) => {
      const row = await tx.projectReservation.findFirst({ where: { id, ...where } });
      if (!row) throw new NotFoundException('Reservation not found');
      await this.lockUnit(tx, row.unitId);
      const status = scope === 'firm' ? 'DECLINED' : 'CANCELLED';
      const updated = await tx.projectReservation.updateMany({ where: { id, status: 'REQUESTED' }, data: { status } });
      if (!updated.count && (await tx.projectReservation.findUniqueOrThrow({ where: { id } })).status !== status)
        throw new ConflictException('Only pending reservations can be withdrawn here');
      if (updated.count) await this.audit(tx, user, row.organizationId, 'project.reservation.' + status.toLowerCase(), 'ProjectReservation', id);
      return { status };
    });
  }

  async lockUnit(tx: Prisma.TransactionClient, id: string) {
    const scope = 'project-unit:' + id;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))`;
  }

  private async lockOwnedProject(tx: Prisma.TransactionClient, id: string, orgId: string) {
    const [project] = (await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${id} AND "organizationId" = ${orgId} FOR UPDATE`) as { id: string }[];
    if (!project) throw new NotFoundException('Project not found');
  }

  private firmReservation(tx: Prisma.TransactionClient, orgId: string, id: string) {
    return tx.projectReservation
      .findFirst({
        where: { id, organizationId: orgId },
        include: {
          organization: { select: { status: true } },
          unit: { include: { tower: { include: { project: { select: { id: true, isActive: true } } } } } },
        },
      })
      .then((row) => {
        if (!row) throw new NotFoundException('Reservation not found');
        return row;
      });
  }

  private expireHolds(tx: Prisma.TransactionClient, unitId: string, now: Date) {
    return tx.projectReservation.updateMany({ where: { unitId, status: 'HELD', holdUntil: { lte: now } }, data: { status: 'EXPIRED' } });
  }

  private audit(tx: Prisma.TransactionClient, user: RequestUser, organizationId: string, action: string, entity: string, entityId: string) {
    return tx.auditLog.create({ data: { actorId: user.id, actorRole: user.role, organizationId, action, entity, entityId } });
  }
}
