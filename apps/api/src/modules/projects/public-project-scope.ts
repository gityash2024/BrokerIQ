import type { Prisma } from '@prisma/client';

export const publishedProjectScope = {
  isActive: true,
  AND: [{ OR: [{ organizationId: null }, { organization: { status: 'ACTIVE' } }] }],
} satisfies Prisma.ProjectWhereInput;
