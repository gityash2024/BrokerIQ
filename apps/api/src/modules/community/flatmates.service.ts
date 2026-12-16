import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { FlatmateConnect, FlatmateProfile, Prisma } from '@prisma/client';
import type { FlatmateMatchReason, FlatmateProfileInput, FlatmateReportInput, FlatmateResponse } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../../core/notifications/notifications.service';

const roomUsers = { status: 'ACTIVE', deletedAt: null } satisfies Prisma.UserWhereInput;
const profiles = { isActive: true, moderatedAt: null } satisfies Prisma.FlatmateProfileWhereInput;
const pair = (a: string, b: string) => [
  { fromUserId: a, toUserId: b },
  { fromUserId: b, toUserId: a },
];
const blocks = (a: string, b: string) => [
  { blockerId: a, blockedId: b },
  { blockerId: b, blockedId: a },
];
const otherUser = (userId: string, connection: FlatmateConnect) => (connection.fromUserId === userId ? connection.toUserId : connection.fromUserId);
const canDiscover = (profile: FlatmateProfile | null | undefined) => !!profile?.isActive && !profile.moderatedAt;

function match(a: FlatmateProfile, b: Omit<FlatmateProfile, 'moderatedAt'>): { score: number; reasons: FlatmateMatchReason[] } {
  if ((a.prefGender !== 'ANY' && a.prefGender !== b.gender) || (b.prefGender !== 'ANY' && b.prefGender !== a.gender)) {
    return { score: 0, reasons: [] };
  }
  const reasons: FlatmateMatchReason[] = [];
  let score = 38;
  if (a.lookingFor !== b.lookingFor) {
    score += 4;
    reasons.push('room');
  }
  if (a.localityIds.some((id) => b.localityIds.includes(id))) {
    score += 18;
    reasons.push('locality');
  } else if (!a.localityIds.length || !b.localityIds.length) {
    score += 8;
  }
  if (a.officeHub && a.officeHub === b.officeHub) {
    score += 10;
    reasons.push('office');
  }
  if (a.budgetMax != null && b.budgetMax != null && Math.max(a.budgetMin ?? 0, b.budgetMin ?? 0) <= Math.min(a.budgetMax, b.budgetMax)) {
    score += 11;
    reasons.push('budget');
  }
  if (a.moveInBy && b.moveInBy && Math.abs(a.moveInBy.getTime() - b.moveInBy.getTime()) <= 14 * 86_400_000) {
    score += 5;
    reasons.push('moveIn');
  }
  if (a.food === 'ANY' || b.food === 'ANY' || a.food === b.food) score += 5;
  if (a.food !== 'ANY' && a.food === b.food) reasons.push('food');
  const household = Number(a.smoking === b.smoking) + Number(a.drinking === b.drinking) + Number(a.pets === b.pets);
  score += 3 * household;
  if (household === 3) reasons.push('lifestyle');
  return { score, reasons };
}

function redactContact(value: string | null) {
  return (
    value
      ?.replace(/(?:https?:\/\/|www\.)\S+/gi, '[link hidden]')
      .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[email hidden]')
      .replace(/(?:\+?[\p{Nd}][ ().-]*){8,15}/gu, '[number hidden]') ?? null
  );
}

@Injectable()
export class FlatmatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  myProfile(userId: string) {
    return this.prisma.flatmateProfile.findUnique({ where: { userId } });
  }

  async upsertProfile(userId: string, input: FlatmateProfileInput) {
    const localityIds = [...new Set(input.localityIds)];
    if (localityIds.length !== (await this.prisma.locality.count({ where: { id: { in: localityIds } } }))) {
      throw new BadRequestException('Choose available localities');
    }
    return this.prisma.flatmateProfile.upsert({
      where: { userId },
      create: { ...input, localityIds, userId },
      update: { ...input, localityIds },
    });
  }

  async matches(userId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const me = await tx.flatmateProfile.findUnique({ where: { userId } });
        if (!me) throw new BadRequestException('पहले अपनी flatmate profile बनाएँ');
        if (!canDiscover(me)) return [];
        const blocked = await tx.flatmateBlock.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } });
        const excluded = [userId, ...blocked.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId))];
        const candidates = await tx.flatmateProfile.findMany({
          where: {
            ...profiles,
            userId: { notIn: excluded },
            prefGender: { in: ['ANY', me.gender] },
            ...(me.prefGender !== 'ANY' ? { gender: me.prefGender } : {}),
          },
          take: 500,
          orderBy: { updatedAt: 'desc' },
        });
        const candidateIds = candidates.map((profile) => profile.userId);
        const [users, connections] = await Promise.all([
          tx.user.findMany({ where: { ...roomUsers, id: { in: candidateIds } }, select: { id: true, name: true, avatarUrl: true, tenantVerifiedAt: true } }),
          tx.flatmateConnect.findMany({
            where: {
              status: { not: 'REVOKED' },
              OR: [
                { fromUserId: userId, toUserId: { in: candidateIds } },
                { toUserId: userId, fromUserId: { in: candidateIds } },
              ],
            },
            orderBy: { updatedAt: 'desc' },
          }),
        ]);
        const byId = new Map(users.map((user) => [user.id, user]));
        const byOther = new Map(connections.reverse().map((connection) => [otherUser(userId, connection), connection]));
        return candidates
          .flatMap(({ moderatedAt: _moderatedAt, ...profile }) => {
            const user = byId.get(profile.userId);
            if (!user) return [];
            const connection = byOther.get(profile.userId);
            return [
              {
                ...profile,
                about: redactContact(profile.about),
                occupation: redactContact(profile.occupation),
                ...match(me, profile),
                name: redactContact(user.name.split(' ')[0]) ?? 'Member',
                avatarUrl: user.avatarUrl,
                verified: !!user.tenantVerifiedAt,
                connection: connection ? { id: connection.id, status: connection.status, mine: connection.fromUserId === userId } : null,
              },
            ];
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 60);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async connect(userId: string, toUserId: string, message?: string | null) {
    if (toUserId === userId) throw new BadRequestException();
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockPair(tx, userId, toUserId);
      await this.assertAvailablePair(tx, userId, toUserId);
      const existing = await tx.flatmateConnect.findFirst({
        where: { status: { not: 'REVOKED' }, OR: pair(userId, toUserId) },
        orderBy: { updatedAt: 'desc' },
      });
      if (existing?.status === 'DECLINED') throw new ConflictException('This request was declined');
      if (existing?.status === 'PENDING' && existing.toUserId === userId) {
        return { connection: await tx.flatmateConnect.update({ where: { id: existing.id }, data: { status: 'ACCEPTED' } }), event: 'accepted' };
      }
      if (existing) return { connection: existing, event: null };
      const requestMessage = redactContact(message ?? null);
      const connection = await tx.flatmateConnect.upsert({
        where: { fromUserId_toUserId: { fromUserId: userId, toUserId } },
        create: { fromUserId: userId, toUserId, message: requestMessage },
        update: { id: randomUUID(), message: requestMessage, status: 'PENDING' },
      });
      return { connection, event: 'requested' };
    });
    if (result.event) await this.notify(toUserId, result.event === 'accepted');
    return result.connection;
  }

  async respond(userId: string, id: string, status: FlatmateResponse) {
    const request = await this.prisma.flatmateConnect.findUnique({ where: { id } });
    if (!request || request.toUserId !== userId) throw new ForbiddenException();
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockPair(tx, userId, request.fromUserId);
      const current = await tx.flatmateConnect.findUnique({ where: { id } });
      if (!current) throw new ConflictException('This request has already been closed');
      if (current.status === status) return { updated: current, notify: false };
      if (current.status !== 'PENDING') throw new ConflictException('This request has already been closed');
      if (status === 'ACCEPTED') await this.assertAvailablePair(tx, userId, request.fromUserId);
      const updated = await tx.flatmateConnect.update({ where: { id }, data: { status } });
      return { updated, notify: status === 'ACCEPTED' };
    });
    if (result.notify) await this.notify(request.fromUserId, true);
    return result.updated;
  }

  async connections(userId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.flatmateConnect.findMany({
          where: { status: { not: 'REVOKED' }, OR: [{ fromUserId: userId }, { toUserId: userId }] },
          orderBy: { updatedAt: 'desc' },
        });
        const ids = rows.map((row) => otherUser(userId, row));
        const [users, visibleProfiles] = await Promise.all([
          tx.user.findMany({ where: { ...roomUsers, id: { in: ids } }, select: { id: true, name: true, avatarUrl: true, phone: true } }),
          tx.flatmateProfile.findMany({ where: { userId: { in: [userId, ...ids] }, moderatedAt: null }, select: { userId: true } }),
        ]);
        const visible = new Set(visibleProfiles.map((row) => row.userId));
        const byId = new Map(users.map((user) => [user.id, user]));
        return rows.flatMap((row) => {
          const id = otherUser(userId, row);
          const user = byId.get(id);
          if (!user || !visible.has(id) || !visible.has(userId)) return [];
          const connected = row.status === 'ACCEPTED';
          return [
            {
              id: row.id,
              status: row.status,
              incoming: row.toUserId === userId,
              message: redactContact(row.message),
              other: {
                id,
                name: connected ? user.name : (redactContact(user.name.split(' ')[0]) ?? 'Member'),
                avatarUrl: user.avatarUrl,
                phone: connected ? user.phone : null,
              },
            },
          ];
        });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async blocked(userId: string) {
    const rows = await this.prisma.flatmateBlock.findMany({
      where: { blockerId: userId, blocked: roomUsers },
      orderBy: { createdAt: 'desc' },
      select: { blocked: { select: { id: true, name: true } } },
    });
    return rows.map(({ blocked: user }) => ({ id: user.id, name: redactContact(user.name.split(' ')[0]) ?? 'Member' }));
  }

  async block(userId: string, targetId: string) {
    if (userId === targetId) throw new BadRequestException();
    await this.prisma.$transaction(async (tx) => {
      await this.lockPair(tx, userId, targetId);
      const target = await tx.flatmateProfile.findUnique({ where: { userId: targetId } });
      if (!target) throw new NotFoundException();
      await tx.flatmateBlock.upsert({
        where: { blockerId_blockedId: { blockerId: userId, blockedId: targetId } },
        create: { blockerId: userId, blockedId: targetId },
        update: {},
      });
      await tx.flatmateConnect.updateMany({ where: { OR: pair(userId, targetId), status: { not: 'REVOKED' } }, data: { status: 'REVOKED' } });
    });
    return { ok: true };
  }

  async unblock(userId: string, targetId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockPair(tx, userId, targetId);
      await tx.flatmateBlock.deleteMany({ where: { blockerId: userId, blockedId: targetId } });
    });
    return { ok: true };
  }

  async report(userId: string, targetId: string, input: FlatmateReportInput) {
    if (userId === targetId) throw new BadRequestException();
    return this.prisma.$transaction(async (tx) => {
      await this.lockPair(tx, userId, targetId);
      const target = await tx.flatmateProfile.findUnique({ where: { userId: targetId } });
      const known = await tx.flatmateConnect.findFirst({ where: { OR: pair(userId, targetId) }, select: { id: true } });
      if (!target || (!known && !canDiscover(target))) throw new NotFoundException();
      const where = { type: 'FLATMATE', targetId: target.id, reporterId: userId, status: 'OPEN' as const };
      const report = await tx.contentReport.findFirst({ where, select: { id: true } });
      return report ?? tx.contentReport.create({ data: { ...where, ...input }, select: { id: true } });
    });
  }

  private async lockPair(tx: Prisma.TransactionClient, a: string, b: string) {
    const key = ['flatmates', ...[a, b].sort()].join(':');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }

  private async assertAvailablePair(tx: Prisma.TransactionClient, a: string, b: string) {
    const [activeUsers, activeProfiles, block] = await Promise.all([
      tx.user.count({ where: { ...roomUsers, id: { in: [a, b] } } }),
      tx.flatmateProfile.count({ where: { ...profiles, userId: { in: [a, b] } } }),
      tx.flatmateBlock.findFirst({ where: { OR: blocks(a, b) }, select: { blockerId: true } }),
    ]);
    if (activeUsers !== 2 || activeProfiles !== 2 || block) throw new BadRequestException('Profile उपलब्ध नहीं');
  }

  private notify(userId: string, accepted: boolean) {
    return this.notifications.notify(userId, {
      kind: accepted ? 'FLATMATE_ACCEPTED' : 'FLATMATE_REQUEST',
      title: accepted ? 'Flatmate request accepted' : 'New flatmate request',
      link: '/user/account/flatmates',
    });
  }
}
