'use client';

import { useQuery } from '@tanstack/react-query';
import { FURNISHING_LABELS, PROPERTY_TYPE_LABELS, formatINR, whatsappLink, type Furnishing, type PropertyType } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { Button } from '../ui/button';

export function FirmSearchProperty({ token }: { token: string }) {
  const q = useQuery({
    queryKey: ['firm-whatsapp-property', token],
    queryFn: () =>
      api<{
        bedrooms: number | null;
        propertyType: PropertyType;
        furnishing: Furnishing | null;
        locality: { name: string };
        price: number;
        organization: { name: string; whatsapp: string | null };
      }>(`/public/wabot/properties/${encodeURIComponent(token)}`, { auth: false }),
    retry: false,
  });
  const listing = q.data;
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-14">
      <section className="card space-y-3 p-6">
        <p className="text-sm text-muted">{listing?.organization.name ?? 'BrokerIQ WhatsApp search'}</p>
        {q.isError ? (
          <h1 className="text-xl font-semibold">This property is unavailable.</h1>
        ) : listing ? (
          <>
            <h1 className="font-display text-2xl font-semibold">
              {listing.bedrooms ? `${listing.bedrooms} BHK · ` : ''}
              {PROPERTY_TYPE_LABELS[listing.propertyType]}
            </h1>
            <p className="text-sm text-muted">
              {listing.locality.name}
              {listing.furnishing ? ` · ${FURNISHING_LABELS[listing.furnishing]}` : ''}
            </p>
            <p className="font-display text-xl font-semibold">{formatINR(listing.price)}/month</p>
            {listing.organization.whatsapp ? (
              <Button external variant="whatsapp" href={whatsappLink(listing.organization.whatsapp, `I’d like to arrange a visit: ${window.location.href}`)}>
                Request a visit
              </Button>
            ) : (
              <p className="text-sm text-muted">Reply in your WhatsApp conversation with the broker to request a visit.</p>
            )}
          </>
        ) : (
          <p>Loading property…</p>
        )}
      </section>
    </main>
  );
}
