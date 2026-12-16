'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, Blocks, Clock3, Search } from 'lucide-react';
import { brokerCatalogDestinations, catalogModules, workspaceLinkAccess, PRODUCT_CATALOG_FILTERS, type ProductCatalogFilter } from '@brokeriq/shared';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, captureAccountContext, assertAccountContext, AccountScopeChangedError, errorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useConfig } from '@/lib/config';
import { useAuth } from '@/lib/auth';
import { Dialog } from '@/components/ui/dialog';

export function ProductCatalog({ embedded = false }: { embedded?: boolean } = {}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState<ProductCatalogFilter>(embedded ? 'roadmap' : 'all');
  const { modules } = useConfig();
  const { user: actor } = useAuth();
  const role = actor?.role ?? 'PUBLIC';
  const { t } = useI18n();
  const access = useQuery({
    queryKey: ['plan-access', actor?.id, actor?.organizationId, role],
    queryFn: () => api<{ lockedModules: { key: string; minimumPlan: string }[] }>('/broker/billing/access'),
    enabled: (embedded || open) && ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(role) && modules?.billing?.state === 'ACTIVE',
  });
  const [requesting, setRequesting] = useState<string | null>(null);
  const request = async (key: string) => {
    const owner = captureAccountContext();
    setRequesting(key);
    try {
      await api('/broker/billing/access-requests', { method: 'POST', body: { moduleKey: key }, ownerContext: owner });
      assertAccountContext(owner);
      toast.success(t('Request sent to your firm admin.'));
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) toast.error(errorMessage(e));
    } finally {
      try {
        assertAccountContext(owner);
        setRequesting(null);
      } catch {
        /* The current account owns its request state. */
      }
    }
  };
  const destinations = brokerCatalogDestinations(actor, modules);
  const query = search.trim().toLowerCase();
  const states = (['ACTIVE', 'COMING_SOON'] as const).filter(
    (state) => filter === 'all' || (filter === 'available' ? state === 'ACTIVE' : state === 'COMING_SOON'),
  );
  const catalogue = catalogModules(modules, role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : role);
  const admin: Record<string, string> = {
    consumer: '/admin/listings',
    today: '/admin',
    inventory: '/admin/inventory',
    directory: '/admin/inventory/directory',
    leads: '/admin/enquiries',
    inbox: '/admin/chat-reports',
    automation: '/admin/system',
    tenant_requirements: '/admin/enquiries',
    slot_booking: '/admin/visit-verification',
    flatmates: '/admin/content',
    move_in_services: '/admin/services',
  };
  const user: Record<string, string> = {
    consumer: '/user',
    tenant_requirements: '/user/account/requirements',
    slot_booking: '/user/account/visits',
    commute: '/user/search',
    flatmates: '/user/account/flatmates',
    rent_agreement: '/user/account/agreements',
    move_in_services: '/user/account/services',
  };
  const hrefFor = (item: (typeof catalogue)[number]) => {
    if (role === 'SUPER_ADMIN') return admin[item.key];
    if (role === 'USER') return user[item.key];
    const destination = destinations.find((link) => link.module === item.key)?.href;
    if (destination || !item.href || !embedded) return destination ?? item.href;
    return workspaceLinkAccess(actor, modules, { href: item.href, label: item.name, module: item.key }) ? undefined : item.href;
  };
  const items = catalogue
    .map((item) => ({ ...item, href: hrefFor(item) }))
    .filter(
      (item) => states.includes(item.state) && (item.state === 'COMING_SOON' || item.href) && `${item.name} ${item.description}`.toLowerCase().includes(query),
    );
  const tools =
    role === 'BROKER_ADMIN'
      ? [
          {
            name: 'Scanner · Inventory & Requirements',
            description: 'Camera, register pages, gallery and source review',
            href: '/broker/scanner',
            key: 'inventory',
          },
          { name: 'PDF Inventory', description: 'Import property listings from PDF', href: '/broker/inventory/pdf', key: 'inventory' },
          {
            name: 'Public rental draft scanner',
            description: 'Page preview, rotate, extraction and listing drafts',
            href: '/broker/scanner/listing-drafts',
            key: 'inventory',
          },
          {
            name: 'Requirements & matching',
            description: 'Separate client needs, budgets and matching inventory',
            href: '/broker/leads/requirements',
            key: 'leads',
          },
        ].filter((tool) => catalogue.some((item) => item.key === tool.key && item.state === 'ACTIVE'))
      : [];
  const matchingTools = filter === 'roadmap' ? [] : tools.filter((tool) => `${tool.name} ${tool.description}`.toLowerCase().includes(query));
  const content = (
    <>
      <p className="text-sm leading-6 text-muted">Find a tool in your workspace or browse upcoming features.</p>
      <div className="my-5 flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-4">
        <Search className="size-4 text-muted" />
        <input
          aria-label="Search product features"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search features, scanner, workflows…"
          className="min-h-12 min-w-0 flex-1 bg-transparent text-sm outline-none"
        />
      </div>
      <div role="group" aria-label={t('Filter product features')} className="mb-5 inline-flex flex-wrap gap-1 rounded-xl bg-surface-2 p-1">
        {PRODUCT_CATALOG_FILTERS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${filter === value ? 'bg-surface text-brand-700 shadow-sm' : 'text-muted hover:text-fg'}`}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {!!matchingTools.length && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2">
          {matchingTools.map((tool) => (
            <Link key={tool.href} href={tool.href} onClick={() => setOpen(false)} className="rounded-2xl border border-brand-500/20 bg-brand-500/5 p-4">
              <p className="flex items-center justify-between gap-3 text-sm font-semibold">
                {tool.name}
                <ArrowUpRight className="size-4 shrink-0 text-brand-600" />
              </p>
              <p className="mt-2 text-xs leading-5 text-muted">{tool.description}</p>
            </Link>
          ))}
        </div>
      )}
      {states
        .filter((state) => items.some((item) => item.state === state))
        .map((state) => (
          <section key={state} className="mb-6">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted">
              {state === 'ACTIVE' ? 'Available in your workspace' : 'Coming soon · Product roadmap'}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {items
                .filter((item) => item.state === state)
                .map((item) => {
                  const { href } = item;
                  const locked = access.data?.lockedModules.find((x) => x.key === item.key);
                  const content = (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-semibold">{item.name}</h3>
                        {state === 'COMING_SOON' ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-[10px] font-semibold text-muted">
                            <Clock3 className="size-3" />
                            Coming soon
                          </span>
                        ) : href ? (
                          <ArrowUpRight className="size-4 shrink-0 text-brand-600" />
                        ) : null}
                      </div>
                      <p className="mt-2 text-xs leading-5 text-muted">{item.description}</p>
                    </>
                  );
                  return state === 'ACTIVE' && href ? (
                    <article key={item.key} className="rounded-2xl border border-line p-4 transition hover:border-brand-400">
                      <Link href={href} onClick={() => setOpen(false)} className="block">
                        {content}
                      </Link>
                      {locked && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs">
                          <span className="text-muted">
                            {t('Required plan')}: <b>{locked.minimumPlan}</b>
                            <br />
                            {t('Existing records remain available.')}
                          </span>
                          {role === 'BROKER_ADMIN' ? (
                            <Link
                              href="/broker/billing"
                              onClick={() => setOpen(false)}
                              className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-brand-700"
                            >
                              {t('View plans')}
                            </Link>
                          ) : (
                            <button
                              disabled={!!requesting}
                              onClick={() => void request(item.key)}
                              className="min-h-11 rounded-lg px-2 font-semibold text-brand-700 disabled:opacity-50"
                            >
                              {t('Request access')}
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  ) : (
                    <article key={item.key} aria-disabled="true" className="rounded-2xl border border-dashed border-line bg-surface/60 p-4">
                      {content}
                    </article>
                  );
                })}
            </div>
          </section>
        ))}
      {items.length === 0 && matchingTools.length === 0 && <p className="p-6 text-center text-sm text-muted">No matching features.</p>}
    </>
  );
  if (embedded) return content;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Product features & upcoming"
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs font-semibold hover:border-brand-400"
      >
        <Blocks className="size-4 text-brand-600" />
        <span className="hidden md:inline">Product features</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen} title="Your product workspace" size="xl">
        {content}
      </Dialog>
    </>
  );
}
