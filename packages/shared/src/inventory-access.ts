import { z } from 'zod';

export const INVENTORY_ACCESS_RECIPIENT_LIMIT = 30;
export const inventoryAccessCapabilitiesSchema = z.object({
  version: z.literal(1),
  accessModes: z.array(z.enum(['FULL', 'HALF'])),
  sectorMode: z.literal('FULL'),
  halfMediaReview: z.boolean(),
});

export const inventoryAccessDurationSchema = z.number().int().min(1).max(168).default(12);
const accessOptions = {
  agentIds: z.array(z.string().min(1).max(100)).min(1).max(INVENTORY_ACCESS_RECIPIENT_LIMIT),
  durationHours: inventoryAccessDurationSchema,
  editAllowed: z.boolean().default(false),
};
export const inventoryAccessModeSchema = z.enum(['HALF', 'FULL']);
export type InventoryAccessMode = z.infer<typeof inventoryAccessModeSchema>;
export const inventoryAccessGrantSchema = z
  .object({ ...accessOptions, accessMode: inventoryAccessModeSchema.default('FULL'), expectedRevision: z.number().int().positive().optional() })
  .strict();
export const inventorySectorAccessPreviewSchema = z
  .object({
    sector: z.string().trim().min(1).max(200),
    scope: z.enum(['SECTOR', 'SURVEY_PENDING']).default('SECTOR'),
    durationHours: z.coerce.number().int().min(1).max(168).default(12),
  })
  .strict();
export const inventorySectorAccessGrantSchema = inventorySectorAccessPreviewSchema
  .extend({
    ...accessOptions,
    requestId: z.string().uuid().optional(),
    previewToken: z.string().min(1).max(4096).optional(),
    selectionVersion: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const inventoryAccessReviewSchema = z
  .object({
    action: z.enum(['approve', 'reject', 'revoke']),
    accessMode: inventoryAccessModeSchema.default('FULL'),
    expectedUpdatedAt: z.string().datetime(),
    durationHours: inventoryAccessDurationSchema,
    editAllowed: z.boolean().default(false),
  })
  .strict();
export type InventoryAccessGrant = z.infer<typeof inventoryAccessGrantSchema>;
export type InventorySectorAccessGrant = z.infer<typeof inventorySectorAccessGrantSchema>;
export type InventorySectorAccessScope = z.infer<typeof inventorySectorAccessPreviewSchema>['scope'];
export type InventoryAccessReview = z.infer<typeof inventoryAccessReviewSchema>;
export type InventorySectorAccessPreview = {
  previewToken: string;
  requestId: string;
  serverTime: string;
  expiresAt: string;
  sector: string;
  scope: InventorySectorAccessScope;
  inventoryCount: number;
  selectionVersion: string;
  agents: { id: string; name: string }[];
};

export const inventorySectorAccessChangeSchema = z
  .object({
    action: z.enum(['revoke', 'extend']),
    expectedRevision: z.number().int().positive(),
    durationHours: inventoryAccessDurationSchema,
  })
  .strict();
export type InventorySectorAccessChange = z.infer<typeof inventorySectorAccessChangeSchema>;

export const inventoryHalfMediaReviewSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    privacyReviewed: z.literal(true),
    media: z.array(z.object({ url: z.string().url().max(2000), kind: z.enum(['PHOTO', 'VIDEO']), reviewToken: z.string().min(1).max(6000) }).strict()).max(60),
  })
  .strict();
export type InventoryHalfMediaReview = z.infer<typeof inventoryHalfMediaReviewSchema>;
