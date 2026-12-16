import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { normalizeIndianPhone, type ServiceCustomerAction, type ServiceStaffAction } from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
import { MailService } from '../../core/mail/mail.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';

type ServiceRequestInput = {
  partnerId: string;
  listingId?: string | null;
  name: string;
  phone: string;
  preferredDate?: Date | null;
  notes?: string | null;
  clientKey?: string;
};
type LegacyStatus = 'NEW' | 'CONTACTED' | 'DONE' | 'SPAM';
const CLOSED = new Set(['DONE', 'CANCELLED', 'SPAM']);
const quoteSelect = { version: true, amountPaise: true, details: true, partnerId: true, partnerName: true, createdAt: true, acceptedAt: true } as const;
const include = {
  partner: { select: { id: true, name: true, category: true } },
  quotes: { orderBy: { version: 'desc' }, take: 1, select: quoteSelect },
  timeline: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 80, select: { id: true, action: true, author: true, note: true, createdAt: true } },
} satisfies Prisma.ServiceRequestInclude;
const escape = (value: string) => value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

@Injectable()
export class MoveInServicesService {
  private readonly logger = new Logger(MoveInServicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  partners(category?: string, localityId?: string) {
    return this.prisma.servicePartner.findMany({
      where: {
        isActive: true,
        visibility: 'PUBLIC',
        ...(category ? { category } : {}),
        ...(localityId ? { OR: [{ localityIds: { isEmpty: true } }, { localityIds: { has: localityId } }] } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, category: true, name: true, logoUrl: true, description: true, offer: true, website: true },
    });
  }

  async request(user: RequestUser, input: ServiceRequestInput) {
    const { partnerId, clientKey } = input;
    const details = {
      partnerId,
      userId: user.id,
      listingId: input.listingId || null,
      name: input.name,
      phone: normalizeIndianPhone(input.phone) ?? input.phone,
      preferredDate: input.preferredDate ?? null,
      notes: input.notes ?? null,
    };
    const { row, partner } = await this.prisma.$transaction(async (tx) => {
      if (clientKey) {
        await this.lock(tx, user.id + ':' + clientKey);
        const found = await tx.serviceRequest.findUnique({ where: { userId_clientKey: { userId: user.id, clientKey } } });
        if (found) {
          const same =
            found.partnerId === details.partnerId &&
            found.listingId === details.listingId &&
            found.name === details.name &&
            found.phone === details.phone &&
            found.preferredDate?.getTime() === details.preferredDate?.getTime() &&
            found.notes === details.notes;
          if (!same) throw new ConflictException('This request was already submitted with different details');
          return { row: found, partner: null };
        }
      }
      const partner = await tx.servicePartner.findFirst({ where: { id: partnerId, isActive: true, visibility: 'PUBLIC' } });
      if (!partner) throw new NotFoundException('Partner नहीं मिला');
      if (details.listingId) {
        const listing = await tx.listing.findFirst({
          where: {
            id: details.listingId,
            deletedAt: null,
            OR: [{ status: 'ACTIVE' }, { postedById: user.id }],
          },
          select: { id: true },
        });
        if (!listing) throw new NotFoundException('Listing not available');
      }
      const row = await tx.serviceRequest.create({
        data: {
          ...details,
          clientKey,
          timeline: { create: { action: 'requested', author: 'CUSTOMER', actorId: user.id } },
        },
      });
      return { row, partner };
    });
    if (!partner) return row;
    if (partner.email) {
      const preferred = details.preferredDate ? '<br/>Date: ' + details.preferredDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '';
      await this.mail
        .send({
          to: partner.email,
          subject: 'BrokerIQ: new move-in service request',
          html: `<p>BrokerIQ से नई request (${partner.category}):</p><p><b>${escape(details.name)}</b><br/>${escape(details.phone)}${preferred}${details.notes ? '<br/>' + escape(details.notes) : ''}</p>`,
        })
        .catch((error) => this.logger.warn('Partner request email failed', error));
    }
    const staff = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' }, select: { id: true } });
    await this.notifications
      .notify(
        staff.map(({ id }) => id),
        {
          kind: 'SERVICE_REQUEST',
          title: 'New move-in service request',
          body: partner.name,
          link: '/admin/services',
          push: false,
        },
      )
      .catch((error) => this.logger.warn('Staff notification failed', error));
    return row;
  }

  async requests(userId?: string) {
    const records = await this.prisma.serviceRequest.findMany({
      where: { archivedAt: null, ...(userId ? { userId } : {}) },
      include,
      take: userId ? 80 : 300,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    return records.map(({ quotes, ...request }) => ({ ...request, quote: quotes[0] ?? null }));
  }

  async customerAction(user: RequestUser, id: string, input: ServiceCustomerAction) {
    const record = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const request = await tx.serviceRequest.findFirst({ where: { id, userId: user.id, archivedAt: null }, include });
      if (!request) throw new NotFoundException('Service request not found');
      const quote = request.quotes[0];
      if (input.action === 'message') {
        if (request.status === 'SPAM') throw new ConflictException('This request is closed');
        await this.record(tx, id, user, 'CUSTOMER', 'message', input.note);
        await tx.serviceRequest.update({ where: { id }, data: { updatedAt: new Date() } });
      } else if (input.action === 'cancel') {
        if (request.status === 'CANCELLED') return request;
        if (CLOSED.has(request.status) || request.status === 'IN_PROGRESS') throw new ConflictException('Contact support about this request');
        await this.change(tx, id, user, 'CUSTOMER', 'CANCELLED', 'cancelled', { slot: null }, input.note);
      } else {
        if (!quote || quote.version !== input.version) throw new ConflictException('The quote changed. Review the latest version');
        if (quote.acceptedAt && ['ACCEPTED', 'SCHEDULED', 'IN_PROGRESS', 'DONE'].includes(request.status)) return request;
        if (request.status !== 'QUOTED') throw new ConflictException('This quote is not available for acceptance');
        await tx.serviceRequestQuote.update({ where: { requestId_version: { requestId: id, version: quote.version } }, data: { acceptedAt: new Date() } });
        await this.change(tx, id, user, 'CUSTOMER', 'ACCEPTED', 'accepted', {}, 'Quote version ' + quote.version);
      }
      return tx.serviceRequest.findUniqueOrThrow({ where: { id }, include });
    });
    const { quotes, ...request } = record;
    return { ...request, quote: quotes[0] ?? null };
  }

  async staffAction(actor: RequestUser, id: string, input: ServiceStaffAction) {
    const { record, title } = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const request = await tx.serviceRequest.findFirst({ where: { id, archivedAt: null }, include });
      if (!request) throw new NotFoundException('Service request not found');
      const current = request.quotes[0];
      let title: string;
      if (input.action === 'message') {
        if (request.status === 'SPAM') throw new ConflictException('This request is closed');
        await this.record(tx, id, actor, 'STAFF', 'message', input.note);
        await tx.serviceRequest.update({ where: { id }, data: { updatedAt: new Date() } });
        title = 'Move-in service support replied';
      } else {
        if (CLOSED.has(request.status)) throw new ConflictException('This request is closed');
        switch (input.action) {
          case 'quote': {
            const vendor = await tx.servicePartner.findFirst({ where: { id: input.partnerId ?? current?.partnerId ?? request.partnerId, isActive: true } });
            if (!vendor) throw new NotFoundException('Partner not available');
            if (current && current.partnerId === vendor.id && input.amountPaise === current.amountPaise && input.details === current.details)
              return { record: request, title: null };
            const version = (current?.version ?? 0) + 1;
            await tx.serviceRequestQuote.create({
              data: {
                requestId: id,
                version,
                amountPaise: input.amountPaise,
                details: input.details,
                partnerId: vendor.id,
                partnerName: vendor.name,
                createdById: actor.id,
              },
            });
            await this.change(tx, id, actor, 'STAFF', 'QUOTED', 'quoted', { slot: null }, 'Quote version ' + version);
            title = 'Review your move-in service quote';
            break;
          }
          case 'schedule': {
            this.requireStatus(request.status, 'ACCEPTED', 'SCHEDULED');
            if (!current?.acceptedAt) throw new ConflictException('Customer acceptance is required');
            const slot = new Date(input.slot);
            if (slot <= new Date()) throw new BadRequestException('Select a future appointment time');
            if (request.status === 'SCHEDULED' && slot.getTime() === request.slot?.getTime() && !input.note) return { record: request, title: null };
            await this.change(tx, id, actor, 'STAFF', 'SCHEDULED', 'scheduled', { slot }, input.note);
            title = 'Your move-in service is scheduled';
            break;
          }
          case 'begin':
            this.requireStatus(request.status, 'SCHEDULED');
            await this.change(tx, id, actor, 'STAFF', 'IN_PROGRESS', 'started', {}, input.note);
            title = 'Your move-in service has started';
            break;
          case 'complete':
            this.requireStatus(request.status, 'IN_PROGRESS');
            await this.change(tx, id, actor, 'STAFF', 'DONE', 'completed', {}, input.note);
            title = 'Your move-in service is complete';
            break;
          case 'contact':
            this.requireStatus(request.status, 'NEW');
            await this.change(tx, id, actor, 'STAFF', 'CONTACTED', 'contacted', {}, input.note);
            title = 'An update on your move-in request';
            break;
          case 'cancel':
            await this.change(tx, id, actor, 'STAFF', 'CANCELLED', 'cancelled', { slot: null }, input.note);
            title = 'Your move-in service was cancelled';
            break;
        }
      }
      return { record: await tx.serviceRequest.findUniqueOrThrow({ where: { id }, include }), title };
    });
    if (title) {
      await this.notifications
        .notify(record.userId, { kind: 'SERVICE_REQUEST', title, link: '/user/account/services' })
        .catch((error) => this.logger.warn('Customer service notification failed', error));
    }
    const { quotes, ...request } = record;
    return { ...request, quote: quotes[0] ?? null };
  }

  async legacyAction(actor: RequestUser, id: string, status?: LegacyStatus) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const row = await tx.serviceRequest.findFirst({
        where: { id, archivedAt: null },
        select: { status: true, _count: { select: { quotes: true } } },
      });
      if (!row) throw new NotFoundException('Service request not found');
      if (row._count.quotes || !['NEW', 'CONTACTED', 'DONE', 'SPAM'].includes(row.status)) {
        throw new ConflictException('Manage this request through its service actions');
      }
      if (status) return this.change(tx, id, actor, 'STAFF', status, 'legacy-status', {}, status);
      await this.change(tx, id, actor, 'STAFF', 'CANCELLED', 'archived', { archivedAt: new Date() });
      return { ok: true };
    });
  }

  private async lock(tx: Prisma.TransactionClient, key: string) {
    const scope = 'move-in-services:' + key;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope}))`;
  }

  private requireStatus(actual: string, ...allowed: string[]) {
    if (!allowed.includes(actual)) throw new ConflictException('This action is not available for the current request status');
  }

  private record(tx: Prisma.TransactionClient, requestId: string, actor: RequestUser, author: 'STAFF' | 'CUSTOMER', action: string, note?: string) {
    return tx.serviceRequestEvent.create({ data: { requestId, actorId: actor.id, author, action, note } });
  }

  private async change(
    tx: Prisma.TransactionClient,
    id: string,
    actor: RequestUser,
    author: 'STAFF' | 'CUSTOMER',
    status: string,
    action: string,
    data: Pick<Prisma.ServiceRequestUncheckedUpdateInput, 'slot' | 'archivedAt'>,
    note?: string,
  ) {
    await this.record(tx, id, actor, author, action, note);
    return tx.serviceRequest.update({ where: { id }, data: { ...data, status } });
  }
}
