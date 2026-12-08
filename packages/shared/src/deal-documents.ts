import { z } from 'zod';

export const dealDocumentUploadSchema = z.object({ contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) }).strict();
export const dealDocumentCreateSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    documentKey: z.string().min(1).max(200),
    replacesId: z.string().min(1).optional(),
    idempotencyKey: z.string().trim().min(8).max(100),
    expectedDealUpdatedAt: z.string().datetime().optional(),
  })
  .strict();
export type DealDocumentCreate = z.infer<typeof dealDocumentCreateSchema>;
export interface DealDocumentRecord {
  id: string;
  dealId: string;
  documentId: string;
  version: number;
  title: string;
  contentType: string;
  bytes: number;
  createdAt: string;
  createdById: string;
  supersedesId: string | null;
  previewUrl: string;
}
export interface DealDocumentHistory {
  items: DealDocumentRecord[];
  dealUpdatedAt: string;
  nextCursor: string | null;
}
export interface DealDocumentUpload {
  documentKey: string;
  uploadUrl: string;
  headers: Record<string, string>;
  maxBytes: number;
  method: 'PUT';
}
export interface DealInventoryOption {
  id: string;
  propertyCode: string;
  sector: string | null;
  propertyType: string | null;
  bhk: number | null;
  floor: string | null;
  unitLabel: string | null;
  detailAccessMode: 'HALF' | 'FULL' | null;
}
