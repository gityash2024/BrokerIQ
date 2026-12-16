import { MAX_VISIT_PROPERTIES } from '../visits';
import { delegatedGrantSchema } from '../delegated-access';
import { z } from 'zod';
import {
  ActivityType,
  AutomationActionType,
  AutomationTrigger,
  CallOutcome,
  Facing,
  FollowUpType,
  Furnishing,
  KycDocType,
  LEAD_SOURCES,
  LEAD_STAGES,
  LISTING_PURPOSES,
  LeadTemperature,
  PROPERTY_TYPES,
  PossessionStatus,
  RENTABLE_TYPES,
  BrokerageType,
  ReportReason,
  VisitStatus,
} from '../enums';

const enumOf = <T extends Record<string, string>>(o: T) => z.enum(Object.values(o) as [T[keyof T], ...T[keyof T][]]);

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[\d\s-]{10,16}$/, 'Valid phone number डालें');
export const emailSchema = z.string().trim().toLowerCase().email('Valid email डालें');
export const passwordSchema = z.string().min(8, 'Password कम से कम 8 अक्षर का हो').max(72);

// ------------------------------------------------------------------ Auth
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  phone: phoneSchema.optional(),
  password: passwordSchema,
  accountType: z.enum(['USER', 'BROKER']).default('USER'),
  firmName: z.string().trim().min(2).max(120).optional(),
  inviteCode: z.string().trim().max(40).optional(),
  /** A friend's referral code (from ?ref=) */
  ref: z.string().trim().max(20).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
  client: z.literal('mobile').optional(),
});
export const otpRequestSchema = z.object({ email: emailSchema, purpose: z.enum(['LOGIN', 'VERIFY_EMAIL', 'RESET_PASSWORD']).default('LOGIN') });
export const otpVerifySchema = z.object({
  client: z.literal('mobile').optional(),
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/),
  name: z.string().trim().min(2).max(80).optional(),
  accountType: z.enum(['USER', 'BROKER']).optional(),
  inviteCode: z.string().trim().max(40).optional(),
  ref: z.string().trim().max(20).optional(),
});
export const googleLoginSchema = z.object({
  client: z.literal('mobile').optional(),
  idToken: z.string().min(10),
  accountType: z.enum(['USER', 'BROKER']).optional(),
  inviteCode: z.string().trim().max(40).optional(),
  ref: z.string().trim().max(20).optional(),
});
export const refreshSchema = z.object({ refreshToken: z.string().min(10) });
export const resetPasswordSchema = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/), password: passwordSchema });
export const changePasswordSchema = z.object({ currentPassword: z.string().optional(), newPassword: passwordSchema });
export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: phoneSchema.optional().nullable(),
  avatarUrl: z.string().url().optional().nullable(),
  locale: z.enum(['en', 'hi']).optional(),
});
export const pushTokenSchema = z.object({
  token: z.string().min(5),
  platform: z.enum(['ios', 'android', 'web']),
  capabilities: z.object({ richImages: z.boolean(), propertyAccessSound: z.boolean() }).optional(),
});

// ------------------------------------------------------------------ Organization / broker
export const brokerOnboardingSchema = z.object({
  firmName: z.string().trim().min(2).max(120),
  reraNumber: z.string().trim().max(60).optional().nullable(),
  gstNumber: z.string().trim().max(20).optional().nullable(),
  phone: phoneSchema,
  whatsapp: phoneSchema.optional().nullable(),
  about: z.string().max(2000).optional().nullable(),
  localityIds: z.array(z.string()).max(30).default([]),
  logoUrl: z.string().url().optional().nullable(),
  coverUrl: z.string().url().optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  experienceYears: z.number().int().min(0).max(80).optional().nullable(),
  website: z.string().url().optional().nullable().or(z.literal('')),
  inviteCode: z.string().trim().max(40).optional(),
});
export type BrokerOnboardingInput = z.infer<typeof brokerOnboardingSchema>;

export const inviteMemberSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(80),
  role: z.enum(['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'PROPERTY_OWNER']).default('BROKER_AGENT'),
  delegatedPermissions: delegatedGrantSchema.optional(),
  rolePermissions: delegatedGrantSchema.optional(),
});

// ------------------------------------------------------------------ Listings
export const listingInputSchema = z.object({
  // Rental marketplace: only RENT listings of rentable property types are accepted.
  // SALE is accepted only while Super Admin has "sale_listings" on (checked by the API).
  purpose: z.enum(LISTING_PURPOSES).default('RENT'),
  propertyType: z.enum(PROPERTY_TYPES),
  title: z.string().trim().min(8).max(140).optional(),
  description: z.string().trim().max(5000).optional().nullable(),
  localityId: z.string().min(1),
  projectId: z.string().optional().nullable(),
  societyName: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  price: z.number().positive(),
  maintenance: z.number().min(0).optional().nullable(),
  brokerageType: enumOf(BrokerageType).optional().nullable(),
  brokerageAmount: z.number().min(0).optional().nullable(),
  // Co-broking: other BrokerIQ brokers may request to work this listing for a commission split.
  coBroking: z.boolean().optional(),
  coBrokingSharePct: z.number().min(0).max(100).optional().nullable(),
  // PG / co-living
  pgSharing: z
    .array(z.enum(['SINGLE', 'DOUBLE', 'TRIPLE', 'DORM']))
    .max(4)
    .optional(),
  pgGender: z.enum(['MALE', 'FEMALE', 'ANY']).optional().nullable(),
  pgFood: z.enum(['VEG', 'NONVEG', 'BOTH', 'NONE']).optional().nullable(),
  pgRules: z.array(z.string().max(60)).max(10).optional(),
  securityDeposit: z.number().min(0).optional().nullable(),
  priceNegotiable: z.boolean().default(false),
  bedrooms: z.number().int().min(0).max(20).optional().nullable(),
  bathrooms: z.number().int().min(0).max(20).optional().nullable(),
  balconies: z.number().int().min(0).max(20).optional().nullable(),
  carpetArea: z.number().positive().optional().nullable(),
  builtUpArea: z.number().positive().optional().nullable(),
  superArea: z.number().positive().optional().nullable(),
  plotArea: z.number().positive().optional().nullable(),
  floor: z.number().int().min(-3).max(200).optional().nullable(),
  totalFloors: z.number().int().min(0).max(200).optional().nullable(),
  furnishing: enumOf(Furnishing).optional().nullable(),
  possession: enumOf(PossessionStatus).optional().nullable(),
  possessionDate: z.string().optional().nullable(),
  ageYears: z.number().int().min(0).max(100).optional().nullable(),
  facing: enumOf(Facing).optional().nullable(),
  parking: z.number().int().min(0).max(50).optional().nullable(),
  availableFrom: z.string().optional().nullable(),
  preferredTenants: z.array(z.string()).max(6).default([]),
  amenities: z.array(z.string()).max(80).default([]),
  reraNumber: z.string().trim().max(60).optional().nullable(),
  // kind PANORAMA = 360° photo (equirectangular), shown in the 360 viewer.
  photos: z
    .array(
      z.object({
        url: z.string().url(),
        caption: z.string().max(80).optional().nullable(),
        publicId: z.string().optional().nullable(),
        kind: z.enum(['PHOTO', 'PANORAMA']).optional(),
      }),
    )
    .max(50)
    .default([]),
  videoUrl: z.string().url().optional().nullable().or(z.literal('')),
  floorPlanUrl: z.string().url().optional().nullable().or(z.literal('')),
  contactName: z.string().trim().max(80).optional().nullable(),
  contactPhone: phoneSchema.optional().nullable(),
  submit: z.boolean().default(true),
});
export type ListingInput = z.infer<typeof listingInputSchema>;
/**
 * PATCH schema: every field optional and **no defaults** — `.partial()` alone would still inject
 * defaults (photos: [], submit: true …) and silently wipe data on partial updates.
 */
export const listingUpdateSchema = z.object(
  Object.fromEntries(
    Object.entries(listingInputSchema.shape).map(([k, v]) => [k, ((v as any)._zod?.def?.type === 'default' ? (v as any)._zod.def.innerType : v).optional()]),
  ) as { [K in keyof typeof listingInputSchema.shape]: z.ZodOptional<z.ZodTypeAny> },
);
export type ListingUpdateInput = Partial<ListingInput>;

export const listingSearchSchema = z.object({
  q: z.string().trim().max(120).optional(),
  purpose: z.enum(LISTING_PURPOSES).optional(),
  category: z.enum(['RESIDENTIAL', 'COMMERCIAL', 'PLOT']).optional(),
  types: z.string().optional(), // comma separated PropertyType
  localities: z.string().optional(), // comma separated slugs
  projectId: z.string().optional(),
  orgId: z.string().optional(),
  minPrice: z.coerce.number().optional(),
  maxPrice: z.coerce.number().optional(),
  bedrooms: z.string().optional(), // "2,3,4+"
  furnishing: z.string().optional(),
  possession: enumOf(PossessionStatus).optional(),
  postedBy: z.enum(['OWNER', 'BROKER', 'BUILDER']).optional(),
  verified: z.coerce.boolean().optional(),
  minArea: z.coerce.number().optional(),
  maxArea: z.coerce.number().optional(),
  amenities: z.string().optional(),
  bbox: z.string().optional(), // "minLng,minLat,maxLng,maxLat"
  visitVerified: z.coerce.boolean().optional(),
  // "Office के पास": hub key from OFFICE_HUBS + max estimated commute in minutes.
  officeHub: z.string().max(40).optional(),
  maxCommute: z.coerce.number().int().min(10).max(120).optional(),
  commuteMode: z.enum(['best', 'car', 'metro']).optional(),
  preferredTenant: z.string().max(40).optional(),
  pgGender: z.enum(['MALE', 'FEMALE', 'ANY']).optional(),
  pgFood: z.enum(['VEG', 'NONVEG', 'BOTH']).optional(),
  sort: z.enum(['relevance', 'newest', 'price_asc', 'price_desc', 'area_desc', 'psf_asc', 'commute']).default('relevance'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(20),
});
export type ListingSearchInput = z.infer<typeof listingSearchSchema>;

export const enquirySchema = z.object({
  listingId: z.string().optional(),
  projectId: z.string().optional(),
  organizationId: z.string().optional(),
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  email: emailSchema.optional().or(z.literal('')),
  message: z.string().trim().max(1000).optional(),
  wantsVisit: z.boolean().default(false),
  visitDate: z.string().optional().nullable(),
  source: z.enum(['WEBSITE', 'MICROSITE', 'MICROSITE_QR', 'APP']).default('WEBSITE'),
});
export type EnquiryInput = z.infer<typeof enquirySchema>;
export type MicrositeShare = { url: string; qrPngDataUrl: string };

export const CONTENT_REPORT_REASONS = ['SPAM', 'ABUSE', 'FRAUD', 'OTHER'] as const;
/** Report an in-app chat (by the user or the broker firm in it). */
export const contentReportSchema = z.object({ reason: z.enum(CONTENT_REPORT_REASONS), details: z.string().trim().max(1000).optional() });
export const reportSchema = z.object({ listingId: z.string(), reason: enumOf(ReportReason), details: z.string().max(1000).optional() });
export const reviewSchema = z.object({ organizationId: z.string(), rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1500).optional() });
export const savedSearchSchema = z.object({
  name: z.string().trim().min(2).max(80),
  filters: z.record(z.string(), z.unknown()),
  alertsEnabled: z.boolean().default(true),
  whatsappAlerts: z.boolean().optional(),
});

// ------------------------------------------------------------------ CRM
export const leadRequirementSchema = z.object({
  purpose: z.enum(LISTING_PURPOSES).optional().nullable(),
  propertyTypes: z.array(z.enum(PROPERTY_TYPES)).default([]),
  localityIds: z.array(z.string()).default([]),
  minBudget: z.number().min(0).optional().nullable(),
  maxBudget: z.number().min(0).optional().nullable(),
  bedrooms: z.array(z.number().int()).default([]),
  minArea: z.number().optional().nullable(),
  maxArea: z.number().optional().nullable(),
  furnishing: enumOf(Furnishing).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});
export type LeadRequirementInput = z.infer<typeof leadRequirementSchema>;

export const clientBedroomChoices = ['1', '2', '3', '4', '5', '6'] as const;
const clientBudgetBound = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z
    .union([
      z
        .string()
        .trim()
        .regex(/^\d{1,12}(?:\.\d{1,2})?$/)
        .transform(Number),
      z.number().min(0).max(999999999999.99),
    ])
    .optional(),
);
export const clientRequirementFilterSchema = z
  .object({
    bedrooms: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .union([
          z
            .string()
            .regex(/^\d{1,3}$/)
            .transform(Number),
          z.number(),
        ])
        .pipe(z.number().int().min(1).max(100))
        .optional(),
    ),
    minBudget: clientBudgetBound,
    maxBudget: clientBudgetBound,
  })
  .refine(({ minBudget, maxBudget }) => minBudget === undefined || maxBudget === undefined || minBudget <= maxBudget, {
    path: ['maxBudget'],
    message: 'Maximum budget must be at least the minimum budget.',
  });
export const emptyClientRequirementFilters = { bedrooms: '', minBudget: '', maxBudget: '' };
export type ClientRequirementFilterDraft = typeof emptyClientRequirementFilters;

/** A tenant's stated need, posted from the site / app ("अपनी ज़रूरत बताएँ"). */
export const tenantRequirementSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  bedrooms: z.array(z.number().int().min(0).max(10)).max(6).default([]),
  minBudget: z.number().min(0).optional().nullable(),
  maxBudget: z.number().min(1000).optional().nullable(),
  localityIds: z.array(z.string()).max(10).default([]),
  furnishing: enumOf(Furnishing).optional().nullable(),
  propertyTypes: z.array(z.enum(PROPERTY_TYPES)).max(6).default([]),
  moveInBy: z.coerce.date().optional().nullable(),
  officeHub: z.string().max(40).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  shareWithBrokers: z.boolean().default(false),
});
export type TenantRequirementInput = z.infer<typeof tenantRequirementSchema>;

export const leadInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: phoneSchema,
  alternatePhone: phoneSchema.optional().nullable(),
  email: emailSchema.optional().nullable().or(z.literal('')),
  source: z.enum(LEAD_SOURCES).default('MANUAL'),
  stage: z.enum(LEAD_STAGES).default('NEW'),
  temperature: enumOf(LeadTemperature).optional().nullable(),
  assignedToId: z.string().optional().nullable(),
  listingId: z.string().optional().nullable(),
  tags: z.array(z.string().max(30)).max(20).default([]),
  notes: z.string().max(4000).optional().nullable(),
  requirement: leadRequirementSchema.optional(),
});
export type LeadInput = z.infer<typeof leadInputSchema>;
export const leadUpdateSchema = leadInputSchema.partial().extend({
  source: leadInputSchema.shape.source.removeDefault().optional(),
  stage: leadInputSchema.shape.stage.removeDefault().optional(),
  tags: leadInputSchema.shape.tags.removeDefault().optional(),
  lostReason: z.string().max(300).optional().nullable(),
});
const leadContactSchema = leadUpdateSchema.pick({ name: true, phone: true, alternatePhone: true, email: true, notes: true });
export type LeadContactInput = z.infer<typeof leadContactSchema>;
export type LeadContactDraft = Record<keyof LeadContactInput, string>;
export const leadContactDraft = (contact: LeadContactInput): LeadContactDraft => ({
  name: contact.name ?? '',
  phone: contact.phone ?? '',
  alternatePhone: contact.alternatePhone ?? '',
  email: contact.email ?? '',
  notes: contact.notes ?? '',
});
export function leadContactChanges(previous: LeadContactDraft, draft: LeadContactDraft) {
  const changed: Record<string, string | null> = {};
  for (const key of Object.keys(draft) as (keyof LeadContactDraft)[]) {
    const value = draft[key].trim();
    if (value !== previous[key].trim()) changed[key] = value || (key === 'name' || key === 'phone' ? '' : null);
  }
  return leadContactSchema.safeParse(changed);
}

export const leadStageSchema = z.object({ stage: z.enum(LEAD_STAGES), lostReason: z.string().max(300).optional().nullable() });
export const activityInputSchema = z.object({
  type: enumOf(ActivityType),
  content: z.string().max(4000).optional().nullable(),
  callOutcome: enumOf(CallOutcome).optional().nullable(),
  durationSec: z.number().int().min(0).optional().nullable(),
});
export const followUpInputSchema = z.object({
  advanceStage: z.literal(true).optional(),
  leadId: z.string().min(1),
  clientMutationId: z.string().min(8).max(100).optional(),
  type: enumOf(FollowUpType).default('CALL'),
  dueAt: z.string().datetime({ offset: true }),
  note: z.string().max(1000).optional().nullable(),
  assignedToId: z.string().optional().nullable(),
});
export const visitInputSchema = z
  .object({
    leadId: z.string(),
    listingId: z.string().optional().nullable(),
    inventoryId: z.string().min(1).optional().nullable(),
    inventoryIds: z
      .array(z.string().min(1).max(100))
      .min(1)
      .max(MAX_VISIT_PROPERTIES)
      .refine((ids) => new Set(ids).size === ids.length, 'Select each property once')
      .optional(),
    clientMutationId: z.string().min(8).max(100).optional(),
    scheduledAt: z.string().datetime({ offset: true }),
    address: z.string().max(300).optional().nullable(),
    note: z.string().max(1000).optional().nullable(),
    assignedToId: z.string().optional().nullable(),
    /** VIDEO = free Jitsi Meet room instead of meeting at the property */
    mode: z.enum(['IN_PERSON', 'VIDEO']).default('IN_PERSON'),
  })
  .refine((data) => !data.inventoryIds || !data.inventoryId || data.inventoryIds[0] === data.inventoryId, {
    message: 'The primary property must match the first visit stop',
    path: ['inventoryIds'],
  });
export const visitUpdateSchema = z
  .object({
    status: enumOf(VisitStatus).optional(),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
    feedback: z.string().max(2000).optional().nullable(),
    rating: z.number().int().min(1).max(5).optional().nullable(),
    checkInLat: z.number().min(-90).max(90).optional().nullable(),
    checkInLng: z.number().min(-180).max(180).optional().nullable(),
  })
  .refine((v) => (v.checkInLat == null) === (v.checkInLng == null), 'Both check-in coordinates are required');
export const dealInputSchema = z.object({
  inventoryId: z.string().min(1).optional().nullable(),
  leadId: z.string(),
  listingId: z.string().optional().nullable(),
  title: z.string().trim().min(2).max(140),
  dealValue: z.number().positive(),
  commissionPct: z.number().min(0).max(100).optional().nullable(),
  commissionAmount: z.number().min(0).optional().nullable(),
  agentSharePct: z.number().min(0).max(100).optional().nullable(),
  closedAt: z.string().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  commissionReceived: z.number().min(0).optional().nullable(),
});

export const automationRuleSchema = z.object({
  name: z.string().trim().min(2).max(100),
  isActive: z.boolean().default(true),
  trigger: enumOf(AutomationTrigger),
  conditions: z
    .object({
      sources: z.array(z.enum(LEAD_SOURCES)).default([]),
      stages: z.array(z.enum(LEAD_STAGES)).default([]),
      toStage: z.enum(LEAD_STAGES).optional().nullable(),
      noActivityHours: z
        .number()
        .int()
        .min(1)
        .max(24 * 30)
        .optional()
        .nullable(),
    })
    .default({ sources: [], stages: [] }),
  actions: z
    .array(
      z.object({
        type: enumOf(AutomationActionType),
        delayMinutes: z
          .number()
          .int()
          .min(0)
          .max(60 * 24 * 30)
          .default(0),
        params: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .min(1)
    .max(20),
  respectBusinessHours: z.boolean().default(true),
});
export type AutomationRuleInput = z.infer<typeof automationRuleSchema>;

export const kycSubmitSchema = z.object({ docType: enumOf(KycDocType), fileUrl: z.string().url(), docNumber: z.string().max(40).optional().nullable() });

export const whatsappSendSchema = z.object({
  leadId: z.string().optional(),
  conversationId: z.string().optional(),
  text: z.string().max(4096).optional(),
  templateName: z.string().optional(),
  templateLanguage: z.string().default('en'),
  templateParams: z.array(z.string()).default([]),
  mediaUrl: z.string().url().optional(),
  mediaType: z.enum(['image', 'document', 'video', 'audio']).optional(),
  listingId: z.string().optional(),
});

// ------------------------------------------------------------------ Admin / CMS
export const homepageSectionSchema = z.object({
  type: z.string(),
  title: z.string().max(140).optional().nullable(),
  subtitle: z.string().max(300).optional().nullable(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  config: z.record(z.string(), z.unknown()).default({}),
});
export const pageSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(2).max(160),
  content: z.string().max(100000),
  metaTitle: z.string().max(160).optional().nullable(),
  metaDescription: z.string().max(300).optional().nullable(),
  isPublished: z.boolean().default(true),
});
export const blogPostSchema = pageSchema.extend({
  excerpt: z.string().max(400).optional().nullable(),
  coverUrl: z.string().url().optional().nullable().or(z.literal('')),
  tags: z.array(z.string()).default([]),
});
export const faqSchema = z.object({
  question: z.string().min(4).max(300),
  answer: z.string().min(2).max(4000),
  category: z.string().max(40).default('general'),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});
export const localitySchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  zone: z.string().max(80).optional().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  pincode: z.string().max(10).optional().nullable(),
  description: z.string().max(10000).optional().nullable(),
  highlights: z.array(z.string()).default([]),
  coverUrl: z.string().url().optional().nullable().or(z.literal('')),
  avgPriceSale: z.number().optional().nullable(),
  avgRent2Bhk: z.number().optional().nullable(),
  isPopular: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export const projectSchema = z.object({
  name: z.string().min(2).max(140),
  builderName: z.string().min(2).max(120),
  localityId: z.string(),
  reraNumber: z.string().max(60).optional().nullable(),
  description: z.string().max(10000).optional().nullable(),
  possession: enumOf(PossessionStatus).optional().nullable(),
  possessionDate: z.string().optional().nullable(),
  minPrice: z.number().optional().nullable(),
  maxPrice: z.number().optional().nullable(),
  configurations: z.array(z.object({ label: z.string(), area: z.number().optional().nullable(), price: z.number().optional().nullable() })).default([]),
  amenities: z.array(z.string()).default([]),
  photos: z.array(z.string().url()).default([]),
  brochureUrl: z.string().url().optional().nullable().or(z.literal('')),
  latitude: z.number().optional().nullable(),
  longitude: z.number().optional().nullable(),
  totalUnits: z.number().int().optional().nullable(),
  landArea: z.string().max(40).optional().nullable(),
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export const saleProjectSchema = projectSchema
  .omit({
    isActive: true,
    isFeatured: true,
    configurations: true,
    totalUnits: true,
    landArea: true,
    latitude: true,
    longitude: true,
  })
  .extend({
    name: z.string().trim().min(2).max(140),
    builderName: z.string().trim().min(2).max(120),
    localityId: z.string().min(1).max(100),
    reraNumber: z.string().trim().min(3).max(60).optional().nullable(),
    possessionDate: z.string().date().optional().nullable(),
    photos: z.array(z.string().url().startsWith('https://')).max(30).default([]),
    brochureUrl: z.string().url().startsWith('https://').optional().nullable().or(z.literal('')),
    minPrice: z.number().positive().optional().nullable(),
    maxPrice: z.number().positive().optional().nullable(),
  });
export const saleProjectTowerSchema = z.object({ name: z.string().trim().min(1).max(60) }).strict();
export const saleProjectUnitSchema = z
  .object({
    label: z.string().trim().min(1).max(60),
    configuration: z.string().trim().min(1).max(80),
    floor: z.string().trim().max(30).optional().nullable(),
    areaSqFt: z.number().positive().max(1_000_000).optional().nullable(),
    pricePaise: z.number().int().positive().max(1_000_000_000_000),
    bookingPaise: z.number().int().positive().max(100_000_000),
    isListed: z.boolean().default(false),
  })
  .strict()
  .refine((unit) => unit.bookingPaise * 10 <= unit.pricePaise, { path: ['bookingPaise'], message: 'Booking can be up to 10% of the unit price.' });
export const projectReservationRequestSchema = z
  .object({
    unitId: z.string().min(1).max(100),
    requestKey: z.string().uuid(),
    phone: phoneSchema.optional(),
  })
  .strict();
export const projectReservationHoldSchema = z.object({ hours: z.number().int().min(1).max(168).default(48) }).strict();
export const planSchema = z.object({
  code: z.string().regex(/^[A-Z0-9_]+$/),
  name: z.string().min(2).max(60),
  description: z.string().max(500).optional().nullable(),
  priceMonthly: z.number().min(0),
  priceYearly: z.number().min(0),
  limits: z.object({
    agents: z.number().int().min(1),
    activeListings: z.number().int().min(0),
    leadsPerMonth: z.number().int().min(0),
    aiCredits: z.number().int().min(0),
    automations: z.number().int().min(0),
    connectors: z.number().int().min(0),
  }),
  features: z.array(z.string()).default([]),
  isActive: z.boolean().default(true),
  isPopular: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  trialDays: z.number().int().min(0).default(0),
});
export const templateSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.]+$/),
  channel: z.enum(['EMAIL', 'WHATSAPP', 'PUSH']),
  name: z.string().min(2).max(100),
  subject: z.string().max(200).optional().nullable(),
  body: z.string().min(1).max(20000),
  isActive: z.boolean().default(true),
});
export const broadcastSchema = z.object({
  audience: z.enum(['ALL', 'USERS', 'BROKERS']),
  channel: z.enum(['PUSH', 'EMAIL', 'IN_APP']),
  title: z.string().min(2).max(120),
  body: z.string().min(2).max(2000),
  link: z.string().max(300).optional().nullable(),
});

// ------------------------------------------------------------------ Feedback
export const FEEDBACK_TYPES = ['BUG', 'FEATURE', 'IMPROVEMENT', 'COMPLAINT', 'GENERAL'] as const;
export const FEEDBACK_STATUSES = ['OPEN', 'UNDER_REVIEW', 'PLANNED', 'IN_PROGRESS', 'DONE', 'DECLINED'] as const;
export const feedbackSchema = z.object({
  type: z.enum(FEEDBACK_TYPES).default('GENERAL'),
  title: z.string().trim().min(4, 'Title कम से कम 4 अक्षर').max(140),
  description: z.string().trim().min(10, 'थोड़ा detail में लिखें').max(5000),
  screenshots: z.array(z.string().url()).max(5).default([]),
  rating: z.number().int().min(1).max(5).optional().nullable(),
  platform: z.enum(['WEB', 'ANDROID', 'IOS']).default('WEB'),
  appVersion: z.string().max(20).optional().nullable(),
  pageUrl: z.string().max(300).optional().nullable(),
  contactEmail: z.string().email().optional().nullable().or(z.literal('')),
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;
export const feedbackAdminSchema = z.object({
  status: z.enum(FEEDBACK_STATUSES).optional(),
  isPublic: z.boolean().optional(),
  adminReply: z.string().max(3000).optional().nullable(),
  type: z.enum(FEEDBACK_TYPES).optional(),
  title: z.string().min(4).max(140).optional(),
  mergedIntoId: z.string().optional().nullable(),
});

// ------------------------------------------------------------------ AI assistant
export const assistantChatSchema = z.object({
  requestId: z.uuid().optional(),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .min(1)
    .max(30),
  lang: z.string().max(5).default('en'),
  /** Where the user is (route) — helps the agent understand "this property" / "this lead". */
  context: z.object({ path: z.string().max(200).optional(), entityId: z.string().max(60).optional() }).optional(),
});
export const assistantConfirmSchema = z.object({ token: z.string().min(10).max(100), lang: z.string().max(5).default('en'), requestId: z.uuid().optional() });
export const transcribeSchema = z.object({
  audio: z.string().min(100).max(11_000_000),
  mime: z.string().max(60).default('audio/m4a'),
  lang: z.string().max(5).optional(),
});

// ------------------------------------------------------------------ Broker growth tools
export const campaignSegmentSchema = z
  .object({
    stages: z.array(z.enum(LEAD_STAGES)).max(20).optional(),
    sources: z.array(z.enum(LEAD_SOURCES)).max(30).optional(),
    temperatures: z
      .array(z.enum(['HOT', 'WARM', 'COLD']))
      .max(3)
      .optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    bedrooms: z.array(z.number().int().min(0).max(10)).max(10).optional(),
    localityIds: z.array(z.string().min(1).max(40)).max(50).optional(),
    minBudget: z.number().nonnegative().max(1e10).optional().nullable(),
    maxBudget: z.number().nonnegative().max(1e10).optional().nullable(),
    /** Only leads with activity in the last N days */
    activeWithinDays: z.number().int().min(1).max(730).optional().nullable(),
  })
  .refine((s) => s.minBudget == null || s.maxBudget == null || s.minBudget <= s.maxBudget, {
    message: 'Min budget must not exceed max budget',
    path: ['maxBudget'],
  });
export type CampaignSegment = z.infer<typeof campaignSegmentSchema>;
export const campaignSchema = z
  .object({
    name: z.string().trim().min(2, 'Campaign का नाम लिखें').max(100),
    channel: z.enum(['WHATSAPP', 'EMAIL', 'BOTH']).default('WHATSAPP'),
    segment: campaignSegmentSchema.default({}),
    templateName: z.string().trim().max(512).optional().nullable(),
    templateLanguage: z.string().trim().max(15).optional().nullable(),
    params: z.array(z.string().max(500)).max(10).default([]),
    emailSubject: z.string().trim().max(200).optional().nullable(),
    emailBody: z.string().trim().max(10000).optional().nullable(),
    scheduledAt: z.iso.datetime().optional().nullable(),
    expectedUpdatedAt: z.iso.datetime().optional(),
    clientLinkId: z.string().min(1).max(64).optional().nullable(),
    recipientLimit: z.number().int().min(1).max(5000).optional(),
    paidBudgetPaise: z.number().int().min(1).max(1000000000).optional().nullable(),
    paidUnitPaise: z.number().int().min(1).max(1000000000).optional().nullable(),
  })
  .refine((c) => c.channel === 'EMAIL' || !!c.templateName, { message: 'WhatsApp के लिए approved template चुनें', path: ['templateName'] })
  .refine((c) => c.channel === 'WHATSAPP' || (!!c.emailSubject && !!c.emailBody), { message: 'Email का subject और message लिखें', path: ['emailBody'] });
export type CampaignInput = z.infer<typeof campaignSchema>;

export const campaignApprovalSchema = z.object({ paidBudgetConfirmed: z.boolean().default(false), expectedUpdatedAt: z.iso.datetime().optional() });
export type CampaignApprovalInput = z.infer<typeof campaignApprovalSchema>;

export const WATERMARK_POSITIONS = ['br', 'bl', 'tr', 'tl', 'center'] as const;
export const photoBrandingSchema = z.object({
  watermark: z.boolean().default(false),
  /** Defaults to the firm name */
  text: z.string().trim().max(60).optional().nullable(),
  position: z.enum(WATERMARK_POSITIONS).default('br'),
  opacity: z.number().min(0.1).max(0.9).default(0.45),
  enhance: z.boolean().default(false),
});
export type PhotoBranding = z.infer<typeof photoBrandingSchema>;

export const PHOTO_EDIT_MAX_FILES = 5;
export const PHOTO_EDIT_MAX_BYTES = 12 * 1024 * 1024;
export const photoEditOptionsSchema = z.object({
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  crop: z.enum(['original', 'square', 'landscape', 'portrait']).default('original'),
  brightness: z.number().min(0.75).max(1.25).default(1),
  quality: z.number().int().min(55).max(95).default(88),
  includeContact: z.boolean().default(false),
});
export type PhotoEditOptions = z.output<typeof photoEditOptionsSchema>;

export const comparisonSchema = z.object({
  listingIds: z.array(z.string().min(1).max(40)).min(2, 'कम से कम 2 properties चुनें').max(5, 'ज़्यादा से ज़्यादा 5 properties'),
  leadId: z.string().max(40).optional().nullable(),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export interface ComparisonRecord {
  id: string;
  listingIds: string[];
  pdfUrl: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  opens: number;
}

// ------------------------------------------------------------------ Tenant & owner tools
export const tenancyRentSchema = z.object({
  rentDueDay: z.number().int().min(1).max(28).nullable().optional(),
  tenantEmail: z.string().trim().email('Email सही नहीं है').max(200).nullable().optional().or(z.literal('')),
  tenantPhone: z.string().trim().max(20).nullable().optional(),
});
export const rentPaymentSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'महीना YYYY-MM में'),
  amount: z.number().positive().max(1e8),
  paidOn: z.string().date().optional(),
  mode: z.enum(['UPI', 'BANK', 'CASH', 'CHEQUE']).default('UPI'),
  reference: z.string().trim().max(100).optional().nullable(),
});
export const ownerPaymentSchema = z.object({
  upiId: z
    .string()
    .trim()
    .regex(/^[\w.-]{2,256}@[a-zA-Z][\w]{2,64}$/, 'UPI ID सही नहीं है (जैसे name@okhdfcbank)')
    .nullable()
    .optional()
    .or(z.literal('')),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN सही नहीं है')
    .nullable()
    .optional()
    .or(z.literal('')),
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
});

export const INSPECTION_CONDITIONS = ['GOOD', 'OK', 'DAMAGED', 'MISSING'] as const;
export type InspectionItem = { name: string; condition: (typeof INSPECTION_CONDITIONS)[number]; note?: string | null };
export type InspectionRoom = { name: string; items: InspectionItem[] };
const goodItems = (names: string[]): InspectionItem[] => names.map((name) => ({ name, condition: 'GOOD' }));
/** Starting checklist for a typical Gurgaon flat; brokers add/remove rooms and items. */
export const INSPECTION_TEMPLATE: InspectionRoom[] = [
  { name: 'Living room', items: goodItems(['Walls & paint', 'Flooring', 'Fan / lights', 'AC', 'Sofa', 'Curtains']) },
  { name: 'Kitchen', items: goodItems(['Platform & sink', 'Chimney', 'Cabinets', 'Fridge', 'RO / water purifier']) },
  { name: 'Bedroom 1', items: goodItems(['Walls & paint', 'Bed', 'Wardrobe', 'Fan / lights', 'AC']) },
  { name: 'Bathroom 1', items: goodItems(['Taps & shower', 'Geyser', 'WC & wash basin', 'Exhaust fan']) },
];
export const inspectionSchema = z.object({
  kind: z.enum(['MOVE_IN', 'MOVE_OUT']),
  version: z.number().int().min(0).optional(),
  rooms: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        items: z
          .array(
            z.object({ name: z.string().trim().min(1).max(60), condition: z.enum(INSPECTION_CONDITIONS), note: z.string().max(200).optional().nullable() }),
          )
          .max(40),
      }),
    )
    .max(20),
  meters: z
    .object({ electricity: z.string().max(20).optional(), water: z.string().max(20).optional(), gas: z.string().max(20).optional() })
    .optional()
    .nullable(),
  keys: z.number().int().min(0).max(50).optional().nullable(),
  photos: z.array(z.string().url().max(500)).max(40).default([]),
  notes: z.string().max(2000).optional().nullable(),
  depositAmount: z.number().nonnegative().max(1e8).optional().nullable(),
  deductions: z
    .array(z.object({ reason: z.string().trim().min(2).max(100), amount: z.number().nonnegative().max(1e8) }))
    .max(20)
    .optional()
    .nullable(),
});
export type InspectionInput = z.infer<typeof inspectionSchema>;
export type InspectionRevisionView = {
  version: number;
  archivedAt: string;
  snapshot: Pick<InspectionInput, 'rooms' | 'meters' | 'keys' | 'notes' | 'depositAmount' | 'deductions' | 'photos'> & {
    landlordConfirmedAt: string | null;
    tenantConfirmedAt: string | null;
    disputes?: Partial<Record<'LANDLORD' | 'TENANT', { reason: string; at: string }>> | null;
    refundAmount: number | null;
  };
};

/** Email is optional per party: without one, the link and OTP go on WhatsApp from the firm's own number. */
const optionalEmail = (msg: string) =>
  z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, msg)
    .optional()
    .transform((v) => v || undefined);
export const signStartSchema = z.object({
  landlordEmail: optionalEmail('Landlord का email सही नहीं है'),
  tenantEmail: optionalEmail('Tenant का email सही नहीं है'),
});
export const digitalSignStartSchema = z
  .object({
    landlordEmail: emailSchema.max(254),
    tenantEmail: emailSchema.max(254),
    consentToSendAgreement: z.literal(true),
  })
  .strict()
  .refine((data) => data.landlordEmail !== data.tenantEmail, {
    path: ['tenantEmail'],
    message: 'Use a different email for each signer.',
  });
export const otpSchema = z.object({ otp: z.string().regex(/^\d{6}$/, '6 अंकों का OTP डालें') });
