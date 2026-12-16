import { z } from 'zod';
import { phoneSchema } from './schemas';

const identifier = z.string().trim().min(1).max(100);
const money = z.number().finite().nonnegative();
export const leaseStatusSchema = z.enum(['ACTIVE', 'RENEWED', 'ENDED']);
/** Configured facts only. Recording a term never invents a fee, bill or payment. */
export const leaseTermsSchema = z
  .object({
    deposit: money.nullable().optional(),
    noticeDays: z.number().int().nonnegative().nullable().optional(),
    lockInEndDate: z.string().datetime({ offset: true }).nullable().optional(),
    paymentTerms: z.string().trim().max(2000).nullable().optional(),
    utilityTerms: z.string().trim().max(2000).nullable().optional(),
    maintenanceTerms: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();
export const ownerInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  notes: z.string().max(2000).optional().nullable(),
  tags: z.array(z.string().max(30)).max(10).optional(),
});
export const ownerPatchSchema = ownerInputSchema.partial().extend({ expectedUpdatedAt: z.coerce.date().optional() });
export const leaseInputSchema = z.object({
  inventoryId: identifier.optional().nullable(),
  listingId: identifier.optional().nullable(),
  ownerId: identifier.optional().nullable(),
  tenantName: z.string().trim().min(2).max(80),
  tenantPhone: phoneSchema.optional().nullable(),
  tenantEmail: z.string().trim().email().nullable().optional().or(z.literal('')),
  rent: money,
  rentDueDay: z.number().int().min(1).max(28).nullable().optional(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  terms: leaseTermsSchema.optional().nullable(),
});
/** Merged-record date and lifecycle checks remain authoritative on the server. */
export const leasePatchSchema = leaseInputSchema.partial().extend({
  status: leaseStatusSchema.optional(),
  renewMonths: z.number().int().min(1).max(60).optional(),
  expectedUpdatedAt: z.coerce.date().optional(),
});
export type OwnerInput = z.infer<typeof ownerInputSchema>;
export type OwnerPatch = z.infer<typeof ownerPatchSchema>;
export type LeaseInput = z.infer<typeof leaseInputSchema>;
export type LeasePatch = z.infer<typeof leasePatchSchema>;
export type LeaseTerms = z.infer<typeof leaseTermsSchema>;
export type LeaseStatus = z.infer<typeof leaseStatusSchema>;

export interface OwnerInventorySummary {
  id: string;
  propertyCode?: string | null;
  houseNo?: string | null;
  sector?: string | null;
  unitLabel?: string | null;
  purpose?: string;
  availability?: string;
  monthlyRent?: number | null;
  totalSalePrice?: number | null;
  ownerUserId?: string | null;
  publishedListingId?: string | null;
  ownerRecordId?: string | null;
}
export interface OwnerListingSummary {
  id: string;
  title: string;
  slug?: string;
  price?: number;
  status?: string;
  coverUrl?: string | null;
  availableFrom?: string | null;
}
export interface OwnerLeaseSummary {
  id: string;
  endDate: string;
  startDate?: string;
  status?: LeaseStatus;
  tenantName?: string;
  tenantPhone?: string | null;
  rent?: number;
  listing?: OwnerListingSummary | null;
  inventory?: OwnerInventorySummary | null;
}
export interface OwnerRecord {
  id: string;
  organizationId?: string;
  name: string;
  phone: string;
  email: string | null;
  notes: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  privacyRestricted?: boolean;
  canManagePaymentDetails?: boolean;
  canManageReportLink?: boolean;
  upiId?: string | null;
  pan?: string | null;
  weeklyReport?: boolean;
  reportToken?: string | null;
  reportExpiresAt?: string | null;
  _count: { listings: number; inventoryItems?: number };
  tenancies: OwnerLeaseSummary[];
}
export interface OwnerDetail extends Omit<OwnerRecord, 'tenancies'> {
  listings: OwnerListingSummary[];
  inventoryItems?: OwnerInventorySummary[];
  tenancies: LeaseRecord[];
}
export interface LeaseRecord {
  id: string;
  organizationId?: string;
  inventoryId?: string | null;
  listingId: string | null;
  ownerId: string | null;
  dealId?: string | null;
  tenantName: string;
  tenantPhone: string | null;
  tenantEmail?: string | null;
  tenantUserId?: string | null;
  rent: number;
  rentDueDay?: number | null;
  startDate: string;
  endDate: string;
  status: LeaseStatus;
  notes: string | null;
  terms?: LeaseTerms | null;
  createdAt: string;
  updatedAt: string;
  listing?: OwnerListingSummary | null;
  inventory?: OwnerInventorySummary | null;
  owner?: Pick<OwnerRecord, 'id' | 'name' | 'phone'> | null;
  privacyRestricted?: boolean;
}
export interface OwnersOverview {
  owners: number;
  activeLeases: number;
  endingWithin30Days: number;
  monthlyRent: number;
}

export const leaseUtilityInputSchema = z
  .object({
    type: z.literal('UTILITY'),
    title: z.string().trim().min(2).max(120),
    category: z.enum(['ELECTRICITY', 'WATER', 'GAS', 'OTHER']),
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    amount: money.refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.00001, 'Use at most two decimal places'),
    billReference: z.string().trim().max(200).optional(),
    previousReading: z.number().finite().nonnegative().optional(),
    currentReading: z.number().finite().nonnegative().optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine(
    (v) => v.previousReading === undefined || v.currentReading === undefined || v.currentReading >= v.previousReading,
    'Current reading must not be less than the previous reading',
  );
export const leaseMaintenanceInputSchema = z
  .object({
    type: z.literal('MAINTENANCE'),
    title: z.string().trim().min(2).max(120),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();
export const leaseNoticeInputSchema = z
  .object({
    type: z.literal('MOVE_OUT'),
    title: z.string().trim().min(2).max(120),
    noticeDate: z.string().datetime({ offset: true }),
    requestedEndDate: z.string().datetime({ offset: true }),
    note: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine((v) => Date.parse(v.requestedEndDate) >= Date.parse(v.noticeDate), 'Requested end must not precede notice');
export const leaseOperationInputSchema = z.object({
  clientMutationId: z.string().trim().min(8).max(100),
  details: z.union([leaseUtilityInputSchema, leaseMaintenanceInputSchema, leaseNoticeInputSchema]),
});
export const leaseOperationStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'APPROVED', 'REJECTED', 'RESOLVED', 'CANCELLED']);
export const leaseOperationPatchSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    status: leaseOperationStatusSchema,
    note: z.string().trim().max(2000).optional(),
  })
  .strict();
export type LeaseOperationInput = z.infer<typeof leaseOperationInputSchema>;
export type LeaseOperationPatch = z.infer<typeof leaseOperationPatchSchema>;
export type LeaseOperationStatus = z.infer<typeof leaseOperationStatusSchema>;
export interface LeaseOperation {
  id: string;
  clientMutationId: string;
  details: LeaseOperationInput['details'];
  status: LeaseOperationStatus;
  version: number;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  history: { status: LeaseOperationStatus; actorId: string; at: string; note?: string }[];
}
export interface LeaseOperationsView {
  items: LeaseOperation[];
  canCreate: boolean;
  canManage: boolean;
  canApproveBills: boolean;
  /** Existing inspection evidence; no payment or receipt is inferred from this view. */
  settlement: null | {
    inspectionId: string;
    depositAmount: number | null;
    deductions: { reason: string; amount: number }[];
    refundAmount: number | null;
    landlordConfirmedAt: string | null;
    tenantConfirmedAt: string | null;
    updatedAt: string;
  };
}

export type OwnerWorkspaceLease = Pick<
  LeaseRecord,
  'id' | 'inventoryId' | 'tenantName' | 'rent' | 'rentDueDay' | 'startDate' | 'endDate' | 'status' | 'terms' | 'updatedAt' | 'createdAt' | 'inventory'
>;
export interface OwnerLeasesResponse {
  items: OwnerWorkspaceLease[];
  activeLeases: number;
  monthlyRent: number;
}
