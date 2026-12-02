import { z } from 'zod';

export const KYC_REMINDER_FREQUENCIES = [
  { value: 'DAILY', label: 'Daily', days: 1 },
  { value: 'EVERY_3_DAYS', label: 'Every 3 days', days: 3 },
  { value: 'WEEKLY', label: 'Weekly', days: 7 },
  { value: 'FORTNIGHTLY', label: 'Every 15 days', days: 15 },
  { value: 'MONTHLY', label: 'Monthly', days: 30 },
] as const;
export const kycReminderChannelSchema = z.enum(['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP']);
export type KycReminderChannel = z.infer<typeof kycReminderChannelSchema>;
export const KYC_REMINDER_CHANNELS = [
  { value: 'IN_APP', label: 'In-app' },
  { value: 'PUSH', label: 'Mobile push' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
] as const;
const channels = z
  .array(kycReminderChannelSchema)
  .min(1)
  .max(4)
  .refine((values) => new Set(values).size === values.length && values.includes('IN_APP'), 'In-app notification is required; choose other channels as needed.');
export const kycReminderPreviewSchema = z
  .object({
    memberIds: z.array(z.string().min(1)).min(1).max(100),
    channels,
    mode: z.enum(['REMIND', 'REQUEST_DOCUMENTS']),
    reason: z.string().trim().max(500).default(''),
  })
  .refine((value) => value.mode !== 'REQUEST_DOCUMENTS' || value.reason.length >= 3, {
    path: ['reason'],
    message: 'Explain which documents or corrections are needed.',
  });
export const kycReminderScheduleSchema = z.object({
  enabled: z.boolean(),
  frequency: z.enum(['DAILY', 'EVERY_3_DAYS', 'WEEKLY', 'FORTNIGHTLY', 'MONTHLY']),
  channels,
});
export type KycReminderSchedule = z.infer<typeof kycReminderScheduleSchema>;
export type KycReminderPreview = {
  id: string;
  mode: 'REMIND' | 'REQUEST_DOCUMENTS';
  reason: string;
  expiresAt: string;
  message: string;
  recipients: {
    id: string;
    name: string;
    status: string;
    eligible: boolean;
    explanation?: string;
    channels: { channel: KycReminderChannel; ready: boolean; reason?: string; settingsPath?: string }[];
  }[];
};
export type KycWorkflowHistory = {
  nextCursor?: string | null;
  items: { id: string; createdAt: string; action: string; actorName: string; reason?: string; channel?: string; status?: string; message?: string }[];
};
export function kycReminderNextAt(frequency: KycReminderSchedule['frequency'], from = new Date()) {
  const next = new Date(from);
  if (frequency === 'MONTHLY') {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
  } else next.setUTCDate(next.getUTCDate() + KYC_REMINDER_FREQUENCIES.find((option) => option.value === frequency)!.days);
  return next;
}

export const KYC_CORRECTION_REASONS = [
  'Document photo is unclear',
  'Document details do not match',
  'Incorrect or incomplete document',
  'Face capture needs to be repeated',
  'Updated document required',
  'Other',
] as const;
export type KycMemberWorkflowStatus = {
  status: string;
  reminderNeeded: boolean;
  request: { reason: string; requestedAt: string } | null;
  lastReminder: {
    createdAt: string;
    status: string;
    channels: string[];
    message?: string;
    deliveries: { channel: string; status: string; message?: string }[];
  } | null;
  schedule: KycReminderSchedule & { nextRunAt: string | null; canEdit: boolean; source: string };
};
