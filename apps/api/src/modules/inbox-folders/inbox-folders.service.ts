import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Channel } from '@prisma/client';
import { normalizedInboxFolderName, type InboxFolderScope } from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
import { PrismaService } from '../../prisma/prisma.service';
import { inboxChannelWhere } from '../whatsapp/inbox-scope';

export function personalInboxFolderWhere(userId: string, folder?: string): Prisma.ConversationWhereInput {
  if (!folder) return {};
  return folder === 'UNFILED'
    ? { folderEntries: { none: { userId, folder: { deletedAt: null } } } }
    : { folderEntries: { some: { userId, folderId: folder, folder: { deletedAt: null, userId } } } };
}

@Injectable()
export class InboxFoldersService {
  constructor(private readonly db: PrismaService) {}
  visibleWhere(actor: RequestUser, scope: InboxFolderScope, channel?: Channel): Prisma.ConversationWhereInput {
    if (scope === 'PERSONAL') {
      if (channel && channel !== 'CHAT') throw new BadRequestException('Personal messages use website chat');
      return { channel: 'CHAT', userId: actor.id };
    }
    if (!actor.orgId || !['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'].includes(actor.role)) throw new ForbiddenException('Firm Inbox access required');
    const channels: Channel[] = channel ? [channel] : ['WHATSAPP', 'CHAT', 'SMS', 'EMAIL'];
    return { OR: channels.map((value) => inboxChannelWhere(actor.orgId!, actor, value)) };
  }
  async assertOwned(userId: string, folder?: string | null) {
    if (!folder || folder === 'UNFILED') return;
    const found = await this.db.inboxFolder.findFirst({ where: { id: folder, userId, deletedAt: null } });
    if (!found) throw new NotFoundException('This personal folder is unavailable');
    return found;
  }
  async list(actor: RequestUser, scope: InboxFolderScope, channel?: Channel) {
    const visible = this.visibleWhere(actor, scope, channel);
    const [folders, counts, allCount, unfiledCount] = await this.db.$transaction(
      [
        this.db.inboxFolder.findMany({ where: { userId: actor.id, deletedAt: null }, orderBy: [{ position: 'asc' }, { id: 'asc' }] }),
        this.db.inboxFolderEntry.groupBy({
          by: ['folderId'],
          orderBy: { folderId: 'asc' },
          where: { userId: actor.id, folder: { deletedAt: null }, conversation: visible },
          _count: { _all: true },
        }),
        this.db.conversation.count({ where: visible }),
        this.db.conversation.count({ where: { AND: [visible, personalInboxFolderWhere(actor.id, 'UNFILED')] } }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      folders: folders.map((folder) => ({
        id: folder.id,
        name: folder.name,
        color: folder.color,
        position: folder.position,
        revision: folder.revision,
        count: (() => {
          const count = counts.find((count) => count.folderId === folder.id)?._count;
          return (typeof count === 'object' ? count?._all : 0) || 0;
        })(),
      })),
      allCount,
      unfiledCount,
    };
  }
  private async mutation<T>(userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inbox-folders:${userId}`}))`;
        return fn(tx);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('A folder with this name already exists');
      throw error;
    }
  }
  async create(actor: RequestUser, body: { name: string; color: string }) {
    const normalizedName = normalizedInboxFolderName(body.name);
    if (['all', 'all chats', 'unfiled'].includes(normalizedName)) throw new BadRequestException('Choose a name other than All chats or Unfiled');
    return this.mutation(actor.id, async (tx) => {
      const folders = await tx.inboxFolder.findMany({ where: { userId: actor.id, deletedAt: null }, select: { position: true } });
      if (folders.length >= 50) throw new BadRequestException('Up to 50 personal folders are supported');
      return tx.inboxFolder.create({
        data: {
          userId: actor.id,
          name: body.name,
          normalizedName,
          color: body.color,
          position: folders.reduce((max, folder) => Math.max(max, folder.position + 1), 0),
        },
      });
    });
  }
  async update(actor: RequestUser, id: string, body: { name: string; color: string; revision: number }) {
    const normalizedName = normalizedInboxFolderName(body.name);
    if (['all', 'all chats', 'unfiled'].includes(normalizedName)) throw new BadRequestException('Choose another folder name');
    return this.mutation(actor.id, async (tx) => {
      const folder = await tx.inboxFolder.findFirst({ where: { id, userId: actor.id, deletedAt: null } });
      if (!folder) throw new NotFoundException();
      if (folder.revision !== body.revision) throw new ConflictException('This folder changed on another device. Refresh before editing.');
      return tx.inboxFolder.update({ where: { id }, data: { name: body.name, normalizedName, color: body.color, revision: { increment: 1 } } });
    });
  }
  async archive(actor: RequestUser, id: string, revision: number) {
    return this.mutation(actor.id, async (tx) => {
      const folder = await tx.inboxFolder.findFirst({ where: { id, userId: actor.id, deletedAt: null } });
      if (!folder) throw new NotFoundException();
      if (folder.revision !== revision) throw new ConflictException('Folder changed. Refresh before removing it.');
      await tx.inboxFolder.update({ where: { id }, data: { deletedAt: new Date(), revision: { increment: 1 } } });
      return { ok: true, chatsPreserved: true };
    });
  }
  async assignments(actor: RequestUser, scope: InboxFolderScope, conversationIds: string[]) {
    const ids = [...new Set(conversationIds)];
    const visible = this.visibleWhere(actor, scope);
    if ((await this.db.conversation.count({ where: { AND: [visible, { id: { in: ids } }] } })) !== ids.length)
      throw new NotFoundException('One or more conversations are no longer accessible');
    const rows = await this.db.inboxFolderEntry.findMany({
      where: { userId: actor.id, conversationId: { in: ids }, folder: { deletedAt: null } },
      select: { conversationId: true, folderId: true },
    });
    return { assignments: Object.fromEntries(ids.map((id) => [id, rows.find((row) => row.conversationId === id)?.folderId || null])) };
  }
  async move(
    actor: RequestUser,
    body: { scope: InboxFolderScope; conversationIds: string[]; folderId: string | null; expectedFolders?: Record<string, string | null> },
  ) {
    const ids = [...new Set(body.conversationIds)],
      visible = this.visibleWhere(actor, body.scope);
    if (body.folderId === 'UNFILED') throw new BadRequestException('Use an empty destination to remove a custom folder');
    return this.mutation(actor.id, async (tx) => {
      if (body.folderId && !(await tx.inboxFolder.findFirst({ where: { id: body.folderId, userId: actor.id, deletedAt: null } })))
        throw new NotFoundException('Personal folder unavailable');
      if ((await tx.conversation.count({ where: { AND: [visible, { id: { in: ids } }] } })) !== ids.length)
        throw new NotFoundException('One or more conversations are no longer accessible');
      if (body.expectedFolders) {
        const current = await tx.inboxFolderEntry.findMany({
          where: { userId: actor.id, conversationId: { in: ids }, folder: { deletedAt: null } },
          select: { conversationId: true, folderId: true },
        });
        if (
          ids.some(
            (id) =>
              Object.prototype.hasOwnProperty.call(body.expectedFolders, id) &&
              (current.find((entry) => entry.conversationId === id)?.folderId || null) !== body.expectedFolders![id],
          )
        )
          throw new ConflictException('A chat was moved on another device. Refresh before moving it again.');
      }
      await tx.inboxFolderEntry.deleteMany({ where: { userId: actor.id, conversationId: { in: ids } } });
      if (body.folderId)
        await tx.inboxFolderEntry.createMany({ data: ids.map((conversationId) => ({ userId: actor.id, conversationId, folderId: body.folderId! })) });
      return { ok: true, moved: ids.length, folderId: body.folderId, chatsPreserved: true };
    });
  }
}
