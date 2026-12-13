'use client';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Link2, ShieldCheck, Unlink, ArrowLeft } from 'lucide-react';
import {
  hasDelegatedAccess,
  inventoryClientLinkSchema,
  type ClientLinkPreview,
  type InventoryClientLink,
  type InventoryClientLinkInput,
  type LedgerItem,
} from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { VisitPropertyPicker } from './visit-property-picker';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { ApiErrorState } from '@/components/ui/api-error';
import { toast } from 'sonner';

export function InventoryClientLinksPage() {
  const { user } = useAuth();
  return <ScopedClientLinks key={JSON.stringify([user?.id, user?.organization?.id, user?.role, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function ScopedClientLinks() {
  const { user } = useAuth(),
    params = useSearchParams();
  const owner = useRef(captureAccountContext()).current,
    alive = useRef(true),
    lock = useRef(false);
  const allowed = hasDelegatedAccess(user, 'inventory', 'view');
  const [tab, setTab] = useState<'new' | 'links'>('new');
  const [items, setItems] = useState<LedgerItem[]>([]),
    [days, setDays] = useState('7');
  const [mode, setMode] = useState<InventoryClientLinkInput['mediaMode']>('BOTH');
  const [review, setReview] = useState<{ input: InventoryClientLinkInput; preview: ClientLinkPreview } | null>(null);
  const [ready, setReady] = useState<InventoryClientLink | null>(null),
    [busy, setBusy] = useState(false);
  const links = useQuery({
    queryKey: ['inventory-client-links', owner.scope, owner.revision],
    queryFn: () => api<InventoryClientLink[]>('/inventory/client-links', { ownerContext: owner }),
    enabled: allowed,
    refetchInterval: 60000,
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const ids = params.get('ids') ?? '';
  useEffect(() => {
    if (!allowed || !ids) return;
    let canceled = false;
    const selected = [...new Set(ids.split(',').filter((id) => /^[a-zA-Z0-9_-]{1,64}$/.test(id)))].slice(0, 20);
    Promise.all(selected.map((id) => api<LedgerItem>('/inventory/' + id, { ownerContext: owner })))
      .then((rows) => {
        assertAccountContext(owner);
        if (!canceled) setItems(rows);
      })
      .catch((e) => {
        if (!canceled) toast.error(errorMessage(e));
      });
    return () => {
      canceled = true;
    };
  }, [ids, allowed, owner]);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      assertAccountContext(owner);
      await work();
    } catch (e) {
      if (alive.current) toast.error(errorMessage(e));
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function choose(rows: LedgerItem[]) {
    if (rows.length > 20) return toast.info('Choose up to 20 properties for one link.');
    setItems(rows);
    setReview(null);
  }
  async function preview() {
    await run(async () => {
      const rows = await Promise.all(items.map((item) => api<LedgerItem>('/inventory/' + item.id, { ownerContext: owner })));
      const input = inventoryClientLinkSchema.parse({
        properties: rows.map((row) => ({ id: row.id, expectedRevision: row.revision })),
        mediaMode: mode,
        validityDays: Number(days),
        clientMutationId: crypto.randomUUID(),
      });
      const result = await api<ClientLinkPreview>('/inventory/client-links/preview', { method: 'POST', body: input, ownerContext: owner });
      assertAccountContext(owner);
      if (alive.current) {
        setItems(rows);
        setReview({ input, preview: result });
      }
    });
  }
  async function createLink() {
    if (!review) return;
    await run(async () => {
      const result = await api<InventoryClientLink>('/inventory/client-links', { method: 'POST', body: review.input, ownerContext: owner });
      assertAccountContext(owner);
      if (alive.current) {
        setReady(result);
        void links.refetch();
      }
    });
  }
  async function copy(row: InventoryClientLink, share = false) {
    await run(async () => {
      const current = (await api<InventoryClientLink[]>('/inventory/client-links', { ownerContext: owner })).find((link) => link.id === row.id);
      assertAccountContext(owner);
      if (!alive.current || !current || current.revokedAt || Date.parse(current.expiresAt) <= Date.now())
        throw new Error('This link has ended. Create a new link.');
      if (share && navigator.share) await navigator.share({ title: 'Selected properties', url: current.url });
      else {
        await navigator.clipboard.writeText(current.url);
        toast.success('Client link copied');
      }
    });
  }
  async function revoke(row: InventoryClientLink) {
    if (!confirm('Revoke this client link? It will stop opening immediately.')) return;
    await run(async () => {
      await api('/inventory/client-links/' + row.id + '/revoke', { method: 'POST', ownerContext: owner });
      assertAccountContext(owner);
      if (alive.current) {
        setReady(null);
        await links.refetch();
        toast.success('Client link revoked');
      }
    });
  }
  if (!allowed) return <p>Ask your Broker Admin for Inventory view permission.</p>;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader
        title="Client property links"
        subtitle="One private link for your selected properties"
        actions={
          <Button variant="secondary" href="/broker/inventory">
            <ArrowLeft className="size-4" /> Inventory
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Client links">
        <Button role="tab" aria-selected={tab === 'new'} variant={tab === 'new' ? 'primary' : 'secondary'} onClick={() => setTab('new')}>
          <Link2 className="size-4" /> New link
        </Button>
        <Button
          role="tab"
          aria-selected={tab === 'links'}
          variant={tab === 'links' ? 'primary' : 'secondary'}
          onClick={() => {
            setTab('links');
            void links.refetch();
          }}
        >
          Manage links
        </Button>
      </div>
      <div className="flex gap-2 rounded-xl border border-line bg-surface-2 p-3 text-sm text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
        <p>Owner contacts, exact house/unit, grade and tenant type stay private. Only reviewed media is included. Details update while the link is active.</p>
      </div>
      {tab === 'new' ? (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section className="card min-w-0 p-4" aria-label="Select client-link properties">
            {review ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">Client preview · {review.preview.properties.length} properties</h2>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReview(null)}>
                    Change selection
                  </Button>
                </div>
                <p className="text-xs text-muted">This is the information the client can see. Prices and permitted media remain current.</p>
                {review.preview.properties.map((property) => (
                  <article key={property.key} className="rounded-xl border border-line p-3">
                    <div className="space-y-1 text-sm leading-6">
                      {property.caption.split('\n').map((line) => (
                        <p key={line} data-no-i18n>
                          {line}
                        </p>
                      ))}
                    </div>
                    {!!property.facts.length && (
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer font-medium">More property details</summary>
                        <dl className="mt-2 space-y-1">
                          {property.facts.map((fact) => (
                            <div key={fact.label} className="flex flex-wrap justify-between gap-2">
                              <dt className="text-muted">{fact.label}</dt>
                              <dd data-no-i18n>{fact.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    )}
                    <p className="mt-2 text-xs text-muted">
                      {property.photoCount} reviewed {property.photoCount === 1 ? 'photo' : 'photos'} · {property.videoCount} reviewed{' '}
                      {property.videoCount === 1 ? 'video' : 'videos'}
                    </p>
                  </article>
                ))}
                {!!review.preview.reviewRequired.length && (
                  <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    <p className="font-semibold">Media review needed</p>
                    <p>Ask Broker Admin to review media, or return and choose Details only.</p>
                    {review.preview.reviewRequired.map((item) => (
                      <Button key={item.inventoryId} variant="link" size="sm" href={'/broker/inventory/' + item.inventoryId} external>
                        {item.propertyCode} · Property review <ExternalLink className="size-3" />
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <VisitPropertyPicker value={null} onChange={() => undefined} purpose="photos" multiple={{ values: items, onChange: choose }} />
            )}
          </section>
          <aside className="card h-fit space-y-4 p-4 lg:sticky lg:top-4" aria-label="Client link settings">
            <div>
              <p className="text-xs text-muted">Selected properties</p>
              <p className="text-2xl font-semibold">
                {items.length}
                <span className="ml-1 text-sm font-normal text-muted">/ 20</span>
              </p>
            </div>
            <label className="block space-y-1 text-sm font-medium">
              Include
              <Select aria-label="Client link media" value={mode} disabled={busy || !!review} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="BOTH">Reviewed photos + videos</option>
                <option value="PHOTOS">Reviewed photos only</option>
                <option value="VIDEOS">Reviewed videos only</option>
                <option value="DETAILS">Details only</option>
              </Select>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Valid for (days)
              <Input
                aria-label="Client link validity days"
                type="number"
                min={1}
                max={30}
                value={days}
                disabled={busy || !!review}
                onChange={(e) => setDays(e.target.value)}
              />
              <span className="text-xs font-normal text-muted">1–30 days · Revoke at any time</span>
            </label>
            <div className="space-y-2 text-xs text-muted">
              <p className="flex items-center gap-2">
                <Check className="size-4 text-emerald-600" /> Latest permitted details
              </p>
              <p className="flex items-center gap-2">
                <Check className="size-4 text-emerald-600" /> Access checked on every visit
              </p>
            </div>
            <Button
              className="w-full min-h-11"
              loading={busy}
              disabled={busy || !items.length || !!review?.preview.reviewRequired.length}
              onClick={() => void (review ? createLink() : preview())}
            >
              {review ? 'Create client link' : 'Review client preview'}
            </Button>
          </aside>
        </div>
      ) : (
        <section className="space-y-3" aria-label="Existing client links">
          <p className="text-xs text-muted">Latest 100 links · Your links and authorized firm links</p>
          {links.isError ? (
            <ApiErrorState error={links.error} onRetry={() => void links.refetch()} />
          ) : links.isLoading ? (
            <p>Loading links…</p>
          ) : !links.data?.length ? (
            <div className="card p-8 text-center text-muted">No client links yet. Select properties to create your first link.</div>
          ) : (
            links.data.map((row) => {
              const ended = !!row.revokedAt || Date.parse(row.expiresAt) <= Date.now();
              return (
                <article key={row.id} className="card flex min-w-0 flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {row.propertyCount} properties{' '}
                      <span className={'ml-2 text-xs ' + (ended ? 'text-muted' : 'text-emerald-700')}>
                        {row.revokedAt ? 'Revoked' : ended ? 'Expired' : 'Active'}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {row.mediaMode === 'DETAILS' ? 'Details only' : 'Reviewed media'} · Ends {new Date(row.expiresAt).toLocaleString('en-GB')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" disabled={busy || ended} onClick={() => void copy(row)}>
                      <Copy className="size-4" /> Copy
                    </Button>
                    <Button size="sm" variant="secondary" href={row.url} external disabled={ended}>
                      <ExternalLink className="size-4" /> Open
                    </Button>
                    {row.canRevoke && !ended && (
                      <Button size="sm" variant="dangerOutline" disabled={busy} onClick={() => void revoke(row)}>
                        <Unlink className="size-4" /> Revoke
                      </Button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}
      <Dialog
        open={!!ready}
        onOpenChange={(open) => !open && setReady(null)}
        title="Client link ready"
        description="Copy or share when you are ready. No message has been sent."
        footer={
          <Button
            variant="secondary"
            onClick={() => {
              setReady(null);
              setTab('links');
            }}
          >
            Manage links
          </Button>
        }
      >
        {ready && (
          <div className="space-y-4">
            <p className="text-sm">
              {ready.propertyCount} properties · Valid until {new Date(ready.expiresAt).toLocaleString('en-GB')}
            </p>
            <p className="break-all rounded-xl bg-surface-2 p-3 text-sm">{ready.url}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void copy(ready)}>
                <Copy className="size-4" /> Copy link
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => void copy(ready, true)}>
                Share
              </Button>
              <Button variant="secondary" href={ready.url} external>
                Open preview <ExternalLink className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
