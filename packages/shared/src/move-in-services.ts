import { z } from 'zod';

export const MOVE_IN_SERVICES = {
  PACKERS: 'Packers & movers',
  FURNITURE: 'Furniture rental',
  BROADBAND: 'Broadband',
  CLEANING: 'Deep cleaning',
  PAINTING: 'Painting',
  OTHER: 'Other',
} as const;

export const SERVICE_REQUEST_STATUS_LABELS = {
  NEW: 'Requested',
  CONTACTED: 'Contacted',
  QUOTED: 'Quote ready',
  ACCEPTED: 'Quote accepted',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  DONE: 'Completed',
  CANCELLED: 'Cancelled',
  SPAM: 'Closed',
} as const;

export type ServiceRequestStatus = keyof typeof SERVICE_REQUEST_STATUS_LABELS;

export const serviceStaffActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('quote'),
    partnerId: z.string().min(1).max(100).optional(),
    amountPaise: z.number().int().min(1).max(2_000_000_000),
    details: z.string().trim().min(3).max(1200),
  }),
  z.object({ action: z.literal('schedule'), slot: z.iso.datetime({ offset: true }), note: z.string().trim().max(400).optional() }),
  z.object({ action: z.enum(['begin', 'complete', 'contact']), note: z.string().trim().max(400).optional() }),
  z.object({ action: z.literal('cancel'), note: z.string().trim().min(3).max(400) }),
  z.object({ action: z.literal('message'), note: z.string().trim().min(1).max(600) }),
]);

export const serviceCustomerActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), version: z.number().int().positive() }),
  z.object({ action: z.literal('cancel'), note: z.string().trim().max(400).optional() }),
  z.object({ action: z.literal('message'), note: z.string().trim().min(1).max(600) }),
]);

export type ServiceStaffAction = z.output<typeof serviceStaffActionSchema>;
export type ServiceCustomerAction = z.output<typeof serviceCustomerActionSchema>;

export interface MoveInVendor {
  id: string;
  name: string;
  category: keyof typeof MOVE_IN_SERVICES;
  logoUrl: string | null;
  description: string | null;
  offer: string | null;
  website: string | null;
}

export interface ServiceRequestDetails {
  id: string;
  status: ServiceRequestStatus;
  partner: Pick<MoveInVendor, 'id' | 'name' | 'category'>;
  name: string;
  phone: string;
  notes: string | null;
  preferredDate: string | null;
  slot: string | null;
  createdAt: string;
  updatedAt: string;
  quote: {
    version: number;
    amountPaise: number;
    details: string;
    partnerId: string;
    partnerName: string;
    createdAt: string;
    acceptedAt: string | null;
  } | null;
  timeline: {
    id: string;
    action: string;
    author: 'CUSTOMER' | 'STAFF' | 'SYSTEM';
    note: string | null;
    createdAt: string;
  }[];
}

export function formatServiceQuote(amountPaise: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amountPaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amountPaise / 100);
}
