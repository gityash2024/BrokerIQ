import { leaseUtilityInputSchema, type RentBill, type RentStatement } from '@brokeriq/shared';
import type { Tenancy } from '@prisma/client';
import { istDay } from '../../common/utils';

type Lease = Pick<Tenancy, 'startDate' | 'endDate' | 'rent' | 'rentDueDay' | 'rentTrackingMonth' | 'rentOpeningPaise' | 'operations'>;
type Receipt = { month: string; amount: number };
const monthAt = (date: Date) => istDay(date).slice(0, 7);
const advance = (month: string) => {
  const [year, position] = month.split('-').map(Number);
  return new Date(Date.UTC(year, position, 1)).toISOString().slice(0, 7);
};

export function rentBills(lease: Lease, receipts: Receipt[], now = new Date()): RentStatement {
  const month = monthAt(now);
  const start = monthAt(lease.startDate);
  const end = monthAt(lease.endDate);
  const last = end < month ? end : month;
  const tracking = lease.rentTrackingMonth ?? month;
  const first = start > tracking ? start : tracking;
  const paid = new Map<string, number>();
  for (const receipt of receipts) paid.set(receipt.month, (paid.get(receipt.month) ?? 0) + Math.round(receipt.amount * 100));
  const utilities = new Map<string, RentBill['utilities']>();
  if (Array.isArray(lease.operations)) {
    for (const item of lease.operations) {
      if (!item || typeof item !== 'object' || Array.isArray(item) || item.status !== 'APPROVED') continue;
      const row = leaseUtilityInputSchema.safeParse(item.details);
      if (!row.success) continue;
      const period = utilities.get(row.data.period) ?? [];
      period.push({ title: row.data.title, amountPaise: Math.round(row.data.amount * 100) });
      utilities.set(row.data.period, period);
    }
  }
  const periods: RentBill[] = [];
  let outstandingPaise = 0;
  let arrearsPaise = 0;
  for (let period = first; period <= last; period = advance(period)) {
    const charges = utilities.get(period) ?? [];
    const utilitiesPaise = charges.reduce((total, item) => total + item.amountPaise, 0);
    const openingPaise = period === first ? lease.rentOpeningPaise : 0;
    const rentPaise = Math.round(lease.rent * 100);
    const receivedPaise = paid.get(period) ?? 0;
    const balance = Math.max(0, rentPaise + openingPaise + utilitiesPaise - receivedPaise);
    const dueOn = lease.rentDueDay ? `${period}-${String(lease.rentDueDay).padStart(2, '0')}` : null;
    periods.push({ month: period, dueOn, rentPaise, openingPaise, utilitiesPaise, receivedPaise, outstandingPaise: balance, utilities: charges });
    outstandingPaise += balance;
    if (period < month || (dueOn && dueOn < istDay(now))) arrearsPaise += balance;
  }
  return {
    trackingMonth: lease.rentTrackingMonth,
    effectiveMonth: first,
    openingPaise: lease.rentOpeningPaise,
    outstandingPaise,
    arrearsPaise,
    periods: periods.reverse(),
  };
}
