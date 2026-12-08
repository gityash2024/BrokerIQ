import { z } from 'zod';

export const invoicePaymentStatusSchema = z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'VOIDED']);
export const invoicePaymentClaimSchema = z
  .object({
    amount: z
      .number()
      .finite()
      .positive()
      .max(1_000_000_000)
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.00001, 'Use at most two decimal places'),
    mode: z.string().trim().min(1).max(30),
    reference: z.string().trim().max(80).nullable().optional(),
    proofMediaId: z.string().max(200).nullable().optional(),
    idempotencyKey: z.string().trim().min(8).max(100),
  })
  .strict();
export const invoicePaymentReasonSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
export const invoicePaymentVerifySchema = z.object({ reason: z.string().trim().max(500).optional() }).strict();
export const invoicePaymentProofUploadSchema = z.object({ contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) }).strict();
export type InvoicePaymentClaim = z.infer<typeof invoicePaymentClaimSchema>;
export type InvoicePaymentStatus = z.infer<typeof invoicePaymentStatusSchema>;
export interface InvoicePaymentRecord {
  id: string;
  amount: number;
  mode: string;
  reference: string | null;
  proofMediaId: string | null;
  proofUrl: string | null;
  status: InvoicePaymentStatus;
  createdById: string;
  verifiedById: string | null;
  reviewReason: string | null;
  createdAt: string;
  verifiedAt: string | null;
  reviewedAt: string | null;
}
export interface InvoicePaymentSummary {
  privacyRestricted?: boolean;
  items: InvoicePaymentRecord[];
  paidAmount: number;
  outstandingAmount: number;
}
/** Amount arithmetic stays in integer paise; compatible with the historical Float invoice columns. */
export const invoiceMoney = (value: number) => Math.round(value * 100) / 100;
export function invoiceOutstanding(total: number, paidAmount: number) {
  return Math.max(0, (Math.round(total * 100) - Math.round(paidAmount * 100)) / 100);
}
/** Tax-inclusive receipts recognize only the proportional pretax brokerage amount. */
export function invoiceCommissionRecognized(subtotal: number, total: number, paidAmount: number) {
  if (!(total > 0)) return 0;
  return invoiceMoney((subtotal * Math.max(0, Math.min(total, paidAmount))) / total);
}
