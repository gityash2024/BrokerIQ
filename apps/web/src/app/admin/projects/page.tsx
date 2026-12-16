'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { POSSESSION_LABELS, formatPriceShort, type LocalityListItem } from '@brokeriq/shared';
import { api, errorMessage } from '@/lib/api';
import { AdminCrud } from '@/components/admin/crud';
import { Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';

export default function Page() {
  const [seller, setSeller] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const locs = useQuery({ queryKey: ['localities-all'], queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }), staleTime: 600_000 });
  const tax = useQuery({ queryKey: ['taxonomies'], queryFn: () => api<any>('/public/taxonomies', { auth: false }), staleTime: 600_000 });
  return (
    <>
      <AdminCrud
        title="Projects"
        subtitle="New launches & RERA projects — builders से sponsored placement (Featured) बेचें"
        endpoint="/admin/projects"
        serverSearch
        deleteLabel="Deactivate"
        loadItem={(id) => api(`/admin/projects/${id}`)}
        defaults={{ isActive: true, isFeatured: false, configurations: [], amenities: [], photos: [] }}
        fromItem={(p) => ({ ...p, builderName: p.builder?.name ?? '', possessionDate: p.possessionDate ?? null })}
        columns={[
          {
            key: 'name',
            label: 'Project',
            render: (r) => (
              <div>
                <Link href={`/projects/${r.slug}`} target="_blank" className="font-semibold hover:text-brand-600">
                  {r.name}
                </Link>
                <p className="text-xs text-muted">
                  {r.builder?.name} · {r.locality?.name}
                </p>
              </div>
            ),
          },
          {
            key: 'price',
            label: 'Price',
            render: (r) => (r.minPrice ? `${formatPriceShort(r.minPrice)}${r.maxPrice ? ` – ${formatPriceShort(r.maxPrice)}` : ''}` : '—'),
          },
          { key: 'possession', label: 'Possession', render: (r) => (r.possession ? POSSESSION_LABELS[r.possession as keyof typeof POSSESSION_LABELS] : '—') },
          { key: '_count', label: 'Enquiries', render: (r) => r._count?.enquiries ?? 0 },
          {
            key: 'flags',
            label: '',
            render: (r) => (
              <>
                {r.isFeatured && <Badge tone="warning">Featured</Badge>} {!r.isActive && <Badge>Inactive</Badge>}
              </>
            ),
          },
          {
            key: 'seller',
            label: 'Booking checkout',
            render: (row) =>
              row.organizationId && (
                <Button size="sm" variant="secondary" onClick={() => setSeller({ id: row.id, name: row.name })}>
                  Verify seller
                </Button>
              ),
          },
        ]}
        fields={[
          { key: 'name', label: 'Project name', required: true },
          { key: 'builderName', label: 'Builder', required: true, hint: 'नया नाम डालने पर builder अपने-आप बनेगा' },
          { key: 'localityId', label: 'Locality', type: 'select', required: true, options: (locs.data ?? []).map((l) => ({ value: l.id, label: l.name })) },
          { key: 'reraNumber', label: 'RERA number' },
          { key: 'possession', label: 'Possession', type: 'select', options: Object.entries(POSSESSION_LABELS).map(([value, label]) => ({ value, label })) },
          { key: 'possessionDate', label: 'Possession date', type: 'date' },
          { key: 'minPrice', label: 'Min price ₹', type: 'number' },
          { key: 'maxPrice', label: 'Max price ₹', type: 'number' },
          { key: 'totalUnits', label: 'Total units', type: 'number' },
          { key: 'landArea', label: 'Land area', placeholder: '12 acres' },
          { key: 'latitude', label: 'Latitude', type: 'number' },
          { key: 'longitude', label: 'Longitude', type: 'number' },
          { key: 'photos', label: 'Photos', type: 'images' },
          { key: 'description', label: 'Description', type: 'richtext' },
          { key: 'configurations', label: 'Configurations (JSON)', type: 'json', hint: '[{"label":"3 BHK","area":1850,"price":24500000}]' },
          {
            key: 'amenities',
            label: 'Amenities (keys)',
            type: 'tags',
            placeholder: (tax.data?.amenities ?? [])
              .slice(0, 4)
              .map((a: any) => a.key)
              .join(', '),
          },
          { key: 'brochureUrl', label: 'Brochure PDF URL', wide: true },
          { key: 'isFeatured', label: 'Featured / sponsored', type: 'switch' },
          { key: 'isActive', label: 'Active', type: 'switch' },
        ]}
        toBody={(f) => ({
          name: f.name,
          builderName: f.builderName,
          localityId: f.localityId,
          reraNumber: f.reraNumber || null,
          description: f.description || null,
          possession: f.possession || null,
          possessionDate: f.possessionDate ? new Date(f.possessionDate).toISOString() : null,
          minPrice: f.minPrice ?? null,
          maxPrice: f.maxPrice ?? null,
          configurations: Array.isArray(f.configurations) ? f.configurations : [],
          amenities: f.amenities ?? [],
          photos: f.photos ?? [],
          brochureUrl: f.brochureUrl || '',
          latitude: f.latitude ?? null,
          longitude: f.longitude ?? null,
          totalUnits: f.totalUnits ?? null,
          landArea: f.landArea || null,
          isFeatured: !!f.isFeatured,
          isActive: !!f.isActive,
        })}
      />
      {seller && (
        <Dialog
          open
          title="Verify project seller"
          onOpenChange={(open) => {
            if (!open) setSeller(null);
          }}
        >
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              setBusy(true);
              try {
                await api(`/admin/projects/${seller.id}/seller`, {
                  method: 'POST',
                  body: { accountId: fields.get('account'), sellerName: fields.get('sellerName'), verifiedSellerAuthority: fields.has('sellerAuthority') },
                });
                toast.success('Seller account verified');
                setSeller(null);
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="text-sm text-muted">{seller.name}. Confirm the account belongs to the authorized seller or promoter for this project.</p>
            <Field label="Seller or promoter name">
              <Input name="sellerName" required />
            </Field>
            <Field label="Stripe connected account ID">
              <Input name="account" placeholder="acct_…" required />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input name="sellerAuthority" className="mt-1" type="checkbox" required /> I verified this seller’s authority for this project.
            </label>
            <Button type="submit" loading={busy}>
              Verify and save
            </Button>
          </form>
        </Dialog>
      )}
    </>
  );
}
