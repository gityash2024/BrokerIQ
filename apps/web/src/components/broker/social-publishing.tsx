'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  Check,
  CheckCheck,
  CircleHelp,
  Clock3,
  ImagePlus,
  Layers3,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import { SOCIAL_NETWORK_LABELS, type SocialBrandView, type SocialPublicationView, type SocialPropertyView, type SocialNetwork } from '@brokeriq/shared';
import { useDebounced } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';

type Connection = {
  connected: boolean;
  canManage: boolean;
  clientConfigured: boolean;
  selectedOrganization: { id: string; name: string } | null;
  organizations: { id: string; name: string }[];
};
type Brands = { brands: SocialBrandView[]; canManage: boolean; configured: boolean };
const labels: Record<string, string> = {
  DRAFT: 'Draft',
  REVIEW: 'Needs approval',
  APPROVED: 'Approved',
  QUEUED: 'Scheduled',
  DISPATCHING: 'Sending',
  SCHEDULED: 'With provider',
  PUBLISHED: 'Published',
  UNCERTAIN: 'Check provider',
  PARTIAL: 'Partially published',
  FAILED: 'Needs attention',
  NEEDS_REVIEW: 'Review changes',
  CANCELLED: 'Cancelled',
  CANCEL_UNCERTAIN: 'Check cancellation',
  AWAITING_CONFIRMATION: 'Manual confirmation',
  PUBLISHING: 'Publishing',
};
const statusTone = (status: string) =>
  status === 'PUBLISHED'
    ? 'success'
    : ['FAILED', 'UNCERTAIN', 'CANCEL_UNCERTAIN'].includes(status)
      ? 'danger'
      : ['REVIEW', 'NEEDS_REVIEW', 'PARTIAL'].includes(status)
        ? 'warning'
        : 'neutral';
export function SocialPublishingPage() {
  const { user } = useAuth();
  return <Workspace key={JSON.stringify([user?.id, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function Workspace() {
  const owner = useRef(captureAccountContext()).current;
  const [tab, setTab] = useState('All posts'),
    [search, setSearch] = useState(''),
    [editor, setEditor] = useState<SocialPublicationView | null | undefined>(),
    [preview, setPreview] = useState<SocialPublicationView | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    [grantBrand, setGrantBrand] = useState<SocialBrandView | null>(null);
  const options = { ownerContext: owner };
  const connection = useQuery({
    queryKey: ['social-connection', owner.scope, owner.revision],
    queryFn: () => api<Connection>('/broker/social/connection', options),
  });
  const brands = useQuery({ queryKey: ['social-brands', owner.scope, owner.revision], queryFn: () => api<Brands>('/broker/social/brands', options) });
  const posts = useQuery({
    queryKey: ['social-posts', owner.scope, owner.revision],
    queryFn: () => api<SocialPublicationView[]>('/broker/social/posts', options),
  });
  const reload = async () => {
    assertAccountContext(owner);
    await Promise.all([connection.refetch(), brands.refetch(), posts.refetch()]);
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      assertAccountContext(owner);
      await reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const action = (p: SocialPublicationView, a: string) =>
    run(async () => {
      if (
        a === 'queue' &&
        !window.confirm(
          `Publish this reviewed post to ${p.networks.map((n) => SOCIAL_NETWORK_LABELS[n]).join(', ')}${p.scheduledAt ? ' at the selected time' : ''}?`,
        )
      )
        return;
      await api(`/broker/social/posts/${p.id}/${a}`, { ...options, method: 'POST', body: { expectedRevision: p.revision } });
    });
  const rows = (posts.data ?? []).filter(
    (p) =>
      (tab !== 'Needs approval' || p.status === 'REVIEW') &&
      (tab !== 'Drafts' || p.status === 'DRAFT') &&
      [p.title, p.text, p.brand.name].some((v) => v.toLowerCase().includes(search.toLowerCase())),
  );
  const upcoming = (posts.data ?? [])
    .filter((p) => ['APPROVED', 'QUEUED', 'SCHEDULED'].includes(p.status) && p.scheduledAt)
    .sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!));
  const connected = connection.data?.connected && connection.data.selectedOrganization;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold tracking-widest text-brand-600 uppercase">Marketing workspace</p>
          <h1 className="text-3xl font-semibold tracking-tight">Social publishing</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">Turn your properties into posts. Review together, then share with confidence.</p>
        </div>
        <Button onClick={() => setEditor(null)} disabled={!brands.data?.brands.some((b) => b.enabled && b.networks.length)}>
          <Plus size={16} /> Create post
        </Button>
      </div>
      {error ? <ApiErrorState error={error} onRetry={() => setError(undefined)} /> : null}
      {posts.error || connection.error || brands.error ? (
        <ApiErrorState error={posts.error ?? connection.error ?? brands.error} onRetry={() => void reload()} />
      ) : null}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { label: 'Drafts', icon: Layers3, value: posts.data?.filter((p) => p.status === 'DRAFT').length },
          { label: 'Needs approval', icon: ShieldCheck, value: posts.data?.filter((p) => p.status === 'REVIEW').length },
          { label: 'Scheduled', icon: Clock3, value: posts.data?.filter((p) => ['QUEUED', 'SCHEDULED'].includes(p.status)).length },
          { label: 'Published', icon: CheckCheck, value: posts.data?.filter((p) => p.status === 'PUBLISHED').length },
        ].map((m) => (
          <div key={m.label} className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              {m.label}
              <m.icon size={16} className="text-brand-600" />
            </div>
            <p className="mt-3 text-3xl font-semibold tabular-nums">{m.value ?? '—'}</p>
          </div>
        ))}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_310px]">
        <main className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
            <div className="flex flex-wrap gap-1">
              {['All posts', 'Needs approval', 'Drafts', 'Calendar'].map((t) => (
                <Button size="sm" variant={tab === t ? 'primary' : 'ghost'} key={t} onClick={() => setTab(t)}>
                  {t === 'Calendar' && <CalendarDays size={14} />}
                  {t}
                </Button>
              ))}
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Refresh social posts" loading={busy} onClick={() => void reload()}>
              <RefreshCw size={16} />
            </Button>
          </div>
          <div className="p-4">
            <Input placeholder="Search posts or channels" icon={<Search size={16} />} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {posts.isLoading ? (
            <p className="p-6 text-sm text-muted">Loading your posts…</p>
          ) : tab === 'Calendar' ? (
            <div className="space-y-3 p-4">
              <h2 className="font-semibold">Publishing calendar</h2>
              <p className="text-xs text-muted">Scheduled times appear in your device timezone. Posts are checked again before dispatch.</p>
              {upcoming.length ? (
                upcoming.map((p) => (
                  <button key={p.id} onClick={() => setPreview(p)} className="flex w-full gap-4 rounded-xl border border-line p-4 text-left">
                    <CalendarDays className="shrink-0 text-brand-600" size={20} />
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{p.title}</p>
                      <p className="mt-1 text-sm text-muted">
                        {new Date(p.scheduledAt!).toLocaleString()} · {p.brand.name}
                      </p>
                      <Badge tone={statusTone(p.status)}>{labels[p.status]}</Badge>
                    </div>
                  </button>
                ))
              ) : (
                <Empty title="Your calendar is clear" text="Choose a date on an approved post to plan your next announcement." />
              )}
            </div>
          ) : rows.length ? (
            <div className="divide-y divide-line">
              {rows.map((p) => (
                <article className="p-4 sm:p-5" key={p.id}>
                  <div className="flex items-start gap-3">
                    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-50 text-brand-600">
                      {p.media[0]?.kind === 'PHOTO' ? (
                        <img src={p.media[0].url} alt="Property post" className="size-full object-cover" />
                      ) : (
                        <ImagePlus size={24} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button className="text-left font-semibold break-words" onClick={() => setPreview(p)}>
                          {p.title}
                        </button>
                        <Badge tone={statusTone(p.status)}>{labels[p.status] ?? p.status}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {p.brand.name} · Revision {p.revision}
                      </p>
                      <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">{p.text || 'Property media post'}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {p.networks.map((n) => (
                          <Badge key={n} tone="brand">
                            {SOCIAL_NETWORK_LABELS[n]}
                          </Badge>
                        ))}
                        {p.scheduledAt && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted">
                            <Clock3 size={13} />
                            {new Date(p.scheduledAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {p.lastError && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">{p.lastError}</p>}
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setPreview(p)}>
                      Preview
                    </Button>
                    {p.canEdit && (
                      <Button variant="secondary" size="sm" onClick={() => setEditor(p)}>
                        Edit draft
                      </Button>
                    )}
                    {p.status === 'DRAFT' && p.canEdit && (
                      <Button variant="secondary" size="sm" disabled={busy} onClick={() => void action(p, 'submit')}>
                        Request approval
                      </Button>
                    )}
                    {p.status === 'REVIEW' && p.canApprove && (
                      <Button size="sm" disabled={busy} onClick={() => setPreview(p)}>
                        <Check size={14} />
                        Review & approve
                      </Button>
                    )}
                    {p.status === 'APPROVED' && p.canPublish && (
                      <Button size="sm" disabled={busy} onClick={() => void action(p, 'queue')}>
                        <Send size={14} />
                        {p.scheduledAt ? 'Schedule post' : 'Publish approved post'}
                      </Button>
                    )}
                    {p.canPublish &&
                      ['SCHEDULED', 'UNCERTAIN', 'PUBLISHING', 'DISPATCHING', 'AWAITING_CONFIRMATION', 'PARTIAL', 'CANCEL_UNCERTAIN'].includes(p.status) && (
                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void action(p, 'refresh')}>
                          Check status
                        </Button>
                      )}
                    {!['PUBLISHED', 'CANCELLED', 'UNCERTAIN', 'DISPATCHING', 'CANCEL_UNCERTAIN'].includes(p.status) && (p.canEdit || p.canPublish) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm('Cancel this post? Provider delivery may already have started.')) void action(p, 'cancel');
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="px-5 py-12">
              <Empty
                icon={<Send size={28} />}
                title={search ? 'No matching posts' : 'Your next property deserves a great post'}
                text={search ? 'Try another title or channel.' : 'Connect a social channel, choose a public property and prepare your first draft.'}
              />
            </div>
          )}
        </main>
        <aside className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <Radio size={19} className="text-brand-600" />
              <h2 className="font-semibold">Your channels</h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              Connect with Buffer Free. Up to 3 channels and 10 queued posts per channel. Provider quotas apply.
            </p>
            <div className="mt-4 rounded-xl bg-surface-2 p-3">
              <Badge tone={connected ? 'success' : 'warning'}>{connected ? 'Account connected' : 'Setup required'}</Badge>
              <p className="mt-2 text-sm font-medium">{connection.data?.selectedOrganization?.name ?? 'Choose your firm’s account'}</p>
            </div>
            {connection.data?.canManage && (
              <div className="mt-4 space-y-3">
                <Button
                  className="w-full"
                  loading={busy}
                  variant="secondary"
                  onClick={() =>
                    void run(async () => {
                      const r = await api<{ authorizationUrl: string }>('/broker/social/connection/begin', { ...options, method: 'POST', body: {} });
                      assertAccountContext(owner);
                      window.location.assign(r.authorizationUrl);
                    })
                  }
                >
                  {connected ? 'Reconnect account' : 'Connect account'}
                </Button>
                {connection.data.organizations.length > 0 && (
                  <Field label="Buffer organization">
                    <Select
                      value={connection.data.selectedOrganization?.id ?? ''}
                      onChange={(e) =>
                        void run(() => api('/broker/social/connection/organization', { ...options, method: 'POST', body: { organizationId: e.target.value } }))
                      }
                    >
                      <option value="" disabled>
                        Select your firm’s organization
                      </option>
                      {connection.data.organizations.map((o) => (
                        <option value={o.id} key={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {connected && (
                  <Button
                    className="w-full"
                    variant="secondary"
                    loading={busy}
                    onClick={() => void run(() => api('/broker/social/brands/verify', { ...options, method: 'POST', body: { provider: 'buffer' } }))}
                  >
                    <RefreshCw size={14} />
                    Verify channels
                  </Button>
                )}
              </div>
            )}
            <div className="mt-4 space-y-3">
              {brands.data?.brands.map((b) => (
                <div key={b.id} className="rounded-xl border border-line p-3">
                  <p className="text-sm font-semibold break-words">{b.name}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Badge tone={b.enabled ? 'success' : 'neutral'}>{b.enabled ? 'Available' : 'Disabled'}</Badge>
                    {b.networks.map((n) => (
                      <Badge key={n}>{SOCIAL_NETWORK_LABELS[n]}</Badge>
                    ))}
                  </div>
                  {b.canManage && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="ghost" size="xs" onClick={() => setGrantBrand(b)}>
                        Team access
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            api(`/broker/social/brands/${b.id}`, { ...options, method: 'PUT', body: { expectedRevision: b.revision, enabled: !b.enabled } }),
                          )
                        }
                      >
                        {b.enabled ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {connected && connection.data?.canManage && (
              <Button
                className="mt-4"
                size="xs"
                variant="ghost"
                onClick={() => {
                  if (window.confirm('Disconnect this firm’s social account? Pending posts will require review.'))
                    void run(() => api('/broker/social/connection', { ...options, method: 'DELETE' }));
                }}
              >
                <Unplug size={13} />
                Disconnect
              </Button>
            )}
          </section>
          <section className="rounded-2xl border border-brand-100 bg-brand-50/50 p-5">
            <ShieldCheck size={23} className="text-brand-600" />
            <h2 className="mt-3 text-sm font-semibold">Your team. Your approval.</h2>
            <p className="mt-2 text-xs leading-5 text-muted">
              Agents prepare drafts. An Admin reviews the exact revision before publishing, unless brand authority has been explicitly delegated.
            </p>
            <div className="mt-3 flex items-start gap-2 text-xs leading-5 text-muted">
              <CircleHelp size={15} className="mt-0.5 shrink-0" />
              Changed property details or access permissions require a fresh review.
            </div>
          </section>
        </aside>
      </div>
      {editor !== undefined && (
        <Composer
          owner={owner}
          brands={brands.data?.brands ?? []}
          initial={editor}
          onClose={() => setEditor(undefined)}
          onSaved={async () => {
            setEditor(undefined);
            await reload();
          }}
        />
      )}
      {preview && (
        <Dialog title="Post preview" onClose={() => setPreview(null)}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={statusTone(preview.status)}>{labels[preview.status]}</Badge>
              {preview.networks.map((n) => (
                <Badge key={n}>{SOCIAL_NETWORK_LABELS[n]}</Badge>
              ))}
            </div>
            <h3 className="font-semibold">{preview.title}</h3>
            <p className="text-xs text-muted">
              {preview.brand.name} · Revision {preview.revision}
            </p>
            {preview.media.map((m) =>
              m.kind === 'PHOTO' ? (
                <img key={m.id} alt="Selected property" src={m.url} className="max-h-80 w-full rounded-xl object-contain" />
              ) : (
                <video key={m.id} src={m.url} controls className="max-h-80 w-full rounded-xl" />
              ),
            )}
            <p className="text-sm leading-7 whitespace-pre-wrap break-words">{preview.text}</p>
            <p className="text-xs text-muted">Preview only. Social networks may display media differently.</p>
            {preview.status === 'REVIEW' && preview.canApprove && (
              <Button
                disabled={busy}
                onClick={() => {
                  void action(preview, 'approve');
                  setPreview(null);
                }}
              >
                Approve revision
              </Button>
            )}
            {preview.providerStatuses.map((p) => (
              <p className="text-xs text-muted" key={p.network}>
                {p.network}: {p.status}
                {p.publicUrl && (
                  <>
                    {' '}
                    ·{' '}
                    <a href={p.publicUrl} target="_blank" rel="noopener noreferrer">
                      View published post
                    </a>
                  </>
                )}
              </p>
            ))}
            <div className="border-t border-line pt-3">
              <h4 className="text-sm font-semibold">Delivery history</h4>
              {preview.attempts.length ? (
                preview.attempts.map((a) => (
                  <p key={a.id} className="mt-2 text-xs text-muted">
                    {a.operation} · {a.state} · {new Date(a.createdAt).toLocaleString()}
                  </p>
                ))
              ) : (
                <p className="mt-2 text-xs text-muted">No provider request has been made.</p>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {grantBrand && (
        <GrantEditor
          owner={owner}
          brand={grantBrand}
          onClose={() => setGrantBrand(null)}
          onSaved={async () => {
            setGrantBrand(null);
            await reload();
          }}
        />
      )}
    </div>
  );
}
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  return (
    <dialog
      ref={(node) => {
        ref.current = node;
        if (node && !node.open) node.showModal();
      }}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[min(760px,calc(100vw-24px))] overflow-auto rounded-2xl border border-line bg-surface p-0 text-fg shadow-xl backdrop:bg-slate-950/45"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Button aria-label="Close" variant="ghost" size="icon-sm" onClick={onClose}>
          <X size={18} />
        </Button>
      </header>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
function Composer({
  owner,
  brands,
  initial,
  onClose,
  onSaved,
}: {
  owner: ReturnType<typeof captureAccountContext>;
  brands: SocialBrandView[];
  initial: SocialPublicationView | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [brandId, setBrandId] = useState(initial?.brand.id ?? ''),
    [listingId, setListingId] = useState(initial?.listing?.id ?? ''),
    [title, setTitle] = useState(initial?.title ?? ''),
    [text, setText] = useState(initial?.text ?? ''),
    [networks, setNetworks] = useState<SocialNetwork[]>(initial?.networks ?? []),
    [mediaIds, setMediaIds] = useState(initial?.mediaIds ?? []),
    [schedule, setSchedule] = useState(
      initial?.scheduledAt ? new Date(new Date(initial.scheduledAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '',
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  const mutationId = useRef(crypto.randomUUID()).current,
    options = { ownerContext: owner };
  const [propertySearch, setPropertySearch] = useState('');
  const propertyQuery = useDebounced(propertySearch, 250);
  const properties = useQuery({
    queryKey: ['social-properties', owner.scope, owner.revision, propertyQuery],
    queryFn: () => api<{ id: string; title: string; propertyCode: string }[]>('/broker/social/properties?q=' + encodeURIComponent(propertyQuery), options),
  });
  const source = useQuery({
    queryKey: ['social-property', owner.scope, owner.revision, listingId],
    queryFn: () => api<SocialPropertyView>(`/broker/social/properties/${listingId}`, options),
    enabled: !!listingId,
  });
  const brand = brands.find((b) => b.id === brandId);
  return (
    <Dialog title={initial ? 'Edit social draft' : 'Create social post'} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          try {
            await api('/broker/social/posts' + (initial ? '/' + initial.id : ''), {
              ...options,
              method: initial ? 'PUT' : 'POST',
              body: {
                clientMutationId: mutationId,
                brandId,
                listingId,
                title,
                text,
                networks,
                mediaIds,
                scheduledAt: schedule ? new Date(schedule).toISOString() : null,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                ...(initial ? { expectedRevision: initial.revision } : {}),
              },
            });
            assertAccountContext(owner);
            await onSaved();
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        {error ? <ApiErrorState error={error} /> : null}
        {source.error ? <ApiErrorState error={source.error} /> : null}
        <Input
          aria-label="Search public properties"
          placeholder="Search public properties"
          value={propertySearch}
          onChange={(e) => setPropertySearch(e.target.value)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Social channel">
            <Select
              required
              value={brandId}
              onChange={(e) => {
                setBrandId(e.target.value);
                setNetworks([]);
              }}
            >
              <option value="" disabled>
                Select a verified channel
              </option>
              {brands
                .filter((b) => b.enabled)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Public property">
            <Select
              value={listingId}
              required
              onChange={(e) => {
                setListingId(e.target.value);
                setMediaIds([]);
              }}
            >
              <option value="" disabled>
                Choose a property
              </option>
              {[...(properties.data ?? []), ...(source.data && !(properties.data ?? []).some((p) => p.id === source.data!.id) ? [source.data] : [])].map(
                (p) => (
                  <option value={p.id} key={p.id}>
                    {p.propertyCode} · {p.title}
                  </option>
                ),
              )}
            </Select>
          </Field>
        </div>
        {brand && (
          <Field label="Publish to">
            <div className="flex flex-wrap gap-2">
              {brand.networks.map((n) => (
                <label key={n} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={networks.includes(n)}
                    onChange={() => setNetworks((v) => (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]))}
                  />
                  {SOCIAL_NETWORK_LABELS[n]}
                </label>
              ))}
            </div>
          </Field>
        )}
        <Field label="Internal post title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="A name your team will recognize" />
        </Field>
        <Field label="Caption" hint="Review all caption and media details before submitting. Internal tenant preferences and grade are not inserted.">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={10000} rows={6} />
        </Field>
        {source.data && (
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => {
              setText(source.data!.caption);
              if (!title) setTitle(source.data!.title);
            }}
          >
            Use public property details
          </Button>
        )}
        {source.data && (
          <Field label="Property media" hint="Choose up to 10 photos, or one video for supported channels.">
            <div className="flex flex-wrap gap-3">
              {source.data.media.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  aria-pressed={mediaIds.includes(m.id)}
                  onClick={() => setMediaIds((v) => (v.includes(m.id) ? v.filter((x) => x !== m.id) : [...v, m.id]))}
                  className={`relative size-24 overflow-hidden rounded-xl border-2 ${mediaIds.includes(m.id) ? 'border-brand-600' : 'border-line'}`}
                >
                  {m.kind === 'PHOTO' ? (
                    <img src={m.url} alt="Property media" className="size-full object-cover" />
                  ) : (
                    <div className="grid size-full place-items-center bg-brand-50 text-xs font-semibold text-brand-700">Video</div>
                  )}
                  {mediaIds.includes(m.id) && (
                    <span className="absolute top-1 right-1 rounded-full bg-brand-600 p-1 text-white">
                      <Check size={12} />
                    </span>
                  )}
                </button>
              ))}
              {!source.data.media.length && (
                <p className="text-xs text-muted">This property has no public media. You can prepare a text post for supported channels.</p>
              )}
            </div>
          </Field>
        )}
        <Field label="Schedule (optional)" hint="Leave empty to publish after approval. Shown in your device timezone.">
          <Input type="datetime-local" value={schedule} onChange={(e) => setSchedule(e.target.value)} />
        </Field>
        <div className="rounded-xl bg-surface-2 p-4">
          <p className="text-xs font-semibold text-muted">Caption preview</p>
          <p className="mt-2 text-sm leading-6 whitespace-pre-wrap break-words">{text || 'Your reviewed caption will appear here.'}</p>
        </div>
        <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-line bg-surface pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!brandId || !listingId || !networks.length} type="submit">
            Save draft
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
function GrantEditor({
  owner,
  brand,
  onClose,
  onSaved,
}: {
  owner: ReturnType<typeof captureAccountContext>;
  brand: SocialBrandView;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [userId, setUserId] = useState(''),
    [approve, setApprove] = useState(false),
    [publish, setPublish] = useState(false),
    [enabled, setEnabled] = useState(true),
    [networks, setNetworks] = useState<SocialNetwork[]>(brand.networks),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['social-grants', owner.scope, owner.revision, brand.id],
    queryFn: () =>
      api<{
        members: { id: string; name: string; role: string }[];
        grants: { userId: string; canApprove: boolean; canPublish: boolean; enabled: boolean; networks: SocialNetwork[] }[];
      }>(`/broker/social/brands/${brand.id}/grants`, { ownerContext: owner }),
  });
  return (
    <Dialog title="Channel team access" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api(`/broker/social/brands/${brand.id}/grants`, {
              ownerContext: owner,
              method: 'PUT',
              body: { userId, networks, canApprove: approve, canPublish: publish, enabled, expectedBrandRevision: brand.revision },
            });
            assertAccountContext(owner);
            await onSaved();
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-sm text-muted">{brand.name}. Changing access requires existing approvals to be reviewed again.</p>
        {error ? <ApiErrorState error={error} /> : null}
        {q.error ? <ApiErrorState error={q.error} /> : null}
        <Field label="Team member">
          <Select
            required
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              const g = q.data?.grants.find((g) => g.userId === e.target.value);
              setApprove(g?.canApprove ?? false);
              setPublish(g?.canPublish ?? false);
              setEnabled(g?.enabled ?? true);
              setNetworks(g?.networks ?? brand.networks);
            }}
          >
            <option value="" disabled>
              Select a member
            </option>
            {q.data?.members.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name} · {m.role}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-3">
          {brand.networks.map((n) => (
            <label key={n} className="text-sm">
              <input
                type="checkbox"
                checked={networks.includes(n)}
                onChange={() => setNetworks((v) => (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]))}
              />{' '}
              {SOCIAL_NETWORK_LABELS[n]}
            </label>
          ))}
        </div>
        {[
          { label: 'Channel access enabled', value: enabled, set: setEnabled },
          { label: 'Can approve this channel', value: approve, set: setApprove },
          { label: 'Can publish approved posts', value: publish, set: setPublish },
        ].map((c) => (
          <label className="flex items-center gap-2 text-sm" key={c.label}>
            <input type="checkbox" checked={c.value} onChange={(e) => c.set(e.target.checked)} />
            {c.label}
          </label>
        ))}
        <Button loading={busy} type="submit" disabled={!userId || !networks.length}>
          Save access
        </Button>
      </form>
    </Dialog>
  );
}
