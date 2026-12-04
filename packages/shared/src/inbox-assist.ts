import { z } from 'zod';

export const inboxAssistInput = z.object({
  conversationId: z.string().min(1).max(100),
  action: z.enum(['rewrite', 'followup']),
  draft: z.string().max(20000).default(''),
  style: z.enum(['clear', 'professional', 'short', 'hindi', 'english']).default('clear'),
});
export const inboxAssistResult = z.object({
  text: z.string().max(20000),
  suggestion: z
    .object({
      kind: z.enum(['CALL', 'WHATSAPP', 'EMAIL', 'VISIT']),
      note: z.string().max(1000),
      dueAt: z.string().datetime({ offset: true }).nullable(),
      evidence: z.string().max(600),
    })
    .nullable(),
});
export type InboxAssistResult = z.infer<typeof inboxAssistResult>;

/** Merge only into the exact draft the request saw; concurrent typing must survive. */
export function appendDictation(draft: string, transcript: string) {
  return [draft.trimEnd(), transcript.trim()].filter(Boolean).join('\n');
}
