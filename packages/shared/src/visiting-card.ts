import { z } from 'zod';
import { normalizeIndianPhone } from './utils';

const optionalText = (max: number) => z.string().trim().max(max).nullish();
const optionalPhone = z
  .string()
  .trim()
  .max(25)
  .refine((value) => !value || normalizeIndianPhone(value) !== null, 'Enter a valid public mobile number')
  .nullish();
export const visitingCardSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  displayName: optionalText(80),
  title: optionalText(60),
  about: optionalText(360),
  specialties: z.array(z.string().trim().min(1).max(48)).max(5).default([]),
  localityIds: z.array(z.string().min(1).max(100)).max(8).default([]),
  contactPhone: optionalPhone,
  contactWhatsApp: optionalPhone,
  contactEmail: z
    .string()
    .trim()
    .max(150)
    .refine((value) => !value || z.email().safeParse(value).success, 'Enter a valid public email')
    .nullish(),
});
export type VisitingCardSettings = z.output<typeof visitingCardSettingsSchema>;

export interface VisitingCardSettingsView {
  scope: 'me' | 'firm';
  editable: boolean;
  url: string;
  qrUrl: string;
  contactUrl: string;
  profileName: string;
  profileTitle: string;
  publicFirmContacts: { phone: string | null; whatsapp: string | null; email: string | null };
  localities: { id: string; name: string }[];
  settings: VisitingCardSettings;
}
