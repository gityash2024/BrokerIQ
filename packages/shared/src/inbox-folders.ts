import { z } from 'zod';
export const INBOX_FOLDER_COLORS = ['#6366f1', '#059669', '#0891b2', '#d97706', '#dc2626', '#9333ea'] as const;
const folderName = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Use a visible folder name');
export const inboxFolderInputSchema = z.object({
  name: folderName,
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .default('#6366f1'),
});
export const inboxFolderUpdateSchema = inboxFolderInputSchema.extend({ revision: z.number().int().positive() });
export const inboxFolderScopeSchema = z.enum(['BROKER', 'PERSONAL']);
export type InboxFolderScope = z.infer<typeof inboxFolderScopeSchema>;
export const inboxFolderQuerySchema = z.object({
  scope: inboxFolderScopeSchema.default('BROKER'),
  channel: z.enum(['WHATSAPP', 'CHAT', 'SMS', 'EMAIL']).optional(),
});
export const inboxFolderMoveSchema = z.object({
  scope: inboxFolderScopeSchema.default('BROKER'),
  conversationIds: z.array(z.string().min(1)).min(1).max(1000),
  folderId: z.string().min(1).nullable(),
  expectedFolders: z.record(z.string(), z.string().nullable()).optional(),
});
export const inboxFolderAssignmentsSchema = z.object({
  scope: inboxFolderScopeSchema.default('BROKER'),
  conversationIds: z.array(z.string().min(1)).max(1000),
});
export type PersonalInboxFolder = { id: string; name: string; color: string; position: number; revision: number; count: number };
export type PersonalInboxFolders = { folders: PersonalInboxFolder[]; allCount: number; unfiledCount: number };
export function normalizedInboxFolderName(name: string) {
  return name.normalize('NFKC').trim().toLocaleLowerCase('en');
}
export function inboxFolderDropTarget(rects: Record<string, { x: number; y: number; width: number; height: number }>, x: number, y: number) {
  return (
    Object.entries(rects).find(
      ([, rect]) => rect.width > 0 && rect.height > 0 && x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height,
    )?.[0] ?? null
  );
}
