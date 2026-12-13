import { z } from 'zod';

export const inventoryClientLinkSchema = z
  .object({
    properties: z
      .array(z.object({ id: z.string().min(1).max(64), expectedRevision: z.number().int().positive() }).strict())
      .min(1)
      .max(20)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, 'Select each property once'),
    mediaMode: z.enum(['BOTH', 'PHOTOS', 'VIDEOS', 'DETAILS']).default('BOTH'),
    validityDays: z.number().int().min(1).max(30).default(7),
    clientMutationId: z.string().uuid(),
  })
  .strict();
export type InventoryClientLinkInput = z.infer<typeof inventoryClientLinkSchema>;
export type ClientLinkProperty = {
  key: string;
  propertyCode: string;
  caption: string;
  facts: { label: string; value: string }[];
  photoCount: number;
  videoCount: number;
  photos: string[];
  videos: string[];
};
export type ClientLinkPreview = {
  properties: ClientLinkProperty[];
  validityDays: number;
  mediaMode: InventoryClientLinkInput['mediaMode'];
  reviewRequired: { propertyCode: string; inventoryId: string }[];
};
export type InventoryClientLink = {
  id: string;
  url: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  propertyCount: number;
  mediaMode: string;
  canRevoke: boolean;
};
export type PublicInventoryClientLink = { expiresAt: string; properties: ClientLinkProperty[] };
