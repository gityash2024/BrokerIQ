import { z } from 'zod';

export const flatmateProfileSchema = z
  .object({
    lookingFor: z.enum(['FLATMATE', 'ROOM']),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
    prefGender: z.enum(['MALE', 'FEMALE', 'ANY']).default('ANY'),
    age: z.number().int().min(16).max(90).optional().nullable(),
    budgetMin: z.number().min(0).optional().nullable(),
    budgetMax: z.number().min(0).optional().nullable(),
    localityIds: z.array(z.string()).max(10).default([]),
    officeHub: z.string().max(40).optional().nullable(),
    food: z.enum(['VEG', 'NONVEG', 'ANY']).default('ANY'),
    smoking: z.boolean().default(false),
    drinking: z.boolean().default(false),
    pets: z.boolean().default(false),
    moveInBy: z.iso
      .date()
      .or(z.iso.datetime({ offset: true }))
      .pipe(z.coerce.date())
      .optional()
      .nullable(),
    occupation: z.string().trim().max(60).optional().nullable(),
    about: z.string().trim().max(600).optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .refine((profile) => profile.budgetMin == null || profile.budgetMax == null || profile.budgetMin <= profile.budgetMax, {
    path: ['budgetMax'],
    message: 'Maximum budget must be at least the minimum budget',
  });

export const flatmateReportSchema = z.object({
  reason: z.enum(['SPAM', 'ABUSE', 'FRAUD', 'OTHER']),
  details: z.string().trim().max(300).optional(),
});

export type FlatmateProfileInput = z.output<typeof flatmateProfileSchema>;
export type FlatmateReportInput = z.output<typeof flatmateReportSchema>;
export type FlatmateResponse = 'ACCEPTED' | 'DECLINED';
export type FlatmateConnectionStatus = 'PENDING' | FlatmateResponse;

export const FLATMATE_MATCH_REASON_LABELS = {
  room: 'Complementary room needs',
  locality: 'Shared preferred areas',
  office: 'Same office hub',
  budget: 'Overlapping budget',
  moveIn: 'Similar move-in timing',
  food: 'Same food preference',
  lifestyle: 'Similar household preferences',
} as const;

export type FlatmateMatchReason = keyof typeof FLATMATE_MATCH_REASON_LABELS;
export type FlatmateProfileDetails = Omit<FlatmateProfileInput, 'moveInBy'> & {
  id: string;
  userId: string;
  moveInBy?: string | null;
};

export interface FlatmateMatch extends FlatmateProfileDetails {
  score: number;
  reasons: FlatmateMatchReason[];
  name: string;
  avatarUrl: string | null;
  verified: boolean;
  connection: { id: string; status: FlatmateConnectionStatus; mine: boolean } | null;
}

export interface FlatmateConnection {
  id: string;
  status: FlatmateConnectionStatus;
  incoming: boolean;
  message: string | null;
  other: { id: string; name: string; avatarUrl: string | null; phone: string | null };
}

export interface FlatmateBlockedPerson {
  id: string;
  name: string;
}
