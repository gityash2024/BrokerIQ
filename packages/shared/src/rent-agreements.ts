import { z } from 'zod';
import type { LeaseRecord } from './owners-leases';

export const rentAgreementSchema = z.object({
  listingId: z.string().optional().nullable(),
  landlordName: z.string().trim().min(2).max(100),
  landlordAddress: z.string().max(300).optional().nullable(),
  landlordPhone: z.string().max(20).optional().nullable(),
  tenantName: z.string().trim().min(2).max(100),
  tenantAddress: z.string().max(300).optional().nullable(),
  tenantPhone: z.string().max(20).optional().nullable(),
  propertyAddress: z.string().trim().min(5).max(300),
  rent: z.number().min(0),
  deposit: z.number().min(0),
  maintenance: z.number().min(0).optional().nullable(),
  startDate: z.coerce.date(),
  months: z.number().int().min(1).max(11).default(11),
  lockInMonths: z.number().int().min(0).max(11).default(0),
  noticeMonths: z.number().int().min(0).max(6).default(1),
  escalationPct: z.number().min(0).max(20).default(0),
  furnishing: z.string().max(30).optional().nullable(),
  extraClauses: z.array(z.string().max(500)).max(10).default([]),
});

export type RentAgreementInput = z.output<typeof rentAgreementSchema>;
export type RentAgreementRecord = Omit<RentAgreementInput, 'startDate'> & {
  id: string;
  version: number;
  revisionRootId: string | null;
  isLatest: boolean;
  startDate: string;
  signStatus: 'DRAFT' | 'SIGNING' | 'SIGNED' | 'SUPERSEDED';
  signatures?: AgreementPartyStatus[];
  digitalSigning?: { status: 'STARTING' | 'SENT' | 'COMPLETED' | 'RECALLED' | 'DECLINED'; mode: 'sandbox' | 'live'; completedAt?: string | null } | null;
};

export function agreementDigitalLabel(record: RentAgreementRecord) {
  switch (record.digitalSigning?.status) {
    case 'STARTING':
      return 'Checking digital request';
    case 'SENT':
      return 'Awaiting digital signatures';
    case 'COMPLETED':
      return record.digitalSigning.mode === 'sandbox' ? 'Sandbox signatures verified' : 'Digital signatures verified';
    case 'RECALLED':
      return 'Digital invitations closed';
    case 'DECLINED':
      return 'Digital signing declined';
    default:
      return null;
  }
}

type AgreementPartyStatus = {
  party: 'LANDLORD' | 'TENANT';
  name: string;
  email: string | null;
  signedAt: string | null;
  invitationStatus?: 'PENDING' | 'SENT' | 'MANUAL' | 'FAILED' | null;
  inviteExpiresAt?: string | null;
};

export function agreementPartyLabel(party: AgreementPartyStatus) {
  if (party.signedAt) return 'confirmed';
  if (party.inviteExpiresAt && Date.parse(party.inviteExpiresAt) <= Date.now()) return 'link expired';
  switch (party.invitationStatus) {
    case 'FAILED':
      return 'delivery failed';
    case 'MANUAL':
      return 'send manually';
    case 'SENT':
      return 'invited';
    default:
      return 'pending';
  }
}

export const RENT_AGREEMENT_TEXT_FIELDS = [
  'landlordName',
  'landlordAddress',
  'landlordPhone',
  'tenantName',
  'tenantAddress',
  'tenantPhone',
  'propertyAddress',
  'rent',
  'deposit',
  'maintenance',
  'startDate',
  'months',
  'lockInMonths',
  'noticeMonths',
  'escalationPct',
  'furnishing',
] as const;

export type RentAgreementField = (typeof RENT_AGREEMENT_TEXT_FIELDS)[number];
export type RentAgreementForm = Record<RentAgreementField | 'extra', string>;

export function rentAgreementForm(source?: Partial<RentAgreementRecord> | null): RentAgreementForm {
  const form = Object.fromEntries(RENT_AGREEMENT_TEXT_FIELDS.map((field) => [field, String(source?.[field] ?? '')])) as Omit<RentAgreementForm, 'extra'>;
  return {
    ...form,
    startDate: form.startDate.slice(0, 10),
    months: form.months || '11',
    lockInMonths: form.lockInMonths || '0',
    noticeMonths: form.noticeMonths || '1',
    escalationPct: form.escalationPct || '0',
    extra: source?.extraClauses?.join('\n') ?? '',
  };
}

export function rentAgreementPayload(form: RentAgreementForm) {
  const number = (field: RentAgreementField) => (form[field] === '' ? undefined : Number(form[field]));
  return {
    landlordName: form.landlordName,
    landlordAddress: form.landlordAddress || null,
    landlordPhone: form.landlordPhone || null,
    tenantName: form.tenantName,
    tenantAddress: form.tenantAddress || null,
    tenantPhone: form.tenantPhone || null,
    propertyAddress: form.propertyAddress,
    rent: number('rent'),
    deposit: number('deposit') ?? 0,
    maintenance: number('maintenance') ?? null,
    startDate: form.startDate,
    months: number('months') ?? 11,
    lockInMonths: number('lockInMonths') ?? 0,
    noticeMonths: number('noticeMonths') ?? 1,
    escalationPct: number('escalationPct') ?? 0,
    furnishing: form.furnishing || null,
    extraClauses: form.extra
      .split('\n')
      .map((term) => term.trim())
      .filter(Boolean),
  };
}

export function rentAgreementLeasePrefill(lease: LeaseRecord): Partial<RentAgreementRecord> {
  const inventory = lease.inventory;
  const propertyAddress = inventory?.sector && inventory.houseNo ? [inventory.houseNo, inventory.unitLabel, inventory.sector].filter(Boolean).join(', ') : '';
  return {
    landlordName: lease.owner?.name ?? '',
    landlordPhone: lease.owner?.phone ?? null,
    tenantName: lease.tenantName,
    tenantPhone: lease.tenantPhone ?? null,
    propertyAddress,
    rent: lease.rent,
    startDate: lease.startDate,
    deposit: lease.terms?.deposit ?? undefined,
    extraClauses: [lease.terms?.paymentTerms, lease.terms?.utilityTerms, lease.terms?.maintenanceTerms].filter((term): term is string => !!term),
  };
}
