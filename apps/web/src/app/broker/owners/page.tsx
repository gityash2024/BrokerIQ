'use client';

import Link from 'next/link';
import { Suspense, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  ClipboardCheck,
  Edit3,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import {
  formatINR,
  hasDelegatedAccess,
  phoneSchema,
  whatsappLink,
  ownerInputSchema,
  leaseInputSchema,
  type OwnerRecord,
  type OwnerDetail,
  type LeaseRecord,
  type OwnersOverview,
  type OwnerListingSummary,
  type OwnerInventorySummary,
} from '@brokeriq/shared';
import { api, ApiError, captureAccountContext, assertAccountContext } from '@/lib/api';
import { del, patch, post, useApiMutation } from '@/lib/hooks';
import { useRouteState } from '@/lib/navigation';
import { useFormDraft } from '@/lib/use-form-draft';
import { useI18n } from '@/lib/i18n';
import { cn, formatDate } from '@/lib/utils';
import { useFlag } from '@/lib/config';
import { useAuth } from '@/lib/auth';
import { PageHeader } from '@/components/panel/shell';
import { Segmented } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { ApiErrorState } from '@/components/ui/api-error';
import { FormDraftNotice } from '@/components/broker/form-draft-notice';
import { OwnerReportCard } from '@/components/broker/growth-tools';
import { LeaseOperationsPanel } from '@/components/broker/lease-operations';
import { InspectionDialog, OwnerPaymentCard, RentDialog } from '@/components/broker/lease-tools';

type Listing = OwnerListingSummary;
type Lease = LeaseRecord;
type Owner = OwnerRecord & Partial<Pick<OwnerDetail, 'listings' | 'inventoryItems'>>;
type OverviewData = OwnersOverview;
type Tab = 'overview' | 'owners' | 'leases';
type LeaseFilter = 'ALL' | 'ACTIVE' | 'ENDING' | 'RENEWED' | 'ENDED';
const daysLeft = (date: string) => Math.ceil((Date.parse(date) - Date.now()) / 86400_000);
const leaseLabel = (lease: Lease) =>
  lease.inventory ? [lease.inventory.propertyCode, lease.inventory.sector].filter(Boolean).join(' · ') : lease.listing?.title || 'Unlinked property';
const accessRejected = (error: unknown) => error instanceof ApiError && [401, 403, 404].includes(error.status);
function subscribeWide(callback: () => void) {
  const media = window.matchMedia('(min-width: 1200px)');
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}
const wideSnapshot = () => window.matchMedia('(min-width: 1200px)').matches;

/** Fence a dialog's mutation and completion to the account that opened it. */
function useOwnersMutation<TVars = void, TRes = unknown>(fn: (vars: TVars) => Promise<TRes>, options: Parameters<typeof useApiMutation<TVars, TRes>>[1]) {
  const [context] = useState(captureAccountContext);
  return useApiMutation(async (vars: TVars) => {
    assertAccountContext(context);
    const result = await fn(vars);
    assertAccountContext(context);
    return result;
  }, options);
}

function OwnersInner() {
  const sp = useSearchParams();
  const initialTab = sp.get('tab');
  const [tab, setTab] = useRouteState<Tab>('owners.tab', initialTab === 'leases' || initialTab === 'overview' ? initialTab : 'owners');
  const [leaseId, setLeaseId] = useRouteState<string | null>('owners.lease', sp.get('leaseId') || sp.get('focus'));
  const [filter, setFilter] = useRouteState<LeaseFilter>('owners.leaseFilter', 'ALL');
  return (
    <>
      <PageHeader title="Owners & leases" subtitle="Contacts, properties and lease terms in one place. Existing history stays with each record." />
      <Segmented
        size="sm"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: 'overview',
            label: (
              <>
                <LayoutDashboard className="size-4" /> Overview
              </>
            ),
          },
          {
            value: 'owners',
            label: (
              <>
                <UsersRound className="size-4" /> Owners
              </>
            ),
          },
          {
            value: 'leases',
            label: (
              <>
                <KeyRound className="size-4" /> Leases
              </>
            ),
          },
        ]}
      />
      <div className="mt-4 min-w-0">
        {tab === 'overview' ? (
          <Overview
            onOwners={() => setTab('owners')}
            onLeases={(value) => {
              setFilter(value);
              setTab('leases');
            }}
          />
        ) : tab === 'owners' ? (
          <Owners
            onLease={(id) => {
              setLeaseId(id);
              setTab('leases');
            }}
          />
        ) : (
          <Leases selectedId={leaseId} onSelect={setLeaseId} filter={filter} setFilter={setFilter} />
        )}
      </div>
    </>
  );
}

function Overview({ onOwners, onLeases }: { onOwners: () => void; onLeases: (filter: LeaseFilter) => void }) {
  const scope = captureAccountContext().scope;
  const q = useQuery({ queryKey: ['owners-overview', scope], queryFn: () => api<OverviewData>('/broker/owners/overview'), refetchInterval: 15000 });
  const metrics = accessRejected(q.error) ? undefined : q.data;
  const cards = metrics
    ? [
        { label: 'Owners', value: String(metrics.owners), icon: UsersRound, action: onOwners },
        { label: 'Active leases', value: String(metrics.activeLeases), icon: KeyRound, action: () => onLeases('ACTIVE') },
        { label: 'Ending in 30 days', value: String(metrics.endingWithin30Days), icon: CalendarClock, action: () => onLeases('ENDING') },
        { label: 'Monthly rent', value: formatINR(metrics.monthlyRent), icon: IndianRupee, action: () => onLeases('ACTIVE') },
      ]
    : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Your authorized owner and lease records.</p>
        <Button size="sm" variant="ghost" loading={q.isFetching} onClick={() => void q.refetch()}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </div>
      {q.isError && <ApiErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isLoading ? (
        <LoadingArtwork className="h-40" />
      ) : (
        metrics && (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {cards.map(({ label, value, icon: Icon, action }) => (
                <button
                  key={label}
                  onClick={action}
                  className="card min-w-0 p-3 text-start transition hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:p-4"
                >
                  <span className="mb-2 inline-flex rounded-xl bg-brand-100 p-2 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                    <Icon className="size-4" />
                  </span>
                  <span className="block break-words text-xl font-semibold tabular-nums">{value}</span>
                  <span className="mt-1 block text-xs text-muted">{label}</span>
                </button>
              ))}
            </div>
            <section className="card p-4">
              <h2 className="font-semibold">Keep the next step clear</h2>
              <p className="mt-1 text-sm text-muted">
                Review upcoming lease terms, open the linked property, or continue with rent and checklists where enabled.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={onOwners}>
                  <UsersRound className="size-4" /> Owners
                </Button>
                <Button size="sm" onClick={() => onLeases('ENDING')}>
                  <CalendarClock className="size-4" /> Upcoming terms
                </Button>
              </div>
              <p className="mt-3 text-xs text-muted">Monthly rent is the agreed rent on active leases. It does not mean payment has been received.</p>
            </section>
          </>
        )
      )}
    </div>
  );
}

function Owners({ onLease }: { onLease: (id: string) => void }) {
  const { user } = useAuth();
  const sp = useSearchParams();
  const scope = captureAccountContext().scope;
  const [q, setQ] = useRouteState('owners.q', '');
  const [open, setOpen] = useRouteState<string | null>('owners.selected', sp.get('ownerId'));
  const [add, setAdd] = useState(false);
  const wide = useSyncExternalStore(subscribeWide, wideSnapshot, () => false);
  const list = useQuery({
    queryKey: ['owners', scope, q],
    queryFn: () => api<Owner[]>(`/broker/owners${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    refetchInterval: 15000,
  });
  const ownerRows = accessRejected(list.error) ? [] : list.data;
  return (
    <>
      <div className="mb-3 flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input icon={<Search className="size-4" />} placeholder="Search name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button access={hasDelegatedAccess(user, 'owners', 'create')} className="shrink-0" onClick={() => setAdd(true)}>
          <Plus className="size-4" />
          <span className="hidden sm:inline">Add owner</span>
          <span className="sr-only sm:hidden">Add owner</span>
        </Button>
      </div>
      {list.isError && (
        <div className="mb-3">
          <ApiErrorState error={list.error} onRetry={() => void list.refetch()} />
        </div>
      )}
      {list.isLoading ? (
        <LoadingArtwork className="h-48" />
      ) : (
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
          <section className="min-w-0 self-start overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold">Owner directory</h2>
              <span className="text-xs text-muted">{ownerRows?.length ?? 0} shown</span>
            </div>
            {!ownerRows?.length ? (
              !list.isError && (
                <Empty
                  className="p-5"
                  icon={<UserRound className="size-6" />}
                  title={q ? 'No matching owners' : 'No owners yet'}
                  text={q ? 'Try a different name or mobile number.' : 'Owner contacts from your listings appear here. You can also add a contact.'}
                />
              )
            ) : (
              <div className="divide-y divide-line">
                {ownerRows.map((owner) => {
                  const expiry = owner.tenancies[0]?.endDate;
                  const left = expiry ? daysLeft(expiry) : null;
                  return (
                    <button
                      key={owner.id}
                      onClick={() => setOpen(owner.id)}
                      aria-pressed={open === owner.id}
                      className={cn(
                        'flex w-full min-w-0 items-start gap-3 p-4 text-start transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500',
                        open === owner.id && 'bg-brand-50 dark:bg-brand-500/10',
                      )}
                    >
                      <span
                        className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-100 font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-300"
                        aria-hidden
                      >
                        {owner.name.trim().charAt(0).toLocaleUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-semibold" data-no-i18n>
                          {owner.name}
                        </span>
                        <span className="mt-0.5 block break-all text-sm text-muted" data-no-i18n>
                          {owner.phone}
                        </span>
                        <span className="mt-2 flex flex-wrap gap-1.5">
                          <Badge>
                            {owner._count?.listings ?? 0} {(owner._count?.listings ?? 0) === 1 ? 'listing' : 'listings'}
                          </Badge>
                          {!!owner._count.inventoryItems && (
                            <Badge>
                              {owner._count.inventoryItems} {owner._count.inventoryItems === 1 ? 'property' : 'properties'}
                            </Badge>
                          )}
                          {left !== null && <Badge tone={left <= 30 ? 'warning' : 'success'}>{left < 0 ? 'Term ended' : `${left} days left`}</Badge>}
                        </span>
                      </span>
                      <ArrowRight className="mt-1 size-4 shrink-0 text-muted rtl:rotate-180" />
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          {wide &&
            (open ? (
              <OwnerDetails key={open} id={open} onClose={() => setOpen(null)} inline onLease={onLease} />
            ) : (
              <section className="card flex min-h-64 items-center justify-center p-6">
                <Empty
                  icon={<UserRound className="size-7" />}
                  title="Select an owner"
                  text="Contact details, linked properties and lease history appear here."
                />
              </section>
            ))}
        </div>
      )}
      {!wide && open && <OwnerDetails key={open} id={open} onClose={() => setOpen(null)} onLease={onLease} />}
      {add && <OwnerForm onClose={() => setAdd(false)} />}
    </>
  );
}

function OwnerDetails({ id, onClose, inline = false, onLease }: { id: string; onClose: () => void; inline?: boolean; onLease: (id: string) => void }) {
  const { user } = useAuth();
  const scope = captureAccountContext().scope;
  const [editing, setEditing] = useState(false);
  const [addingLease, setAddingLease] = useState(false);
  const canEdit = hasDelegatedAccess(user, 'owners', 'view', 'edit');
  const canDelete = ['BROKER_ADMIN', 'SUB_BROKER_ADMIN'].includes(user?.role ?? '') && hasDelegatedAccess(user, 'owners', 'view', 'delete');
  const q = useQuery({ queryKey: ['owner', id, scope], queryFn: () => api<Owner>(`/broker/owners/${encodeURIComponent(id)}`), refetchInterval: 15000 });
  const owner = accessRejected(q.error) ? undefined : q.data;
  const remove = useOwnersMutation(() => del('/broker/owners/' + encodeURIComponent(id)), {
    success: 'Owner deleted',
    invalidate: [['owners'], ['owner', id], ['owners-overview']],
    onSuccess: onClose,
  });
  const body = (
    <div className="min-w-0 space-y-4">
      {q.isError && <ApiErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isLoading ? (
        <LoadingArtwork className="h-40" />
      ) : (
        owner && (
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {owner.phone && (
                <>
                  <Button size="sm" variant="secondary" href={`tel:${owner.phone}`}>
                    <Phone className="size-4" /> Call
                  </Button>
                  <Button size="sm" variant="secondary" href={whatsappLink(owner.phone, `नमस्ते ${owner.name} जी,`)} external>
                    <MessageCircle className="size-4 text-emerald-600" /> WhatsApp
                  </Button>
                </>
              )}
              {canEdit && (
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                  <Edit3 className="size-4" /> Edit
                </Button>
              )}
              {hasDelegatedAccess(user, 'owners', 'view', 'create') && (
                <Button size="sm" variant="secondary" onClick={() => setAddingLease(true)}>
                  <Plus className="size-4" /> Lease
                </Button>
              )}
            </div>
            {owner.email && (
              <p className="flex min-w-0 items-start gap-2 text-sm text-muted">
                <Mail className="mt-0.5 size-4 shrink-0" />
                <span className="break-all" data-no-i18n>
                  {owner.email}
                </span>
              </p>
            )}
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Building2 className="size-4 text-brand-600" /> Properties
                <Badge>
                  {(owner.inventoryItems?.length ?? 0) +
                    (owner.listings?.filter((listing) => !owner.inventoryItems?.some((item) => item.publishedListingId === listing.id)).length ?? 0)}
                </Badge>
              </h3>
              {!!owner.inventoryItems?.length && (
                <div className="mb-2 divide-y divide-line rounded-xl border border-line">
                  {owner.inventoryItems.map((item) => (
                    <Link
                      key={item.id}
                      href={`/broker/inventory/${item.id}`}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1 break-words font-medium" data-no-i18n>
                        {[item.propertyCode, item.sector, item.houseNo, item.unitLabel].filter(Boolean).join(' · ')}
                      </span>
                      <Badge>Inventory</Badge>
                    </Link>
                  ))}
                </div>
              )}
              {owner.listings?.length ? (
                <div className="divide-y divide-line rounded-xl border border-line">
                  {owner.listings.map((listing) => (
                    <Link
                      key={listing.id}
                      href={`/property/${listing.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1 break-words font-medium" data-no-i18n>
                        {listing.title}
                      </span>
                      <span className="text-xs text-muted">
                        {listing.price != null && formatINR(listing.price)}
                        {listing.status && ` · ${listing.status}`}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted">No linked published listings.</p>
              )}
            </section>
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <KeyRound className="size-4 text-brand-600" /> Lease history <Badge>{owner.tenancies.length}</Badge>
              </h3>
              {owner.tenancies.length ? (
                <div className="divide-y divide-line rounded-xl border border-line">
                  {owner.tenancies.map((lease) => (
                    <button
                      key={lease.id}
                      className="flex w-full min-w-0 items-start justify-between gap-3 px-3 py-2.5 text-start text-sm hover:bg-surface-2"
                      onClick={() => onLease(lease.id)}
                    >
                      <span className="min-w-0">
                        <span className="block break-words font-medium" data-no-i18n>
                          {lease.tenantName || 'Lease'}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {lease.startDate && `${formatDate(lease.startDate)} → `}
                          {formatDate(lease.endDate)}
                          {lease.status && ` · ${lease.status}`}
                        </span>
                      </span>
                      <ArrowRight className="mt-1 size-4 shrink-0 text-muted rtl:rotate-180" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted">No leases yet.</p>
              )}
            </section>
            {owner.notes && (
              <section className="rounded-xl bg-surface-2 p-3">
                <h3 className="mb-1 text-xs font-semibold text-muted">Notes</h3>
                <p className="whitespace-pre-wrap break-words text-sm" data-no-i18n>
                  {owner.notes}
                </p>
              </section>
            )}
            {owner.canManagePaymentDetails !== false && <OwnerPaymentCard key={`pay-${owner.id}`} owner={owner} />}
            {owner.canManageReportLink !== false && <OwnerReportCard key={owner.id} owner={owner} />}
            {canDelete && !owner.listings?.length && !owner.inventoryItems?.length && !owner.tenancies.length && (
              <div className="border-t border-line pt-3">
                <Button
                  size="sm"
                  variant="dangerOutline"
                  loading={remove.isPending}
                  onClick={() => window.confirm('Delete this owner contact?') && remove.mutate(undefined)}
                >
                  Delete owner
                </Button>
              </div>
            )}
          </>
        )
      )}
      {editing && owner && (
        <OwnerForm
          owner={owner}
          onClose={() => {
            setEditing(false);
            void q.refetch();
          }}
        />
      )}
      {addingLease && owner && <LeaseForm ownerId={owner.id} onClose={() => setAddingLease(false)} />}
    </div>
  );
  return inline ? (
    <section className="min-w-0 self-start rounded-2xl border border-line bg-surface p-4">
      <div className="mb-4 flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words font-semibold" data-no-i18n>
            {owner?.name || 'Owner details'}
          </h2>
          {owner?.phone && (
            <p className="mt-1 break-all text-sm text-muted" data-no-i18n>
              {owner.phone}
            </p>
          )}
        </div>
        <Button size="icon" variant="ghost" aria-label="Close owner details" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      {body}
    </section>
  ) : (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={owner?.name || 'Owner details'} description={owner?.phone} size="lg">
      {body}
    </Dialog>
  );
}

function OwnerForm({ onClose, owner }: { onClose: () => void; owner?: Owner }) {
  const { t } = useI18n();
  const [initial] = useState(owner);
  const [form, setForm] = useState({ name: owner?.name ?? '', phone: owner?.phone ?? '', email: owner?.email ?? '', notes: owner?.notes ?? '' });
  const [saved, setSaved] = useState(false);
  const dirty = Object.entries(form).some(([key, value]) => value !== (initial?.[key as 'name' | 'phone' | 'email' | 'notes'] ?? ''));
  const draft = useFormDraft(`owner:${initial?.id || 'new'}`, form, dirty, initial?.updatedAt ?? null, setForm);
  const validation = ownerInputSchema.safeParse(form);
  const errorFor = (name: keyof typeof form) => (validation.success ? '' : validation.error.issues.find((issue) => issue.path[0] === name)?.message || '');
  const errors = { name: errorFor('name'), phone: errorFor('phone'), email: errorFor('email'), notes: errorFor('notes') };
  const save = useOwnersMutation(
    () => {
      const parsed = ownerInputSchema.parse(form);
      const value = { ...parsed, email: parsed.email || null, notes: parsed.notes || null };
      return initial
        ? patch('/broker/owners/' + encodeURIComponent(initial.id), { ...value, ...(initial.updatedAt ? { expectedUpdatedAt: initial.updatedAt } : {}) })
        : post('/broker/owners', value);
    },
    {
      success: initial ? 'Owner updated' : 'Owner added',
      invalidate: [['owners'], ['owner'], ['owners-overview']],
      onSuccess: () => {
        setSaved(true);
        void draft
          .clear()
          .finally(onClose)
          .catch(() => undefined);
      },
    },
  );
  const close = () => {
    if (!save.isPending && !saved && (!dirty || window.confirm(t('Keep this local draft and close?')))) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title={initial ? 'Edit owner' : 'Add owner'}
      footer={
        <>
          <Button variant="secondary" disabled={save.isPending} onClick={close}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={saved || !draft.ready || !!draft.savedDraft || !!draft.error || Object.values(errors).some(Boolean)}
            onClick={() => save.mutate(undefined)}
          >
            <Check className="size-4" /> Save owner
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormDraftNotice
          draft={draft}
          details={
            <p className="whitespace-pre-wrap break-words" data-no-i18n>
              {draft.savedDraft?.value.name}
              <br />
              {draft.savedDraft?.value.phone}
              <br />
              {draft.savedDraft?.value.notes}
            </p>
          }
        />
        {save.isError && <ApiErrorState compact error={save.error} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner name" required error={form.name ? errors.name : undefined}>
            <Input maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Mobile" required error={form.phone ? errors.phone : undefined}>
            <Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Email" className="sm:col-span-2" error={errors.email}>
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          {!initial?.privacyRestricted && (
            <Field label="Notes" className="sm:col-span-2" error={errors.notes}>
              <Textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Leases({
  selectedId,
  onSelect,
  filter,
  setFilter,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  filter: LeaseFilter;
  setFilter: (value: LeaseFilter) => void;
}) {
  const { user } = useAuth();
  const scope = captureAccountContext().scope;
  const [q, setQ] = useRouteState('owners.leaseSearch', '');
  const [add, setAdd] = useState(false);
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (filter === 'ENDING') {
    params.set('status', 'ACTIVE');
    params.set('endingWithinDays', '30');
  } else if (filter !== 'ALL') params.set('status', filter);
  const list = useQuery({
    queryKey: ['tenancies', scope, q, filter],
    queryFn: () => api<Lease[]>('/broker/tenancies' + (params.size ? '?' + params.toString() : '')),
    refetchInterval: 15000,
  });
  const rows = (accessRejected(list.error) ? [] : list.data || []).filter(
    (lease) =>
      (filter === 'ALL' ||
        (filter === 'ENDING' ? lease.status === 'ACTIVE' && daysLeft(lease.endDate) >= 0 && daysLeft(lease.endDate) <= 30 : lease.status === filter)) &&
      (!q.trim() ||
        [lease.tenantName, lease.tenantPhone, lease.owner?.name, leaseLabel(lease)]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase()
          .includes(q.trim().toLocaleLowerCase())),
  );
  return (
    <>
      <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <Input icon={<Search className="size-4" />} placeholder="Search tenant, owner or property" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-w-full shrink-0">
          <Select aria-label="Lease status" value={filter} onChange={(e) => setFilter(e.target.value as LeaseFilter)}>
            {[
              ['ALL', 'All terms'],
              ['ACTIVE', 'Active'],
              ['ENDING', 'Ending in 30 days'],
              ['RENEWED', 'Renewed'],
              ['ENDED', 'Ended'],
            ].map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <Button access={hasDelegatedAccess(user, 'owners', 'view', 'create')} onClick={() => setAdd(true)}>
          <Plus className="size-4" />
          <span className="hidden sm:inline">Add lease</span>
          <span className="sr-only sm:hidden">Add lease</span>
        </Button>
      </div>
      {list.isError && (
        <div className="mb-3">
          <ApiErrorState error={list.error} onRetry={() => void list.refetch()} />
        </div>
      )}
      {list.isLoading ? (
        <LoadingArtwork className="h-48" />
      ) : !rows.length ? (
        !list.isError && (
          <Empty
            icon={<KeyRound className="size-6" />}
            title={q || filter !== 'ALL' ? 'No matching leases' : 'No leases yet'}
            text={q || filter !== 'ALL' ? 'Try another search or status.' : 'Closing a rent deal creates its lease. You can also add an existing lease.'}
          />
        )
      ) : (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="border-b border-line px-4 py-3 text-xs text-muted">
            {rows.length} shown{list.data?.length === 300 ? ' · Refine your search if a record is not shown.' : ''}
          </div>
          <div className="divide-y divide-line">
            {rows.map((lease) => (
              <button
                key={lease.id}
                onClick={() => onSelect(lease.id)}
                className="flex w-full min-w-0 items-start gap-3 p-4 text-start transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                  <KeyRound className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="break-words font-semibold" data-no-i18n>
                      {lease.tenantName}
                    </span>
                    <LeaseStatus lease={lease} />
                  </span>
                  <span className="mt-1 block break-words text-sm text-muted" data-no-i18n>
                    {leaseLabel(lease)}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{formatINR(lease.rent)}/month</span>
                    <span>
                      {formatDate(lease.startDate)} → {formatDate(lease.endDate)}
                    </span>
                  </span>
                  {lease.owner && (
                    <span className="mt-1 block break-words text-xs text-muted">
                      Owner: <span data-no-i18n>{lease.owner.name}</span>
                      {lease.owner.phone && ` · ${lease.owner.phone}`}
                    </span>
                  )}
                </span>
                <ArrowRight className="mt-1 size-4 shrink-0 text-muted rtl:rotate-180" />
              </button>
            ))}
          </div>
        </section>
      )}
      {add && <LeaseForm onClose={() => setAdd(false)} />}
      {selectedId && <LeaseDetails key={selectedId} id={selectedId} onClose={() => onSelect(null)} />}
    </>
  );
}

function LeaseStatus({ lease }: { lease: Lease }) {
  const left = daysLeft(lease.endDate);
  return (
    <Badge tone={lease.status !== 'ACTIVE' ? 'neutral' : left <= 30 ? 'warning' : 'success'}>
      {lease.status !== 'ACTIVE' ? lease.status : left < 0 ? 'Term ended' : `${left} days left`}
    </Badge>
  );
}

function LeaseDetails({ id, onClose }: { id: string; onClose: () => void }) {
  const { user } = useAuth();
  const scope = captureAccountContext().scope;
  const [editing, setEditing] = useState(false);
  const [rentOpen, setRentOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const rentOn = useFlag('rent_tracker');
  const inspectOn = useFlag('inspections');
  const agreementOn = useFlag('rent_agreement');
  const q = useQuery({ queryKey: ['tenancy', id, scope], queryFn: () => api<Lease>(`/broker/tenancies/${encodeURIComponent(id)}`), refetchInterval: 15000 });
  const lease = accessRejected(q.error) ? undefined : q.data;
  const renew = useOwnersMutation(
    () => patch(`/broker/tenancies/${encodeURIComponent(id)}`, { renewMonths: 11, ...(lease?.updatedAt ? { expectedUpdatedAt: lease.updatedAt } : {}) }),
    { success: 'Lease renewed for 11 months', invalidate: [['tenancies'], ['tenancy', id], ['owners'], ['owner'], ['owners-overview']], onSuccess: onClose },
  );
  const end = useOwnersMutation(
    () => patch(`/broker/tenancies/${encodeURIComponent(id)}`, { status: 'ENDED', ...(lease?.updatedAt ? { expectedUpdatedAt: lease.updatedAt } : {}) }),
    { success: 'Lease ended; history retained', invalidate: [['tenancies'], ['tenancy', id], ['owners'], ['owner'], ['owners-overview']] },
  );
  const active = lease?.status === 'ACTIVE';
  const busy = renew.isPending || end.isPending;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()} title="Lease details" description={lease?.tenantName} size="lg">
      <div className="space-y-4">
        {q.isError && <ApiErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {q.isLoading ? (
          <LoadingArtwork className="h-40" />
        ) : (
          lease && (
            <>
              <div className="rounded-xl border border-line bg-surface-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 break-words font-semibold" data-no-i18n>
                    {leaseLabel(lease)}
                  </p>
                  <LeaseStatus lease={lease} />
                </div>
                <p className="mt-2 text-2xl font-semibold leading-normal">
                  {formatINR(lease.rent)}
                  <span className="ms-1 text-sm font-normal text-muted">/month</span>
                </p>
                <p className="mt-1 text-sm text-muted">
                  {formatDate(lease.startDate)} → {formatDate(lease.endDate)}
                </p>
                {lease.inventory && (
                  <Link
                    href={`/broker/inventory/${lease.inventory.id}`}
                    className="mt-2 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand-700"
                  >
                    Open property <ArrowRight className="size-4 rtl:rotate-180" />
                  </Link>
                )}
                {lease.listing && (
                  <Link
                    href={`/property/${lease.listing.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand-700"
                  >
                    Open listing <ArrowRight className="size-4 rtl:rotate-180" />
                  </Link>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="rounded-xl border border-line p-3">
                  <h3 className="text-xs font-semibold text-muted">Tenant</h3>
                  <p className="mt-1 break-words font-semibold" data-no-i18n>
                    {lease.tenantName}
                  </p>
                  {lease.tenantPhone && (
                    <a className="mt-1 inline-flex min-h-9 max-w-full items-center gap-2 break-all text-sm text-brand-700" href={`tel:${lease.tenantPhone}`}>
                      <Phone className="size-4 shrink-0" />
                      {lease.tenantPhone}
                    </a>
                  )}
                  {lease.tenantEmail && (
                    <p className="mt-1 break-all text-sm text-muted" data-no-i18n>
                      {lease.tenantEmail}
                    </p>
                  )}
                </section>
                <section className="rounded-xl border border-line p-3">
                  <h3 className="text-xs font-semibold text-muted">Owner</h3>
                  <p className="mt-1 break-words font-semibold" data-no-i18n>
                    {lease.owner?.name || 'No owner linked'}
                  </p>
                  {lease.owner?.phone && (
                    <a className="mt-1 inline-flex min-h-9 max-w-full items-center gap-2 break-all text-sm text-brand-700" href={`tel:${lease.owner.phone}`}>
                      <Phone className="size-4 shrink-0" />
                      {lease.owner.phone}
                    </a>
                  )}
                </section>
              </div>
              {active && (
                <div className="flex flex-wrap gap-2">
                  {agreementOn && !lease.privacyRestricted && (
                    <Button size="sm" variant="secondary" href={'/broker/agreements/new?lease=' + encodeURIComponent(lease.id)}>
                      Create rent agreement
                    </Button>
                  )}
                  {rentOn && (
                    <Button size="sm" variant="secondary" onClick={() => setRentOpen(true)}>
                      <IndianRupee className="size-4" /> Rent
                    </Button>
                  )}
                  {inspectOn && (
                    <Button size="sm" variant="secondary" onClick={() => setCheckOpen(true)}>
                      <ClipboardCheck className="size-4" /> Checklist
                    </Button>
                  )}
                  {hasDelegatedAccess(user, 'owners', 'view', 'edit') && (
                    <>
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(true)}>
                        <Edit3 className="size-4" /> Edit lease
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={renew.isPending}
                        disabled={busy}
                        onClick={() => window.confirm('Renew this lease for 11 months and keep the previous term in history?') && renew.mutate(undefined)}
                      >
                        <RefreshCw className="size-4" /> Renew
                      </Button>
                    </>
                  )}
                  {hasDelegatedAccess(user, 'owners', 'view', 'delete') && (
                    <Button
                      size="sm"
                      variant="dangerOutline"
                      loading={end.isPending}
                      disabled={busy}
                      onClick={() => window.confirm('End this lease and keep its history?') && end.mutate(undefined)}
                    >
                      End lease
                    </Button>
                  )}
                </div>
              )}
              {lease.terms && Object.values(lease.terms).some((value) => value !== null && value !== undefined && value !== '') && (
                <section className="rounded-xl border border-line p-3">
                  <h3 className="mb-3 text-sm font-semibold">Recorded terms</h3>
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    {lease.terms.deposit != null && (
                      <div>
                        <dt className="text-xs text-muted">Deposit</dt>
                        <dd className="mt-1 font-medium">{formatINR(lease.terms.deposit)}</dd>
                      </div>
                    )}
                    {lease.terms.noticeDays != null && (
                      <div>
                        <dt className="text-xs text-muted">Notice</dt>
                        <dd className="mt-1 font-medium">{lease.terms.noticeDays} days</dd>
                      </div>
                    )}
                    {lease.terms.lockInEndDate && (
                      <div>
                        <dt className="text-xs text-muted">Lock-in end</dt>
                        <dd className="mt-1 font-medium">{formatDate(lease.terms.lockInEndDate)}</dd>
                      </div>
                    )}
                    {(['paymentTerms', 'utilityTerms', 'maintenanceTerms'] as const).map(
                      (key) =>
                        lease.terms?.[key] && (
                          <div key={key} className="sm:col-span-2">
                            <dt className="text-xs text-muted">
                              {key === 'paymentTerms' ? 'Payment terms' : key === 'utilityTerms' ? 'Utilities terms' : 'Maintenance terms'}
                            </dt>
                            <dd className="mt-1 whitespace-pre-wrap break-words" data-no-i18n>
                              {lease.terms[key]}
                            </dd>
                          </div>
                        ),
                    )}
                  </dl>
                </section>
              )}
              {lease.notes && (
                <section className="rounded-xl bg-surface-2 p-3">
                  <h3 className="mb-1 text-xs font-semibold text-muted">Notes</h3>
                  <p className="whitespace-pre-wrap break-words text-sm" data-no-i18n>
                    {lease.notes}
                  </p>
                </section>
              )}
              {(renew.isError || end.isError) && <ApiErrorState compact error={renew.error || end.error} />}
              {editing && (
                <LeaseForm
                  lease={lease}
                  onClose={() => {
                    setEditing(false);
                    void q.refetch();
                  }}
                />
              )}
              <LeaseOperationsPanel lease={lease} />
              <RentDialog tenancyId={rentOpen ? id : null} onClose={() => setRentOpen(false)} />
              <InspectionDialog tenancy={checkOpen ? lease : null} onClose={() => setCheckOpen(false)} />
            </>
          )
        )}
      </div>
    </Dialog>
  );
}

function LeaseForm({ onClose, lease, ownerId }: { onClose: () => void; lease?: Lease; ownerId?: string }) {
  const { t } = useI18n();
  const scope = captureAccountContext().scope;
  const [initial] = useState(lease);
  const initialForm = {
    tenantName: initial?.tenantName ?? '',
    tenantPhone: initial?.tenantPhone ?? '',
    tenantEmail: initial?.tenantEmail ?? '',
    rentDueDay: initial?.rentDueDay != null ? String(initial.rentDueDay) : '',
    rent: initial ? String(initial.rent) : '',
    startDate: initial?.startDate.slice(0, 10) ?? '',
    endDate: initial?.endDate.slice(0, 10) ?? '',
    notes: initial?.notes ?? '',
    ownerId: initial?.ownerId ?? ownerId ?? '',
    listingId: initial?.listingId ?? '',
    inventoryId: initial?.inventoryId ?? '',
    deposit: initial?.terms?.deposit != null ? String(initial.terms.deposit) : '',
    noticeDays: initial?.terms?.noticeDays != null ? String(initial.terms.noticeDays) : '',
    lockInEndDate: initial?.terms?.lockInEndDate?.slice(0, 10) ?? '',
    paymentTerms: initial?.terms?.paymentTerms ?? '',
    utilityTerms: initial?.terms?.utilityTerms ?? '',
    maintenanceTerms: initial?.terms?.maintenanceTerms ?? '',
  };
  const [form, setForm] = useState(initialForm);
  const [saved, setSaved] = useState(false);
  const dirty = Object.keys(form).some((key) => form[key as keyof typeof form] !== initialForm[key as keyof typeof form]);
  const draft = useFormDraft(`lease:${initial?.id || `new:${ownerId || 'unlinked'}`}`, form, dirty, initial?.updatedAt ?? null, setForm);
  const [ownerSearch, setOwnerSearch] = useState('');
  const [propertySearch, setPropertySearch] = useState('');
  const owners = useQuery({
    queryKey: ['owners', scope, 'lease-picker', ownerSearch],
    queryFn: () => api<Owner[]>('/broker/owners' + (ownerSearch.trim() ? '?q=' + encodeURIComponent(ownerSearch.trim()) : '')),
  });
  const lookupParams = new URLSearchParams();
  if (form.ownerId) lookupParams.set('ownerId', form.ownerId);
  if (propertySearch.trim()) lookupParams.set('search', propertySearch.trim());
  const properties = useQuery({
    queryKey: ['owner-properties', scope, form.ownerId, propertySearch],
    queryFn: () =>
      api<{ inventory: OwnerInventorySummary[]; listings: OwnerListingSummary[] }>(
        '/broker/owners/properties' + (lookupParams.size ? '?' + lookupParams.toString() : ''),
      ),
  });
  const propertyData = accessRejected(properties.error) ? undefined : properties.data;
  const ownerOptions = accessRejected(owners.error) ? undefined : owners.data;
  const propertyKey = form.inventoryId ? 'inventory:' + form.inventoryId : form.listingId ? 'listing:' + form.listingId : '';
  const hasSelectedProperty = propertyKey.startsWith('inventory:')
    ? propertyData?.inventory.some((item) => item.id === form.inventoryId)
    : propertyData?.listings.some((item) => item.id === form.listingId);
  const validDates =
    !!form.startDate &&
    Number.isFinite(Date.parse(form.startDate)) &&
    (!form.endDate || (Number.isFinite(Date.parse(form.endDate)) && Date.parse(form.endDate) >= Date.parse(form.startDate)));
  const termsPresent =
    !!initial?.terms ||
    [form.deposit, form.noticeDays, form.lockInEndDate, form.paymentTerms, form.utilityTerms, form.maintenanceTerms].some((value) => value !== '');
  const body = {
    tenantName: form.tenantName,
    tenantPhone: form.tenantPhone || null,
    tenantEmail: form.tenantEmail || null,
    rent: form.rent === '' ? NaN : Number(form.rent),
    rentDueDay: form.rentDueDay ? Number(form.rentDueDay) : null,
    startDate: form.startDate,
    endDate: form.endDate || undefined,
    notes: form.notes || null,
    inventoryId: form.inventoryId || null,
    ownerId: form.ownerId || null,
    listingId: form.listingId || null,
    ...(termsPresent
      ? {
          terms: {
            deposit: form.deposit === '' ? null : Number(form.deposit),
            noticeDays: form.noticeDays === '' ? null : Number(form.noticeDays),
            lockInEndDate: form.lockInEndDate ? `${form.lockInEndDate}T00:00:00.000Z` : null,
            paymentTerms: form.paymentTerms || null,
            utilityTerms: form.utilityTerms || null,
            maintenanceTerms: form.maintenanceTerms || null,
          },
        }
      : {}),
  };
  const validation = leaseInputSchema.safeParse(body);
  const invalid = !validDates || !validation.success;
  const fieldError = (name: string) => (validation.success ? undefined : validation.error.issues.find((issue) => issue.path.join('.') === name)?.message);
  const save = useOwnersMutation(
    () => {
      const value = { ...leaseInputSchema.parse(body), ...(initial?.updatedAt ? { expectedUpdatedAt: initial.updatedAt } : {}) };
      return initial ? patch('/broker/tenancies/' + encodeURIComponent(initial.id), value) : post('/broker/tenancies', value);
    },
    {
      success: initial ? 'Lease updated' : 'Lease added',
      invalidate: [['tenancies'], ['tenancy'], ['owner'], ['owners'], ['owners-overview']],
      onSuccess: () => {
        setSaved(true);
        void draft
          .clear()
          .finally(onClose)
          .catch(() => undefined);
      },
    },
  );
  const close = () => {
    if (!save.isPending && !saved && (!dirty || window.confirm(t('Keep this local draft and close?')))) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title={initial ? 'Edit lease' : 'Add lease'}
      description={
        initial
          ? 'An empty end date keeps the current lease end. Existing history is retained.'
          : 'An empty end date uses the existing 11-month term. Renewal reminders: 60, 30 and 7 days before term end.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" disabled={save.isPending} onClick={close}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={saved || invalid || !draft.ready || !!draft.savedDraft || !!draft.error}
            onClick={() => save.mutate(undefined)}
          >
            <Check className="size-4" /> Save lease
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormDraftNotice
          draft={draft}
          details={
            <p className="whitespace-pre-wrap break-words" data-no-i18n>
              {draft.savedDraft?.value.tenantName}
              <br />
              {draft.savedDraft?.value.notes}
            </p>
          }
        />
        {save.isError && <ApiErrorState compact error={save.error} />}
        <section>
          <h3 className="mb-3 text-sm font-semibold">Tenant & rent</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tenant name" required>
              <Input maxLength={80} value={form.tenantName} onChange={(e) => setForm({ ...form, tenantName: e.target.value })} />
            </Field>
            <Field
              label="Tenant mobile"
              error={form.tenantPhone && !phoneSchema.safeParse(form.tenantPhone).success ? 'Enter a valid mobile number.' : undefined}
            >
              <Input inputMode="tel" value={form.tenantPhone} onChange={(e) => setForm({ ...form, tenantPhone: e.target.value })} />
            </Field>
            <Field label="Tenant email" error={form.tenantEmail ? fieldError('tenantEmail') : undefined}>
              <Input type="email" value={form.tenantEmail} onChange={(e) => setForm({ ...form, tenantEmail: e.target.value })} />
            </Field>
            <Field label="Rent due day" hint="Optional · monthly reminders">
              <Select value={form.rentDueDay} onChange={(e) => setForm({ ...form, rentDueDay: e.target.value })}>
                <option value="">Reminders off</option>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Monthly rent (₹)" required>
              <Input inputMode="decimal" type="number" min="0" step="0.01" value={form.rent} onChange={(e) => setForm({ ...form, rent: e.target.value })} />
            </Field>
          </div>
        </section>
        <section>
          <h3 className="mb-3 text-sm font-semibold">Lease term</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Start date" required>
              <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </Field>
            <Field
              label="End date"
              hint={initial ? 'Keeps current end date when empty' : 'Optional · 11 months when empty'}
              error={form.endDate && !validDates ? 'End date must follow the start date.' : undefined}
            >
              <Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </Field>
          </div>
        </section>
        <section>
          <h3 className="mb-3 text-sm font-semibold">Owner & property</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Input icon={<Search className="size-4" />} placeholder="Find owner" value={ownerSearch} onChange={(e) => setOwnerSearch(e.target.value)} />
              <Field label="Owner" hint="Optional">
                <Select value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value, inventoryId: '', listingId: '' })}>
                  <option value="">Use property's owner / unlinked</option>
                  {form.ownerId && !ownerOptions?.some((owner) => owner.id === form.ownerId) && (
                    <option value={form.ownerId}>{initial?.owner?.id === form.ownerId ? initial.owner.name : 'Selected owner'}</option>
                  )}
                  {ownerOptions?.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="space-y-2">
              <Input
                icon={<Search className="size-4" />}
                placeholder="Find inventory or listing"
                value={propertySearch}
                onChange={(e) => setPropertySearch(e.target.value)}
              />
              <Field label="Property" hint="Optional · private inventory or existing listing">
                <Select
                  value={propertyKey}
                  onChange={(e) => {
                    const [kind, id] = e.target.value.split(':');
                    const inventory = propertyData?.inventory.find((item) => item.id === id);
                    setForm({
                      ...form,
                      inventoryId: kind === 'inventory' ? id : '',
                      listingId: kind === 'listing' ? id : inventory?.publishedListingId || '',
                      ownerId: form.ownerId || inventory?.ownerRecordId || '',
                    });
                  }}
                >
                  <option value="">No property linked</option>
                  {propertyKey && !hasSelectedProperty && (
                    <option value={propertyKey}>
                      {initial?.inventory
                        ? [initial.inventory.propertyCode, initial.inventory.sector].filter(Boolean).join(' · ')
                        : initial?.listing?.title || 'Saved property selection'}
                    </option>
                  )}
                  {!!propertyData?.inventory.length && (
                    <optgroup label="Inventory">
                      {propertyData.inventory.map((item) => (
                        <option key={item.id} value={'inventory:' + item.id}>
                          {[item.propertyCode, item.sector, item.houseNo, item.unitLabel].filter(Boolean).join(' · ')}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {!!propertyData?.listings.length && (
                    <optgroup label="Published listings">
                      {propertyData.listings.map((item) => (
                        <option key={item.id} value={'listing:' + item.id}>
                          {item.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
              </Field>
            </div>
          </div>
          {owners.isError && (
            <div className="mt-2">
              <ApiErrorState compact error={owners.error} onRetry={() => void owners.refetch()} />
            </div>
          )}
          {properties.isError && (
            <div className="mt-2">
              <ApiErrorState compact error={properties.error} onRetry={() => void properties.refetch()} />
            </div>
          )}
          {properties.isFetching && (
            <p role="status" className="mt-2 text-xs text-muted">
              Loading authorized properties…
            </p>
          )}
        </section>
        <details className="rounded-xl border border-line p-3" open={!!initial?.terms}>
          <summary className="cursor-pointer text-sm font-semibold">Recorded terms</summary>
          <p className="mt-1 mb-3 text-xs text-muted">Optional agreed terms only. These fields do not create a bill or confirm a payment.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Deposit (₹)" error={fieldError('terms.deposit')}>
              <Input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={form.deposit}
                onChange={(e) => setForm({ ...form, deposit: e.target.value })}
              />
            </Field>
            <Field label="Notice (days)" error={fieldError('terms.noticeDays')}>
              <Input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={form.noticeDays}
                onChange={(e) => setForm({ ...form, noticeDays: e.target.value })}
              />
            </Field>
            <Field label="Lock-in end date" error={fieldError('terms.lockInEndDate')}>
              <Input type="date" value={form.lockInEndDate} onChange={(e) => setForm({ ...form, lockInEndDate: e.target.value })} />
            </Field>
            <Field label="Payment terms" className="sm:col-span-2">
              <Textarea rows={2} maxLength={2000} value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} />
            </Field>
            <Field label="Utilities terms">
              <Textarea rows={2} maxLength={2000} value={form.utilityTerms} onChange={(e) => setForm({ ...form, utilityTerms: e.target.value })} />
            </Field>
            <Field label="Maintenance terms">
              <Textarea rows={2} maxLength={2000} value={form.maintenanceTerms} onChange={(e) => setForm({ ...form, maintenanceTerms: e.target.value })} />
            </Field>
          </div>
        </details>
        <Field label="Notes">
          <Textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

export default function OwnersPage() {
  return (
    <Suspense fallback={<LoadingArtwork className="h-48" />}>
      <OwnersInner />
    </Suspense>
  );
}
