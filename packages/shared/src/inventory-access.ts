import { z } from 'zod';

export const inventoryAccessDurationSchema = z.number().int().min(1).max(168).default(12);
const accessOptions = {
  agentIds: z.array(z.string().min(1).max(100)).min(1).max(30),
  durationHours: inventoryAccessDurationSchema,
  editAllowed: z.boolean().default(false),
};
export const inventoryAccessGrantSchema = z.object(accessOptions).strict();
export const inventorySectorAccessPreviewSchema = z.object({ sector: z.string().trim().min(1).max(200) }).strict();
export const inventorySectorAccessGrantSchema = inventorySectorAccessPreviewSchema.extend({
  ...accessOptions,
  selectionVersion: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const inventoryAccessReviewSchema = z.object({
  action: z.enum(['approve', 'reject', 'revoke']),
  expectedUpdatedAt: z.string().datetime(),
  durationHours: inventoryAccessDurationSchema,
  editAllowed: z.boolean().default(false),
}).strict();
export type InventoryAccessGrant = z.infer<typeof inventoryAccessGrantSchema>;
export type InventorySectorAccessGrant = z.infer<typeof inventorySectorAccessGrantSchema>;
export type InventoryAccessReview = z.infer<typeof inventoryAccessReviewSchema>;
export type InventorySectorAccessPreview = { sector: string; inventoryCount: number; selectionVersion: string; agents: { id: string; name: string }[] };
