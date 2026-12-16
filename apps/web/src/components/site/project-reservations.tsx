'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2, CalendarClock, CreditCard } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, projectReservationLabels, projectScope, type ProjectReservationRecord, type SaleProjectUnit } from '@brokeriq/shared';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/utils';

const historyPath = '/user/account/project-reservations';

export function ProjectUnits({ slug }: { slug: string }) {
  const { user } = useAuth();
  const [unit, setUnit] = useState<SaleProjectUnit | null>(null);
  const [phone, setPhone] = useState('');
  const [requested, setRequested] = useState(false);
  const keys = useRef<Record<string, string>>({});
  const units = useQuery({ queryKey: ['public-sale-units', slug], queryFn: () => api<SaleProjectUnit[]>(`/public/projects/${slug}/units`, { auth: false }) });
  const request = useMutation({
    mutationFn: async () => {
      if (!unit) return;
      const requestKey = keys.current[unit.id] ?? (keys.current[unit.id] = crypto.randomUUID());
      return api('/me/project-reservations', { method: 'POST', body: { unitId: unit.id, requestKey, phone: phone || undefined } });
    },
    onSuccess: () => {
      setUnit(null);
      setRequested(true);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  if (units.isError) return <ApiErrorState error={units.error} onRetry={() => units.refetch()} />;
  if (!units.data?.length) return null;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Project units</h2>
        {user?.role === 'USER' && (
          <Button size="sm" variant="secondary" href={historyPath}>
            My reservations
          </Button>
        )}
      </div>
      {requested && (
        <p className="rounded-xl bg-surface-2 p-3 text-sm" role="status">
          Reservation requested. You can follow its progress in My reservations.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {units.data.map((item) => (
          <article className="card flex flex-col items-start gap-2 p-4" key={item.id}>
            <div className="flex w-full flex-wrap justify-between gap-2">
              <span className="font-semibold">
                {item.tower} · {item.label}
              </span>
              <Badge>{item.availability === 'AVAILABLE' ? 'Available' : projectReservationLabels[item.availability as 'HELD' | 'BOOKED' | 'SOLD']}</Badge>
            </div>
            <p className="text-sm text-muted">
              {[item.configuration, item.floor && `Floor ${item.floor}`, item.areaSqFt && `${item.areaSqFt} sq ft`].filter(Boolean).join(' · ')}
            </p>
            <p className="text-lg font-semibold">{formatINR(item.pricePaise / 100)}</p>
            <p className="text-sm text-muted">Booking amount {formatINR(item.bookingPaise / 100)}</p>
            {item.availability === 'AVAILABLE' &&
              (user?.role === 'USER' ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setUnit(item);
                    setPhone(user.phone ?? '');
                  }}
                >
                  Request reservation
                </Button>
              ) : (
                !user && (
                  <Button size="sm" href="/login">
                    Sign in to request
                  </Button>
                )
              ))}
          </article>
        ))}
      </div>
      {unit && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setUnit(null);
          }}
          title="Request reservation"
        >
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              request.mutate();
            }}
          >
            <p className="text-sm text-muted">
              {unit.tower} · {unit.label}. The broker reviews requests before a unit is held.
            </p>
            <Field label="Contact number">
              <Input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Button type="submit" loading={request.isPending}>
              Send request
            </Button>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export function MyProjectReservations() {
  const entries = useQuery({ queryKey: ['my-sale-project-reservations'], queryFn: () => api<ProjectReservationRecord[]>('/me/project-reservations') });
  const action = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'checkout' | 'cancel' }) =>
      api<{ url?: string }>(`/me/project-reservations/${id}/${kind}`, { method: 'POST', body: {} }),
    onSuccess: async (row) => {
      if (row.url) window.location.assign(row.url);
      else await entries.refetch();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-semibold">Project reservations</h1>
        <Button href="/projects" variant="secondary">
          Browse projects
        </Button>
      </div>
      {entries.isPending ? (
        <LoadingArtwork className="h-28" />
      ) : entries.isError ? (
        <ApiErrorState error={entries.error} onRetry={() => entries.refetch()} />
      ) : !entries.data?.length ? (
        <Empty icon={<Building2 className="size-6" />} title="No project reservations yet" />
      ) : (
        entries.data.map((row) => {
          const seller = row.unit.tower.project.sellerAccount;
          return (
            <article key={row.id} className="card flex flex-wrap justify-between gap-3 p-4">
              <div className="space-y-1">
                <p className="font-semibold">{projectScope(row)}</p>
                <p className="text-sm text-muted">Booking amount {formatINR(row.bookingPaise / 100)}</p>
                {row.status === 'HELD' && row.holdUntil && (
                  <p className="flex items-center gap-1.5 text-sm">
                    <CalendarClock className="size-4" /> Hold until {formatDate(row.holdUntil, { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                )}
                {row.status === 'HELD' && seller && (
                  <p className="text-sm text-muted">
                    {seller.liveMode ? 'Payee' : 'Sandbox payee'} · {seller.sellerName}
                  </p>
                )}
                {row.payment?.status === 'REVIEW' && <p className="text-sm text-muted">Your payment is under review.</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{projectReservationLabels[row.status]}</Badge>
                {row.status === 'REQUESTED' && (
                  <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => action.mutate({ id: row.id, kind: 'cancel' })}>
                    Withdraw
                  </Button>
                )}
                {row.status === 'HELD' && seller && (
                  <Button size="sm" disabled={action.isPending} onClick={() => action.mutate({ id: row.id, kind: 'checkout' })}>
                    <CreditCard className="size-4" /> {seller.liveMode ? 'Pay booking amount' : 'Open test checkout'}
                  </Button>
                )}
              </div>
            </article>
          );
        })
      )}
    </section>
  );
}
