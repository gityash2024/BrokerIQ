import type { Prisma } from '@prisma/client';

/** A request is bound to the current immutable submission; a new submission consumes it. */
export async function activeKycRequest(db: Pick<Prisma.TransactionClient, 'auditLog'>, userId: string, organizationId: string | null, documentIds: string[]) {
  const request = await db.auditLog.findFirst({
    where: { action: 'kyc.personal.request', entity: 'User', entityId: userId, organizationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const meta = request?.meta as { documentIds?: string[]; reason?: string } | null;
  if (!request || !meta?.documentIds || documentIds.length !== meta.documentIds.length || !documentIds.every((id) => meta.documentIds!.includes(id)))
    return null;
  return { id: request.id, reason: meta.reason || '', requestedAt: request.createdAt };
}
