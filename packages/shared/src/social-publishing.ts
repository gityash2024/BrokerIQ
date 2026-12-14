import { z } from 'zod';
export const socialNetworks = ['facebook', 'instagram', 'linkedin', 'threads', 'bluesky', 'gmb'] as const;
export type SocialNetwork = (typeof socialNetworks)[number];
export const SOCIAL_NETWORK_LABELS: Record<SocialNetwork, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  threads: 'Threads',
  bluesky: 'Bluesky',
  gmb: 'Google Business',
};
const id = z.string().min(1).max(80);
export const socialDraftSchema = z
  .object({
    clientMutationId: z.uuid(),
    brandId: id,
    listingId: id,
    title: z.string().trim().min(1).max(120),
    text: z.string().trim().max(10000),
    networks: z
      .array(z.enum(socialNetworks))
      .min(1)
      .max(socialNetworks.length)
      .refine((a) => new Set(a).size === a.length),
    mediaIds: z
      .array(id)
      .max(10)
      .refine((a) => new Set(a).size === a.length),
    scheduledAt: z.iso.datetime({ offset: true }).nullable().default(null),
    timezone: z
      .string()
      .max(80)
      .default('Asia/Kolkata')
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v }).format();
          return true;
        } catch {
          return false;
        }
      }),
    expectedRevision: z.number().int().positive().optional(),
  })
  .strict();
export type SocialDraftInput = z.infer<typeof socialDraftSchema>;
export const socialRevisionSchema = z.object({ expectedRevision: z.number().int().positive() }).strict();
export const socialGrantSchema = z
  .object({
    userId: id,
    networks: z
      .array(z.enum(socialNetworks))
      .min(1)
      .refine((a) => new Set(a).size === a.length),
    canApprove: z.boolean(),
    canPublish: z.boolean(),
    enabled: z.boolean().default(true),
    expectedBrandRevision: z.number().int().positive(),
  })
  .strict();
export type SocialGrantInput = z.infer<typeof socialGrantSchema>;
export const socialBrandUpdateSchema = z.object({ expectedRevision: z.number().int().positive(), enabled: z.boolean() }).strict();
export type SocialBrandView = {
  id: string;
  provider: 'buffer' | 'metricool';
  name: string;
  networks: SocialNetwork[];
  revision: number;
  enabled: boolean;
  verifiedAt: string;
  canManage: boolean;
  canApprove: boolean;
  canPublish: boolean;
};
export type SocialPropertyView = {
  id: string;
  title: string;
  propertyCode: string;
  caption: string;
  sourceHash: string;
  media: { id: string; url: string; kind: 'PHOTO' | 'VIDEO' }[];
};
export type SocialPublicationView = {
  id: string;
  title: string;
  text: string;
  networks: SocialNetwork[];
  mediaIds: string[];
  media: SocialPropertyView['media'];
  status: string;
  revision: number;
  scheduledAt: string | null;
  timezone: string;
  brand: { id: string; name: string; provider: 'buffer' | 'metricool' };
  listing: { id: string; title: string; propertyCode: string } | null;
  createdById: string;
  approvedById: string | null;
  approvedAt: string | null;
  updatedAt: string;
  lastError: string | null;
  remoteId: string | null;
  providerStatuses: { network: string; status: string; publicUrl?: string }[];
  canEdit: boolean;
  canApprove: boolean;
  canPublish: boolean;
  attempts: { id: string; operation: string; state: string; createdAt: string; error: string | null }[];
};
/** Match provider statuses without interpreting an accepted scheduler response as a published post. */
export function socialProviderState(statuses: readonly { status: string }[]) {
  if (!statuses.length) return 'NEEDS_REVIEW';
  if (statuses.every((x) => x.status === 'PUBLISHED')) return 'PUBLISHED';
  if (statuses.some((x) => x.status === 'PUBLISHED')) return 'PARTIAL';
  if (statuses.every((x) => x.status === 'ERROR')) return 'FAILED';
  if (statuses.some((x) => x.status === 'AWAITING_CONFIRMATION')) return 'AWAITING_CONFIRMATION';
  if (statuses.some((x) => x.status === 'PUBLISHING')) return 'PUBLISHING';
  if (statuses.every((x) => x.status === 'PENDING')) return 'SCHEDULED';
  return 'NEEDS_REVIEW';
}
