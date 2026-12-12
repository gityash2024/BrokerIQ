import { phoneSchema, leaseInputSchema } from '@brokeriq/shared';

export type OwnerForm = { name: string; phone: string; email: string; notes: string };
export type LeaseForm = {
  tenantName: string;
  tenantPhone: string;
  rent: string;
  startDate: string;
  endDate: string;
  notes: string;
  ownerId: string;
  inventoryId: string;
  listingId: string;
  tenantEmail: string;
  rentDueDay: string;
  deposit: string;
  noticeDays: string;
  lockInEndDate: string;
  paymentTerms: string;
  utilityTerms: string;
  maintenanceTerms: string;
};

export function calendarDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function ownerFormError(form: OwnerForm) {
  if (form.name.trim().length < 2 || form.name.trim().length > 80) return 'Enter a name between 2 and 80 characters.';
  if (!phoneSchema.safeParse(form.phone).success) return 'Enter a valid mobile number.';
  if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Enter a valid email address.';
  if (form.notes.length > 2000) return 'Keep notes within 2000 characters.';
  return '';
}

export function leaseFormError(form: LeaseForm, editing = false) {
  if (form.tenantName.trim().length < 2 || form.tenantName.trim().length > 80) return 'Enter a tenant name between 2 and 80 characters.';
  if (form.tenantPhone && !phoneSchema.safeParse(form.tenantPhone).success) return 'Enter a valid tenant mobile number.';
  if (!form.rent.trim() || !Number.isFinite(Number(form.rent)) || Number(form.rent) < 0) return 'Enter a valid non-negative monthly rent.';
  if (!calendarDate(form.startDate)) return 'Choose a valid start date.';
  if ((editing || form.endDate) && !calendarDate(form.endDate)) return 'Choose a valid end date.';
  if (form.endDate && form.endDate < form.startDate) return 'The end date cannot be before the start date.';
  if (form.notes.length > 2000) return 'Keep notes within 2000 characters.';
  if (form.lockInEndDate && !calendarDate(form.lockInEndDate)) return 'Choose a valid lock-in end date.';
  const parsed = leaseInputSchema.safeParse(leaseFormBody(form, editing));
  if (!parsed.success) return parsed.error.issues[0]?.message || 'Review the lease fields.';
  return '';
}

/** The optional link stays a private inventory link; it never fabricates a public Listing. */
export function leaseFormBody(form: LeaseForm, editing: boolean) {
  return {
    tenantName: form.tenantName.trim(),
    tenantPhone: form.tenantPhone.trim() || null,
    rent: Number(form.rent),
    tenantEmail: form.tenantEmail.trim() || null,
    rentDueDay: form.rentDueDay.trim() ? Number(form.rentDueDay) : null,
    terms: {
      deposit: form.deposit.trim() ? Number(form.deposit) : null,
      noticeDays: form.noticeDays.trim() ? Number(form.noticeDays) : null,
      lockInEndDate: form.lockInEndDate ? new Date(form.lockInEndDate + 'T00:00:00+05:30').toISOString() : null,
      paymentTerms: form.paymentTerms || null,
      utilityTerms: form.utilityTerms || null,
      maintenanceTerms: form.maintenanceTerms || null,
    },
    startDate: form.startDate,
    ...(form.endDate ? { endDate: form.endDate } : {}),
    notes: form.notes || null,
    ...(!editing ? { ...(form.ownerId ? { ownerId: form.ownerId } : {}), inventoryId: form.inventoryId || null, listingId: form.listingId || null } : {}),
  };
}

/** Date-only calculations do not make a lease switch status halfway through an India calendar day. */
export function leaseDaysLeft(endDate: string, now = Date.now()) {
  const currentDay = new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
  const endDay = endDate.slice(0, 10);
  if (!calendarDate(endDay)) return null;
  return Math.round((Date.parse(endDay) - Date.parse(currentDay)) / 86400_000);
}
