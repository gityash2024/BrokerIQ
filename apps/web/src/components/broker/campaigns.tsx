'use client';
import { BackButton } from '@/components/ui/back-button';
import { useGoBack, useRouteState } from '@/lib/navigation';
import { LoadingArtwork } from '@/components/ui/request-loader';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  Mail,
  Megaphone,
  MessageCircle,
  Plus,
  Send,
  Trash2,
  Users,
  Pause,
  Play,
  Pencil,
  Search,
  ArrowUpRight,
  Check,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import {
  campaignMoneyMinor,
  campaignMoneyLabel,
  hasDelegatedAccess,
  campaignTemplatePreview,
  type CampaignPropertySelection,
  type InventoryClientLink,
  campaignTemplateSlots,
  campaignMessagePreview,
  campaignScheduleIso,
  campaignScheduleValue,
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  timeAgo,
  type CampaignSegment,
  type LocalityListItem,
  type WaTemplate,
} from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '@/components/ui/button';
import { Chip, Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Empty, Stat } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/tabs';
import { ApiErrorState } from '@/components/ui/api-error';

const STATUS_TONE: Record<string, 'neutral' | 'warning' | 'success' | 'danger'> = {
  DRAFT: 'neutral',
  RUNNING: 'warning',
  SCHEDULED: 'warning',
  PAUSED: 'neutral',
  DONE: 'success',
  CANCELLED: 'danger',
};
const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  RUNNING: 'Running',
  SCHEDULED: 'Scheduled',
  PAUSED: 'Paused',
  DONE: 'Completed',
  CANCELLED: 'Cancelled',
};
const CHANNEL_LABEL: Record<string, string> = { WHATSAPP: 'WhatsApp', EMAIL: 'Email', BOTH: 'WhatsApp + Email' };

/** Broadcasts to a segment of the firm's own leads — from the firm's own WhatsApp number, and/or free email. */
export function CampaignsPage() {
  const { user } = useAuth();
  return <ScopedCampaignList key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function ScopedCampaignList() {
  const owner = useRef(captureAccountContext()).current;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const list = useQuery({
    queryKey: ['campaigns', owner.scope, owner.revision],
    queryFn: () => api<any[]>('/broker/campaigns', { ownerContext: owner }),
    refetchInterval: (q) => ((q.state.data as any[] | undefined)?.some((c) => c.status === 'RUNNING') ? 5000 : false),
  });
  const rows = list.data ?? [];
  const visible = rows.filter((c) => (status === 'ALL' || c.status === status) && c.name.toLowerCase().includes(search.toLowerCase()));
  const metrics = [
    { label: 'Campaigns', value: rows.length, icon: Megaphone, tone: 'text-brand-600', note: 'Recent campaigns' },
    {
      label: 'In progress',
      value: rows.filter((c) => ['RUNNING', 'SCHEDULED'].includes(c.status)).length,
      icon: Play,
      tone: 'text-blue-600',
      note: 'Running or scheduled',
    },
    { label: 'Drafts', value: rows.filter((c) => c.status === 'DRAFT').length, icon: Pencil, tone: 'text-amber-600', note: 'Ready to work on' },
    { label: 'Messages sent', value: rows.reduce((n, c) => n + (c.sent ?? 0), 0), icon: Send, tone: 'text-emerald-600', note: 'From recent campaigns' },
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold tracking-widest text-brand-600 uppercase">Marketing workspace</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Campaigns</h1>
          <p className="mt-2 max-w-xl text-sm text-muted">Keep your clients connected to their next property.</p>
        </div>
        <Button href="/broker/campaigns/new">
          <Plus className="size-4" />
          New campaign
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map((m) => (
          <div className="rounded-2xl border border-line bg-surface p-4" key={m.label}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">{m.label}</span>
              <m.icon className={`size-4 ${m.tone}`} />
            </div>
            <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{list.data ? m.value.toLocaleString('en-IN') : '—'}</p>
            <p className="mt-1 text-xs text-muted">{m.note}</p>
          </div>
        ))}
      </div>
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <div>
            <h2 className="font-semibold">Your campaigns</h2>
            <p className="mt-1 text-xs text-muted">Audience, delivery and status at a glance.</p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input
              aria-label="Search recent campaigns"
              placeholder="Search recent campaigns"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="flex gap-1 overflow-x-auto border-b border-line px-3" role="group" aria-label="Filter campaigns">
          {['ALL', 'DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'DONE', 'CANCELLED'].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
              className={`shrink-0 border-b-2 px-3 py-3 text-xs font-semibold transition ${status === value ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted hover:text-fg'}`}
            >
              {STATUS_LABEL[value] ?? 'All campaigns'}
            </button>
          ))}
        </div>
        {list.isError ? (
          <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data ? (
          <LoadingArtwork className="h-48" />
        ) : !rows.length ? (
          <Empty
            icon={<Megaphone className="size-6" />}
            title="Your next conversation starts here"
            text="Choose your clients, prepare a message and review it before sending."
            action={<Button href="/broker/campaigns/new">Create your first campaign</Button>}
          />
        ) : !visible.length ? (
          <Empty title="No matching campaigns" text="Try another search or status." />
        ) : (
          <>
            <div className="hidden lg:block">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-2/50 text-xs text-muted">
                  <tr>
                    {['Campaign', 'Status', 'Channel', 'Delivery', 'Created', ''].map((h, i) => (
                      <th key={i} className="px-5 py-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((c) => (
                    <tr key={c.id} className="border-t border-line transition hover:bg-surface-2/40">
                      <td className="max-w-72 px-5 py-4">
                        <Link className="flex items-center gap-3 font-semibold hover:text-brand-700" href={`/broker/campaigns/${c.id}`}>
                          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                            <Megaphone className="size-4" />
                          </span>
                          <span className="min-w-0 break-words" data-no-i18n>
                            {c.name}
                          </span>
                        </Link>
                      </td>
                      <td className="px-5 py-4">
                        <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                      </td>
                      <td className="px-5 py-4 text-xs">
                        <span className="flex items-center gap-2">
                          {c.channel === 'EMAIL' ? <Mail className="size-4 text-muted" /> : <MessageCircle className="size-4 text-emerald-600" />}
                          {CHANNEL_LABEL[c.channel]}
                        </span>
                      </td>
                      <td className="min-w-36 px-5 py-4">
                        <CampaignDelivery campaign={c} />
                      </td>
                      <td className="px-5 py-4 text-xs text-muted">{formatDate(c.createdAt)}</td>
                      <td className="px-4 py-4">
                        <Link
                          aria-label={`Open ${c.name}`}
                          href={`/broker/campaigns/${c.id}`}
                          className="grid size-9 place-items-center rounded-full border border-line text-muted hover:text-brand-700"
                        >
                          <ArrowUpRight className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-line lg:hidden">
              {visible.map((c) => (
                <Link key={c.id} href={`/broker/campaigns/${c.id}`} className="block space-y-3 p-4 transition hover:bg-surface-2/40">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold break-words" data-no-i18n>
                        {c.name}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                        {c.channel === 'EMAIL' ? <Mail className="size-3.5" /> : <MessageCircle className="size-3.5" />}
                        {CHANNEL_LABEL[c.channel]}
                        <span>· {timeAgo(c.createdAt)}</span>
                      </p>
                    </div>
                    <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                  </div>
                  <CampaignDelivery campaign={c} />
                </Link>
              ))}
            </div>
          </>
        )}
      </section>
      <div className="flex items-start gap-2 px-1 text-xs text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <p>Your firm's leads only. Opted-out clients are excluded; sending always needs approval.</p>
      </div>
    </div>
  );
}
function CampaignDelivery({ campaign: c }: { campaign: any }) {
  return c.status === 'DRAFT' ? (
    <span className="text-xs text-muted">Not sent · draft</span>
  ) : (
    <div>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span>
          <b className="font-semibold text-fg">{c.sent ?? 0}</b>
          <span className="text-muted"> / {c.total ?? 0} sent</span>
        </span>
        {!!c.failed && <span className="text-red-600">{c.failed} failed</span>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, Math.max(0, c.total ? ((c.sent ?? 0) / c.total) * 100 : 0))}%` }} />
      </div>
      {!!c.skipped && <p className="mt-1 text-xs text-muted">{c.skipped} skipped</p>}
    </div>
  );
}

function toggle<T>(arr: T[] | undefined, v: T) {
  const a = arr ?? [];
  return a.includes(v) ? a.filter((x) => x !== v) : [...a, v];
}

export function CampaignEditor() {
  const { user } = useAuth();
  const params = useParams<{ id?: string }>();
  return (
    <ScopedCampaignEditor
      key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions, params.id])}
      id={params.id}
    />
  );
}
function ScopedCampaignEditor({ id }: { id?: string }) {
  const [paidBudget, setPaidBudget] = useState(''),
    [paidUnit, setPaidUnit] = useState('');
  const { user } = useAuth();
  const router = useRouter();
  const owner = useRef(captureAccountContext()).current;
  const [step, setStep] = useState(0);
  const [scheduledAt, setScheduledAt] = useState('');
  const [clientLinkId, setClientLinkId] = useState(''),
    [recipientLimit, setRecipientLimit] = useState('5000');
  const links = useQuery({
    queryKey: ['campaign-property-links', owner.scope, owner.revision],
    queryFn: () => api<InventoryClientLink[]>('/inventory/client-links', { ownerContext: owner }),
    enabled: hasDelegatedAccess(user, 'inventory', 'view'),
  });
  const propertyPreview = useQuery({
    queryKey: ['campaign-property-preview', owner.scope, owner.revision, clientLinkId],
    queryFn: () => api<CampaignPropertySelection>(`/broker/campaigns/client-links/${clientLinkId}`, { ownerContext: owner }),
    enabled: !!clientLinkId,
  });
  const loaded = useRef(false);
  const openedAt = useRef(Date.now()),
    loadedVersion = useRef<string | undefined>(undefined);
  const existing = useQuery({
    queryKey: ['campaign', owner.scope, owner.revision, id, 'edit'],
    queryFn: () => api<any>(`/broker/campaigns/${id}`, { ownerContext: owner }),
    enabled: !!id,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const [f, setF] = useState({
    name: '',
    channel: 'WHATSAPP',
    templateName: '',
    templateLanguage: '',
    params: [] as string[],
    emailSubject: '',
    emailBody: '',
  });
  const [seg, setSeg] = useState<CampaignSegment>({ stages: ['NEW', 'CONTACTED', 'INTERESTED'] });
  useEffect(() => {
    if (!existing.data || existing.isFetching || existing.dataUpdatedAt < openedAt.current || loaded.current) return;
    loaded.current = true;
    const c = existing.data;
    loadedVersion.current = c.updatedAt;
    setF({
      name: c.name,
      channel: c.channel,
      templateName: c.templateName ?? '',
      templateLanguage: c.templateLanguage ?? '',
      params: c.params ?? [],
      emailSubject: c.emailSubject ?? '',
      emailBody: c.emailBody ?? '',
    });
    setSeg(c.segment ?? {});
    setScheduledAt(campaignScheduleValue(c.scheduledAt));
    setPaidBudget(c.paidBudgetPaise == null ? '' : String(c.paidBudgetPaise / 100));
    setPaidUnit(c.paidUnitPaise == null ? '' : String(c.paidUnitPaise / 100));
    setClientLinkId(c.clientLinkId ?? '');
    setRecipientLimit(String(c.recipientLimit ?? 5000));
  }, [existing.data, existing.isFetching, existing.dataUpdatedAt]);
  const [tag, setTag] = useState('');
  const segment = useDebounced(seg, 400);
  const preview = useQuery({
    queryKey: ['campaign-preview', owner.scope, owner.revision, segment],
    queryFn: () => api<any>('/broker/campaigns/preview', { method: 'POST', body: { segment, campaignId: id }, ownerContext: owner }),
  });
  const templates = useQuery({
    queryKey: ['wa-templates', owner.scope, owner.revision],
    queryFn: () => api<WaTemplate[]>('/whatsapp/templates'),
    enabled: f.channel !== 'EMAIL',
  });
  const localities = useQuery({
    queryKey: ['localities-all'],
    queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }),
    staleTime: 600_000,
  });
  const approved = (templates.data ?? []).filter((t) => t.status === 'APPROVED');
  const tpl = approved.find((t) => `${t.name}|${t.language}` === `${f.templateName}|${f.templateLanguage}`);
  let slots = 0,
    templateError = '';
  try {
    slots = campaignTemplateSlots(tpl?.body);
  } catch (e) {
    templateError = (e as Error).message;
  }
  const save = useApiMutation(
    () =>
      api<any>(id ? `/broker/campaigns/${id}` : '/broker/campaigns', {
        method: id ? 'PATCH' : 'POST',
        ownerContext: owner,
        body: {
          ...f,
          scheduledAt: campaignScheduleIso(scheduledAt),
          expectedUpdatedAt: loadedVersion.current,
          paidBudgetPaise: f.channel === 'EMAIL' ? null : campaignMoneyMinor(paidBudget),
          paidUnitPaise: f.channel === 'EMAIL' ? null : campaignMoneyMinor(paidUnit),
          clientLinkId: clientLinkId || null,
          recipientLimit: Number(recipientLimit),
          params: f.params.slice(0, slots),
          segment: seg,
          templateName: f.channel === 'EMAIL' ? null : f.templateName || null,
          templateLanguage: f.channel === 'EMAIL' ? null : f.templateLanguage || null,
        },
      }),
    {
      success: 'Campaign draft बना — भेजने से पहले एक बार देख लें',
      invalidate: [['campaigns']],
      onSuccess: (r) => {
        assertAccountContext(owner);
        router.replace(`/broker/campaigns/${r.id}`);
      },
    },
  );
  const wantsWa = f.channel !== 'EMAIL';
  const wantsEmail = f.channel !== 'WHATSAPP';
  if (id && (existing.isError || (existing.data?.status && existing.data.status !== 'DRAFT')))
    return <ApiErrorState error={existing.error ?? new Error('Only drafts can be edited')} onRetry={() => existing.refetch()} />;
  if (id && (!existing.data || !loaded.current)) return <LoadingArtwork className="h-48" />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 text-xs font-semibold tracking-widest text-brand-600 uppercase">Campaign studio</p>
          <h1 className="text-2xl font-semibold tracking-tight">{id ? 'Edit campaign' : 'New campaign'}</h1>
          <p className="mt-1 text-sm text-muted">A clear message. The right audience.</p>
        </div>
        <BackButton variant="secondary" href="/broker/campaigns">
          Back to campaigns
        </BackButton>
      </div>
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <nav aria-label="Campaign steps" className="grid grid-cols-3 border-b border-line">
          {['Audience', 'Message', 'Review'].map((label, index) => (
            <button
              key={label}
              type="button"
              aria-label={`${index + 1}. ${label}`}
              aria-current={step === index ? 'step' : undefined}
              onClick={() => setStep(index)}
              className={`flex min-w-0 items-center justify-center gap-2 border-b-2 px-2 py-4 text-xs font-semibold sm:text-sm ${step === index ? 'border-brand-600 bg-brand-50/50 text-brand-700' : 'border-transparent text-muted'}`}
            >
              <span
                className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${step === index ? 'bg-brand-600 text-white' : step > index ? 'bg-emerald-50 text-emerald-700' : 'bg-surface-2 text-muted'}`}
              >
                {step > index ? <Check className="size-3.5" /> : index + 1}
              </span>
              {label}
            </button>
          ))}
        </nav>
        <div className="grid lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 p-4 sm:p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                {step === 0 ? <Users className="size-5" /> : step === 1 ? <Pencil className="size-5" /> : <ShieldCheck className="size-5" />}
              </span>
              <div>
                <h2 className="font-semibold">{['Choose your audience', 'Create your message', 'Review your campaign'][step]}</h2>
                <p className="mt-1 text-xs text-muted">
                  {
                    ['Select clients from your existing leads.', 'Prepare the message your clients will receive.', 'Check the details, then save your draft.'][
                      step
                    ]
                  }
                </p>
              </div>
            </div>
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-surface-2/40 p-3 text-xs lg:hidden">
              <Users className="size-4 shrink-0 text-brand-600" />
              <span>
                <b>{preview.data?.total ?? '—'}</b> eligible leads
              </span>
              <span className="ml-auto text-muted">{preview.data?.optedOut ?? 0} opted out</span>
            </div>
            <div className="space-y-4">
              {step === 0 && (
                <>
                  <Field label="Campaign का नाम" required>
                    <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="जैसे: Sector 65 नई listings — October" />
                  </Field>
                  <Field label="कैसे भेजें">
                    <Segmented
                      value={f.channel}
                      onChange={(v) => setF({ ...f, channel: v })}
                      options={[
                        { value: 'WHATSAPP', label: 'WhatsApp' },
                        { value: 'EMAIL', label: 'Email' },
                        { value: 'BOTH', label: 'दोनों' },
                      ]}
                    />
                  </Field>

                  <section className="space-y-3 rounded-2xl border border-line p-4">
                    <h2 className="font-semibold">Properties (optional)</h2>
                    <p className="text-xs text-muted">Use a reviewed client link. Owner contact, exact unit, grades and tenant suitability stay private.</p>
                    <Field label="Property client link">
                      <Select value={clientLinkId} onChange={(e) => setClientLinkId(e.target.value)}>
                        <option value="">No property attachment</option>
                        {links.data
                          ?.filter((link) => !link.revokedAt && new Date(link.expiresAt) > new Date())
                          .map((link) => (
                            <option key={link.id} value={link.id}>
                              {link.propertyCount} properties · {formatDate(link.expiresAt)}
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <div className="flex flex-wrap gap-3 text-sm">
                      <a className="font-medium text-brand-700 underline" href="/broker/inventory/client-links" target="_blank" rel="noreferrer">
                        Create / review a client link
                      </a>
                      <button type="button" onClick={() => links.refetch()}>
                        Refresh links
                      </button>
                    </div>
                  </section>
                  <Field label="Recipient limit (max5,000)">
                    <Input type="number" min={1} max={5000} value={recipientLimit} onChange={(e) => setRecipientLimit(e.target.value)} />
                  </Field>
                  <div className="rounded-2xl border border-line p-4">
                    <p className="mb-3 font-semibold">किन leads को?</p>
                    <Field label="Stage">
                      <div className="flex flex-wrap gap-2">
                        {LEAD_STAGES.map((s) => (
                          <Chip key={s} active={seg.stages?.includes(s)} onClick={() => setSeg({ ...seg, stages: toggle(seg.stages, s) })}>
                            {LEAD_STAGE_LABELS[s]}
                          </Chip>
                        ))}
                      </div>
                    </Field>
                    <Field label="Temperature" className="mt-3">
                      <div className="flex flex-wrap gap-2">
                        {(['HOT', 'WARM', 'COLD'] as const).map((t) => (
                          <Chip key={t} active={seg.temperatures?.includes(t)} onClick={() => setSeg({ ...seg, temperatures: toggle(seg.temperatures, t) })}>
                            {t === 'HOT' ? '🔥 Hot' : t === 'WARM' ? 'Warm' : 'Cold'}
                          </Chip>
                        ))}
                      </div>
                    </Field>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Field label="Source">
                        <Select value="" onChange={(e) => e.target.value && setSeg({ ...seg, sources: toggle(seg.sources, e.target.value as any) })}>
                          <option value="">+ Source जोड़ें</option>
                          {LEAD_SOURCES.map((s) => (
                            <option key={s} value={s}>
                              {LEAD_SOURCE_LABELS[s]}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Locality (requirement)">
                        <Select value="" onChange={(e) => e.target.value && setSeg({ ...seg, localityIds: toggle(seg.localityIds, e.target.value) })}>
                          <option value="">+ Locality जोड़ें</option>
                          {(localities.data ?? []).map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="BHK">
                        <div className="flex flex-wrap gap-2">
                          {[1, 2, 3, 4].map((b) => (
                            <Chip key={b} active={seg.bedrooms?.includes(b)} onClick={() => setSeg({ ...seg, bedrooms: toggle(seg.bedrooms, b) })}>
                              {b} BHK
                            </Chip>
                          ))}
                        </div>
                      </Field>
                      <Field label="पिछले कितने दिनों में active">
                        <Select
                          value={seg.activeWithinDays ?? ''}
                          onChange={(e) => setSeg({ ...seg, activeWithinDays: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">कोई भी</option>
                          <option value="7">7 दिन</option>
                          <option value="30">30 दिन</option>
                          <option value="90">90 दिन</option>
                        </Select>
                      </Field>
                      <Field label="Tag">
                        <Input
                          value={tag}
                          placeholder="Tag लिखकर Enter"
                          onChange={(e) => setTag(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && tag.trim()) {
                              e.preventDefault();
                              setSeg({ ...seg, tags: [...new Set([...(seg.tags ?? []), tag.trim()])] });
                              setTag('');
                            }
                          }}
                        />
                      </Field>
                      <Field label="Budget (₹/month)">
                        <div className="flex gap-2">
                          <Input
                            budget
                            type="number"
                            placeholder="Min"
                            value={seg.minBudget ?? ''}
                            onChange={(e) => setSeg({ ...seg, minBudget: e.target.value ? Number(e.target.value) : null })}
                          />
                          <Input
                            budget
                            type="number"
                            placeholder="Max"
                            value={seg.maxBudget ?? ''}
                            onChange={(e) => setSeg({ ...seg, maxBudget: e.target.value ? Number(e.target.value) : null })}
                          />
                        </div>
                      </Field>
                    </div>
                    {!!(seg.sources?.length || seg.localityIds?.length || seg.tags?.length) && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {seg.sources?.map((s) => (
                          <Chip key={s} active onClick={() => setSeg({ ...seg, sources: toggle(seg.sources, s) })}>
                            {LEAD_SOURCE_LABELS[s]} ✕
                          </Chip>
                        ))}
                        {seg.localityIds?.map((id) => (
                          <Chip key={id} active onClick={() => setSeg({ ...seg, localityIds: toggle(seg.localityIds, id) })}>
                            {localities.data?.find((l) => l.id === id)?.name ?? id} ✕
                          </Chip>
                        ))}
                        {seg.tags?.map((t) => (
                          <Chip key={t} active onClick={() => setSeg({ ...seg, tags: toggle(seg.tags, t) })}>
                            #{t} ✕
                          </Chip>
                        ))}
                      </div>
                    )}
                    <p className="mt-4 flex items-center gap-2 text-sm">
                      <Users className="size-4 text-brand-600" />
                      {preview.data ? (
                        <span>
                          <b>{preview.data.total}</b> leads{wantsEmail ? ` · ${preview.data.withEmail} के पास email` : ''}
                        </span>
                      ) : (
                        <span className="text-muted">गिन रहे हैं…</span>
                      )}
                    </p>
                  </div>
                </>
              )}
              {step === 1 && (
                <>
                  {wantsWa && (
                    <div className="rounded-2xl border border-line p-4">
                      <p className="mb-1 flex items-center gap-2 font-semibold">
                        <MessageCircle className="size-4 text-emerald-600" /> WhatsApp template
                      </p>
                      {preview.data && !preview.data.whatsappConnected ? (
                        <p className="text-sm text-amber-700 dark:text-amber-300">
                          पहले अपना WhatsApp Business number जोड़ें —{' '}
                          <Link href="/broker/connectors" className="font-semibold underline">
                            Connectors
                          </Link>
                          । Campaign आपके number से जाते हैं, इसलिए Meta का template charge आपके account पर लगता है।
                        </p>
                      ) : (
                        <>
                          <p className="mb-3 text-xs text-muted">Business-initiated messages के लिए Meta सिर्फ़ approved templates की अनुमति देता है।</p>
                          <Select
                            value={f.templateName ? `${f.templateName}|${f.templateLanguage}` : ''}
                            onChange={(e) => {
                              const [templateName, templateLanguage] = e.target.value.split('|');
                              setF({ ...f, templateName: templateName ?? '', templateLanguage: templateLanguage ?? '', params: [] });
                            }}
                          >
                            <option value="">Template चुनें</option>
                            {approved.map((t) => (
                              <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
                                {t.name} ({t.language})
                              </option>
                            ))}
                          </Select>
                          {templates.data && !approved.length && (
                            <p className="mt-2 text-xs text-muted">कोई approved template नहीं — Inbox → Templates में Sync करें।</p>
                          )}
                          {tpl?.body && (
                            <p className="mt-3 rounded-xl bg-surface-2 p-3 text-sm whitespace-pre-wrap" data-no-i18n>
                              {tpl.body}
                            </p>
                          )}
                          {Array.from({ length: slots }).map((_, i) => (
                            <Field key={i} label={`{{${i + 1}}}`} hint={i === 0 ? '{name} लिखें तो हर lead का नाम आएगा' : undefined} className="mt-3">
                              <Input
                                value={f.params[i] ?? ''}
                                onChange={(e) => {
                                  const params = [...f.params];
                                  params[i] = e.target.value;
                                  setF({ ...f, params });
                                }}
                              />
                            </Field>
                          ))}
                        </>
                      )}
                    </div>
                  )}

                  {!!templateError && (
                    <p role="alert" className="text-sm text-red-600">
                      {templateError}
                    </p>
                  )}
                  {wantsEmail && (
                    <div className="rounded-2xl border border-line p-4">
                      <p className="mb-3 flex items-center gap-2 font-semibold">
                        <Mail className="size-4 text-brand-600" /> Email
                      </p>
                      <Field label="Subject">
                        <Input
                          value={f.emailSubject}
                          onChange={(e) => setF({ ...f, emailSubject: e.target.value })}
                          placeholder="{name} जी, Sector 65 में नई 3 BHK"
                        />
                      </Field>
                      <Field label="Message" hint="{name} = lead का नाम। नीचे unsubscribe link अपने-आप जुड़ता है।" className="mt-3">
                        <Textarea rows={6} value={f.emailBody} onChange={(e) => setF({ ...f, emailBody: e.target.value })} />
                      </Field>
                    </div>
                  )}
                  {wantsWa && (
                    <section className="space-y-3 rounded-2xl border border-line p-4">
                      <h2 className="font-semibold">Paid WhatsApp allowance</h2>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Campaign budget (₹)">
                          <Input type="number" min="0.01" step="0.01" value={paidBudget} onChange={(e) => setPaidBudget(e.target.value)} />
                        </Field>
                        <Field label="Allowance per attempted send (₹)">
                          <Input type="number" min="0.01" step="0.01" value={paidUnit} onChange={(e) => setPaidUnit(e.target.value)} />
                        </Field>
                      </div>
                      <p className="text-xs text-muted">
                        Admin approval is required. BrokerIQ reserves your allowance per attempt; it does not set provider prices. Check your WhatsApp account's
                        own spending cap.
                      </p>
                    </section>
                  )}
                  <Field label="Schedule (optional)" hint="Leave empty to send after explicit confirmation. Uses your device timezone.">
                    <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
                  </Field>
                </>
              )}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-line p-4">
                    <p className="text-xs text-muted">Campaign name</p>
                    <h3 className="mt-1 font-semibold break-words" data-no-i18n>
                      {f.name || 'Campaign draft'}
                    </h3>
                    <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <dt className="text-xs text-muted">Channel</dt>
                        <dd className="mt-1 font-medium">{CHANNEL_LABEL[f.channel]}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Schedule</dt>
                        <dd className="mt-1 font-medium">{scheduledAt ? new Date(scheduledAt).toLocaleString() : 'After approval'}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Audience limit</dt>
                        <dd className="mt-1 font-medium">Up to {recipientLimit} recipients</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Status</dt>
                        <dd className="mt-1">
                          <Badge>Draft</Badge>
                        </dd>
                      </div>
                    </dl>
                  </div>
                  {!!clientLinkId &&
                    (propertyPreview.isError ? (
                      <ApiErrorState error={propertyPreview.error} onRetry={() => propertyPreview.refetch()} />
                    ) : (
                      <div className="rounded-xl border border-line p-4">
                        <div className="flex items-center gap-2">
                          <Building2 className="size-4 text-brand-600" />
                          <h3 className="text-sm font-semibold">Selected properties</h3>
                          <Badge>{propertyPreview.data?.properties.length ?? '…'}</Badge>
                        </div>
                        <details className="mt-3">
                          <summary className="cursor-pointer text-xs font-semibold text-brand-700">Review selected properties</summary>
                          <div className="mt-3 space-y-3">
                            {propertyPreview.data?.properties.map((p) => (
                              <p key={p.key} className="text-sm whitespace-pre-wrap break-words">
                                {p.caption}
                              </p>
                            ))}
                          </div>
                        </details>
                        <p className="mt-2 text-xs text-muted">Reviewed link only. Current access and expiry are rechecked.</p>
                      </div>
                    ))}
                  <CampaignMessagePreview
                    channel={f.channel}
                    subject={campaignMessagePreview(f.emailSubject, 'Client', propertyPreview.data?.url)}
                    body={campaignMessagePreview(f.emailBody, 'Client', propertyPreview.data?.url)}
                    whatsapp={
                      campaignTemplatePreview(tpl?.body, f.params, propertyPreview.data?.url) || f.templateName || 'Select an approved WhatsApp template'
                    }
                  />
                  {wantsWa && (
                    <div className="rounded-xl border border-line p-4">
                      <h3 className="text-sm font-semibold">Paid WhatsApp allowance</h3>
                      <p className="mt-2 text-sm">
                        Budget ₹{paidBudget || 'Not set'} · ₹{paidUnit || 'Not set'} per attempt
                      </p>
                      <p className="mt-1 text-xs text-muted">Admin approval required. Provider prices and account spending cap remain separate.</p>
                    </div>
                  )}
                  <details className="rounded-xl border border-line p-3 text-xs text-muted">
                    <summary className="cursor-pointer font-medium">Delivery & privacy checks</summary>
                    <p className="mt-2 leading-relaxed">
                      Save keeps a draft. Sending needs a separate confirmation. STOP/unsubscribe and current firm access are checked before delivery. Email
                      cap: 200 attempts per firm/day; WhatsApp charges use your own account. Owner contacts, exact unit/address, grades and tenant suitability
                      remain private.
                    </p>
                  </details>
                </div>
              )}
            </div>
            <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-4">
              {step > 0 && (
                <Button variant="secondary" onClick={() => setStep(step - 1)}>
                  Back
                </Button>
              )}
              {step < 2 ? (
                <Button onClick={() => setStep(step + 1)}>Continue</Button>
              ) : (
                <Button
                  loading={save.isPending}
                  disabled={
                    f.name.trim().length < 2 ||
                    !!templateError ||
                    Number(recipientLimit) < 1 ||
                    Number(recipientLimit) > 5000 ||
                    (!!clientLinkId && !propertyPreview.data)
                  }
                  onClick={() => save.mutate(undefined)}
                >
                  Save draft
                </Button>
              )}
            </div>
          </div>
          <aside className="hidden border-l border-line bg-surface-2/40 p-6 lg:block">
            <div className="space-y-5 lg:sticky lg:top-6">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 text-brand-600" />
                Audience overview
              </div>
              {preview.isError ? (
                <ApiErrorState error={preview.error} onRetry={() => preview.refetch()} />
              ) : (
                <>
                  <p className="text-4xl font-semibold tracking-tight tabular-nums">{preview.data?.total ?? '—'}</p>
                  <p className="-mt-3 text-sm text-muted">eligible leads</p>
                  <dl className="space-y-3 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">Opted out</dt>
                      <dd className="font-semibold">{preview.data?.optedOut ?? '—'}</dd>
                    </div>
                    {wantsEmail && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted">With email</dt>
                        <dd className="font-semibold">{preview.data?.withEmail ?? '—'}</dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">Recipient limit</dt>
                      <dd className="font-semibold">{recipientLimit || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">Channel</dt>
                      <dd className="font-semibold">{CHANNEL_LABEL[f.channel]}</dd>
                    </div>
                  </dl>
                </>
              )}
              <div className="border-t border-line pt-4">
                <div className="flex items-start gap-2 text-xs text-muted">
                  <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
                  <p>
                    {user?.role === 'BROKER_AGENT'
                      ? 'Only your assigned leads. Broker Admin approval is required.'
                      : 'Your firm’s leads only. Saving a draft never sends a message.'}
                  </p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

function CampaignMessagePreview({ channel, subject, body, whatsapp }: { channel: string; subject?: string; body?: string; whatsapp?: string }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Message preview</h2>
        <span className="text-xs text-muted">Client view</span>
      </div>
      {channel !== 'WHATSAPP' && (
        <div className="p-4">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">
              <Mail className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold">{subject || 'Email subject'}</p>
              <p className="text-xs text-muted">To: Client</p>
            </div>
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words" data-no-i18n>
            {body || 'Your email message will appear here.'}
          </p>
        </div>
      )}
      {channel !== 'EMAIL' && (
        <div className={`bg-emerald-50/40 p-4 dark:bg-emerald-950/20 ${channel === 'BOTH' ? 'border-t border-line' : ''}`}>
          <p className="mb-3 flex items-center gap-2 text-xs font-medium text-muted">
            <MessageCircle className="size-4 text-emerald-600" />
            WhatsApp
          </p>
          <div
            className="max-w-md rounded-2xl rounded-tl-sm border border-emerald-200/70 bg-surface p-4 text-sm leading-relaxed whitespace-pre-wrap break-words"
            data-no-i18n
          >
            {whatsapp || 'Approved template parameters are reviewed in Edit draft.'}
          </div>
        </div>
      )}
    </section>
  );
}

export function CampaignDetail() {
  const { user } = useAuth();
  return <ScopedCampaignDetail key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function ScopedCampaignDetail() {
  const { user } = useAuth();
  const canApprove = user?.role !== 'BROKER_AGENT' && hasDelegatedAccess(user, 'campaigns', 'view', 'create');
  const owner = useRef(captureAccountContext()).current;
  const { id } = useParams<{ id: string }>();
  const onClose = useGoBack('/broker/campaigns');
  const [page, setPage] = useRouteState('campaigns.page', 1);
  const q = useQuery({
    queryKey: ['campaign', id, page, owner.scope, owner.revision],
    queryFn: () => api<any>(`/broker/campaigns/${id}?page=${page}`, { ownerContext: owner }),
    refetchInterval: (x) => ((x.state.data as any)?.status && ['RUNNING', 'SCHEDULED'].includes((x.state.data as any).status) ? 4000 : false),
  });
  const start = useApiMutation(
    () =>
      api(`/broker/campaigns/${id}/start`, {
        method: 'POST',
        ownerContext: owner,
        body: { expectedUpdatedAt: q.data?.updatedAt, paidBudgetConfirmed: q.data?.channel !== 'EMAIL' },
      }),
    {
      success: 'Campaign शुरू — messages थोड़ी-थोड़ी देर में जा रहे हैं',
      invalidate: [['campaigns'], ['campaign', id]],
    },
  );
  const agentGrant = useApiMutation(
    () =>
      api(`/broker/campaigns/${id}/agent-grant`, {
        method: 'POST',
        ownerContext: owner,
        body: { expectedUpdatedAt: q.data?.updatedAt, paidBudgetConfirmed: q.data?.channel !== 'EMAIL' },
      }),
    { success: 'Agent can send this draft', invalidate: [['campaigns'], ['campaign', id]] },
  );
  const revokeGrant = useApiMutation(() => api(`/broker/campaigns/${id}/agent-grant`, { method: 'DELETE', ownerContext: owner }), {
    success: 'Agent send permission revoked',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const cancel = useApiMutation(() => api(`/broker/campaigns/${id}/cancel`, { method: 'POST', ownerContext: owner }), {
    success: 'Campaign रोक दिया',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const remove = useApiMutation(() => api(`/broker/campaigns/${id}`, { method: 'DELETE', ownerContext: owner }), {
    success: 'Draft हटाया',
    invalidate: [['campaigns']],
    onSuccess: onClose,
  });
  const pause = useApiMutation(() => api(`/broker/campaigns/${id}/pause`, { method: 'POST', ownerContext: owner }), {
    success: 'Campaign paused',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const resume = useApiMutation(() => api(`/broker/campaigns/${id}/resume`, { method: 'POST', ownerContext: owner }), {
    success: 'Campaign resumed',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const c = q.data;
  const agentCanSend = user?.role === 'BROKER_AGENT' && c?.audienceOwnerId === user.id && !!c?.agentGrantById;
  const canGrant = user?.role === 'BROKER_ADMIN' && !!c?.audienceOwnerId;
  const canRevoke = canGrant && !!c?.agentGrantById && ['DRAFT', 'RUNNING', 'SCHEDULED', 'PAUSED'].includes(c.status);

  return (
    <div className="space-y-5">
      <PageHeader
        title={c?.name ?? 'Campaign'}
        subtitle={c ? `${CHANNEL_LABEL[c.channel]} · ${formatDate(c.createdAt)}` : undefined}
        actions={
          <BackButton variant="secondary" href="/broker/campaigns">
            Back to campaigns
          </BackButton>
        }
      />
      <section className="workspace-editor-panel card p-4 sm:p-4">
        {q.isError ? (
          <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !c ? (
          <LoadingArtwork className="h-40" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
              {c.templateName && <Badge>{c.templateName}</Badge>}
            </div>
            {c.channel !== 'EMAIL' && (
              <div className="space-y-2 rounded-2xl border border-line p-4">
                <h2 className="font-semibold">Paid WhatsApp allowance</h2>
                <p className="text-sm">
                  Budget {campaignMoneyLabel(c.paidBudgetPaise)} · per attempt {campaignMoneyLabel(c.paidUnitPaise)} · reserved{' '}
                  {campaignMoneyLabel(c.paidReservedPaise ?? 0)}
                </p>
                <p className="text-xs text-muted">
                  Provider prices and its account spending cap remain separate. Approval authorizes only the entered attempt allowance.
                </p>
              </div>
            )}
            {c.pauseReason && <p className="rounded-xl bg-surface-2 p-3 text-sm">{c.pauseReason}</p>}
            {c.scheduledAt && <p className="text-sm text-muted">Scheduled: {formatDate(c.scheduledAt)}</p>}
            {c.status === 'DRAFT' && <CampaignMessagePreview channel={c.channel} subject={c.emailSubject} body={c.emailBody} whatsapp={c.templateName} />}
            {user?.role === 'BROKER_AGENT' && c.status === 'DRAFT' && (
              <p className="text-sm text-muted">
                {agentCanSend
                  ? 'Approved for this draft. Only your currently assigned leads are eligible. Editing the draft will require a new approval.'
                  : 'Waiting for Broker Admin approval. Only your currently assigned leads are eligible.'}
              </p>
            )}
            {(canRevoke || (canGrant && c.status === 'DRAFT')) && (
              <div className="flex flex-wrap items-center gap-2">
                {c.agentGrantById && <Badge tone="success">Agent send approved</Badge>}
                {canGrant && c.status === 'DRAFT' && (
                  <Button
                    variant="secondary"
                    loading={agentGrant.isPending}
                    onClick={() =>
                      confirm(
                        'Allow this Agent to send this draft using the current sender and channel? Draft edits require a new approval.' +
                          (c.channel !== 'EMAIL'
                            ? `
WhatsApp budget ${campaignMoneyLabel(c.paidBudgetPaise)}.`
                            : ''),
                      ) && agentGrant.mutate(undefined)
                    }
                  >
                    {c.agentGrantById ? 'Review send permission' : 'Allow agent to send'}
                  </Button>
                )}
                {canRevoke && (
                  <Button
                    variant="ghost"
                    loading={revokeGrant.isPending}
                    onClick={() => confirm('Revoke agent permission and pause any remaining scheduled sends?') && revokeGrant.mutate(undefined)}
                  >
                    Revoke permission
                  </Button>
                )}
              </div>
            )}
            {c.status === 'DRAFT' ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" href={`/broker/campaigns/${id}/edit`}>
                  <Pencil className="size-4" /> Edit draft
                </Button>
                {(canApprove || agentCanSend) && (
                  <Button
                    loading={start.isPending}
                    onClick={() =>
                      confirm(
                        'अभी भेजें? भेजने के बाद रोक सकते हैं, वापस नहीं ले सकते।' +
                          (c.channel !== 'EMAIL'
                            ? `\nApprove WhatsApp budget ${campaignMoneyLabel(c.paidBudgetPaise)}, allowance ${campaignMoneyLabel(c.paidUnitPaise)} per attempted send. Provider charges remain separate; check its account spending cap.`
                            : ''),
                      ) && start.mutate(undefined)
                    }
                  >
                    <Send className="size-4" /> {c.scheduledAt && new Date(c.scheduledAt) > new Date() ? 'Approve schedule' : 'अभी भेजें'}
                  </Button>
                )}
                <Button variant="ghost" loading={remove.isPending} onClick={() => remove.mutate(undefined)}>
                  <Trash2 className="size-4" /> Draft हटाएँ
                </Button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="कुल" value={c.total} />
                  <Stat label="भेजे" value={c.sent} />
                  <Stat label="Failed" value={c.failed} />
                  <Stat label="Skipped" value={c.skipped} />
                </div>
                {canApprove && c.status === 'PAUSED' && (!c.agentDispatched || !!c.agentGrantById) && (
                  <Button
                    loading={resume.isPending}
                    onClick={() => confirm('Resume pending recipients? Already sent messages will not be sent again.') && resume.mutate(undefined)}
                  >
                    <Play className="size-4" /> Resume
                  </Button>
                )}
                {canApprove && ['RUNNING', 'SCHEDULED'].includes(c.status) && (
                  <Button variant="secondary" loading={pause.isPending} onClick={() => pause.mutate(undefined)}>
                    <Pause className="size-4" /> Pause
                  </Button>
                )}
                {canApprove && ['RUNNING', 'SCHEDULED', 'PAUSED'].includes(c.status) && (
                  <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>
                    <Ban className="size-4" /> बाकी रोकें
                  </Button>
                )}
                <p className="text-xs text-muted">
                  An in-flight delivery may finish after Pause/Cancel. REVIEW requires checking provider receipts before any manual follow-up.
                </p>
                <div className="max-h-80 overflow-auto rounded-xl border border-line">
                  <table className="w-full text-sm">
                    <tbody>
                      {c.recipients.items.map((r: any) => (
                        <tr key={r.id} className="border-b border-line last:border-0">
                          <td className="px-3 py-2" data-no-i18n>
                            {r.name}
                          </td>
                          <td className="px-3 py-2 text-xs text-muted">{r.channel ?? ''}</td>
                          <td className="px-3 py-2">
                            <Badge tone={r.status === 'SENT' ? 'success' : r.status === 'FAILED' ? 'danger' : 'neutral'}>{r.status}</Badge>
                          </td>
                          <td className="max-w-64 px-3 py-2 text-xs text-muted break-words">{r.error}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {c.recipients.totalPages > 1 && (
                  <div className="flex items-center justify-end gap-2 text-sm">
                    <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                      ←
                    </Button>
                    {page} / {c.recipients.totalPages}
                    <Button size="sm" variant="secondary" disabled={page >= c.recipients.totalPages} onClick={() => setPage(page + 1)}>
                      →
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
