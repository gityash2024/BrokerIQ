'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { formatINR, formatUiDate, type OwnerLeasesResponse } from '@brokeriq/shared';
import { api, captureAccountContext } from '@/lib/api';
import { ApiErrorState } from '@/components/ui/api-error';
import { Button } from '@/components/ui/button';
import { LeaseOperationsPanel } from './lease-operations';
import { RentProofPanel } from './rent-proofs';
import { useFlag } from '@/lib/config';

export function OwnerLeases() {
  const rentEnabled = useFlag('rent_tracker');
  const context = useRef(captureAccountContext()).current;
  const read = useQuery({
    queryKey: ['owner-leases', context.scope],
    queryFn: () => api<OwnerLeasesResponse>('/owner/leases', { ownerContext: context }),
    refetchInterval: 15000,
  });
  const [selected, setSelected] = useState<string | null>(null),
    data = read.isError ? undefined : read.data;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <KeyRound className="size-5 text-brand-600" /> My leases
          </h2>
          <p className="text-sm text-muted">Only leases for properties explicitly linked to your account appear here.</p>
        </div>
        {data && (
          <p className="text-sm">
            {data.activeLeases} active · {formatINR(data.monthlyRent)}/month agreed rent
          </p>
        )}
      </div>
      {read.isError ? (
        <ApiErrorState error={read.error} onRetry={() => void read.refetch()} />
      ) : read.isPending ? (
        <p role="status">Loading leases…</p>
      ) : !data?.items.length ? (
        <p className="card p-4 text-sm text-muted">
          No linked leases yet. Ask your broker to link your property and lease; existing records stay with the firm.
        </p>
      ) : (
        data.items.map((lease) => (
          <article key={lease.id} className="card min-w-0 space-y-3 p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words font-semibold" data-no-i18n>
                  {[lease.inventory?.propertyCode, lease.inventory?.sector, lease.inventory?.houseNo].filter(Boolean).join(' · ') || 'Linked property'}
                </h3>
                <p className="text-sm text-muted" data-no-i18n>
                  {lease.tenantName}
                </p>
              </div>
              <span className="h-fit rounded-full border border-line px-2 py-1 text-xs">{lease.status}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-semibold leading-normal">
                {formatINR(lease.rent)}
                <span className="ms-1 text-sm font-normal text-muted">/month</span>
              </p>
              <p className="text-sm text-muted">
                {formatUiDate(lease.startDate)} → {formatUiDate(lease.endDate)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {lease.rentDueDay && <span>Due day {lease.rentDueDay}</span>}
              {lease.terms?.deposit != null && <span>Deposit {formatINR(lease.terms.deposit)}</span>}
              {lease.terms?.noticeDays != null && <span>Notice {lease.terms.noticeDays} days</span>}
            </div>
            <Button size="sm" variant="secondary" onClick={() => setSelected(selected === lease.id ? null : lease.id)}>
              {selected === lease.id ? 'Close activity' : 'Bills, requests & move-out'}
            </Button>
            {selected === lease.id && <LeaseOperationsPanel lease={lease} workspace="owner" />}
            {selected === lease.id && rentEnabled && <RentProofPanel leaseId={lease.id} workspace="owner" />}
          </article>
        ))
      )}
    </section>
  );
}
