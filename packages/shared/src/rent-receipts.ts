import { z } from 'zod';
import { rentPaymentSchema } from './schemas';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const rentOpeningSchema = z.object({ trackingMonth: month, openingPaise: z.number().int().min(0).max(1_000_000_000) }).strict();
export const rentProofDraftSchema = rentPaymentSchema
  .omit({ amount: true })
  .extend({
    amountPaise: z.number().int().positive().max(1_000_000_000),
    clientKey: z.string().trim().min(8).max(100),
    paidOn: z.string().date(),
  })
  .strict();
export const rentProofAttachSchema = z.object({ proofMediaId: z.string().max(180) }).strict();
export const rentProofReviewSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('verify'), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ action: z.literal('reject'), note: z.string().trim().min(2).max(500) }).strict(),
]);
export type RentProofDraft = z.infer<typeof rentProofDraftSchema>;
export type RentProofReview = z.infer<typeof rentProofReviewSchema>;

export interface RentBill {
  month: string;
  dueOn: string | null;
  rentPaise: number;
  utilitiesPaise: number;
  openingPaise: number;
  receivedPaise: number;
  outstandingPaise: number;
  utilities: { title: string; amountPaise: number }[];
}

export interface RentStatement {
  trackingMonth: string | null;
  effectiveMonth: string;
  openingPaise: number;
  arrearsPaise: number;
  outstandingPaise: number;
  periods: RentBill[];
}

export interface RentClaimView {
  id: string;
  month: string;
  amountPaise: number;
  mode: string;
  paidOn: string;
  reference: string | null;
  status: 'DRAFT' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  reviewNote: string | null;
  hasProof: boolean;
  receiptUrl: string | null;
}

export interface RentProofLedger {
  statement: RentStatement;
  claims: RentClaimView[];
  canReview: boolean;
  canSetOpening: boolean;
}
