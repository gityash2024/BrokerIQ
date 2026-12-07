import type { Prisma } from '@prisma/client';

export const pendingSurvey: Prisma.InventoryItemWhereInput = { sourceType: 'SURVEY', status: 'DRAFT' };
export const surveyQueue: Prisma.InventoryItemWhereInput = { OR: [pendingSurvey, { surveyReopenedAt: { not: null } }] };
export const pendingSurveySector: Prisma.InventoryItemWhereInput = {
  AND: [surveyQueue, { surveyNoAnswerAt: null }, { availability: { notIn: ['AVAILABLE', 'RENTED'] } }, { status: { not: 'RENTED' } }],
};
