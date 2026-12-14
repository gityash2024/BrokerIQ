'use client';
import { BackButton } from '@/components/ui/back-button';
import { useGoBack, useRouteState } from '@/lib/navigation';
import { LoadingArtwork } from '@/components/ui/request-loader';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useQuery } from '@tanstack/react-query';
import { Ban, Mail, Megaphone, MessageCircle, Plus, Send, Trash2, Users, Pause, Play, Pencil } from 'lucide-react';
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
  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle="चुने हुए leads को एक साथ WhatsApp template या email भेजें — आपके अपने WhatsApp number से। STOP लिखने वाले leads अपने-आप हट जाते हैं।"
        actions={
          <Button href="/broker/campaigns/new">
            <Plus className="size-4" /> नया campaign
          </Button>
        }
      />
      <div className="mb-4 space-y-3">
        <Input aria-label="Search recent campaigns" placeholder="Search recent campaigns" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {['ALL', 'DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'DONE', 'CANCELLED'].map((value) => (
            <Chip key={value} active={status === value} onClick={() => setStatus(value)}>
              {value}
            </Chip>
          ))}
        </div>
      </div>
      {list.isError ? (
        <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <LoadingArtwork className="h-48" />
      ) : !list.data.length ? (
        <Empty
          icon={<Megaphone className="size-6" />}
          title="अभी कोई campaign नहीं"
          text="नई listing, price drop या festival offer — सही leads को एक click में भेजें।"
          action={<Button href="/broker/campaigns/new">पहला campaign बनाएँ</Button>}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.data
            .filter((c) => (status === 'ALL' || c.status === status) && c.name.toLowerCase().includes(search.toLowerCase()))
            .map((c) => (
              <Link key={c.id} href={`/broker/campaigns/${c.id}`} className="card p-4 text-left transition hover:border-brand-300">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-semibold break-words" data-no-i18n>
                    {c.name}
                  </p>
                  <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {CHANNEL_LABEL[c.channel]} · {timeAgo(c.createdAt)}
                </p>
                {c.status !== 'DRAFT' && (
                  <p className="mt-3 text-sm">
                    <b>{c.sent}</b>/{c.total} भेजे{c.failed ? ` · ${c.failed} failed` : ''}
                    {c.skipped ? ` · ${c.skipped} skipped` : ''}
                  </p>
                )}
              </Link>
            ))}
        </div>
      )}
    </>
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
      <PageHeader
        title={id ? 'Edit campaign draft' : 'नया campaign'}
        subtitle="Message और recipients चुनकर draft save करें।"
        actions={
          <BackButton variant="secondary" href="/broker/campaigns">
            Back to campaigns
          </BackButton>
        }
      />
      <section className="workspace-editor-panel card space-y-5 p-4 sm:p-4">
        <nav aria-label="Campaign steps" className="flex flex-wrap gap-2">
          {['Audience', 'Message', 'Review'].map((label, index) => (
            <Button key={label} size="sm" variant={step === index ? 'primary' : 'secondary'} onClick={() => setStep(index)}>
              {index + 1}. {label}
            </Button>
          ))}
        </nav>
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
                    Admin approval is required. BrokerIQ reserves your allowance per attempt; it does not set provider prices. Check your WhatsApp account's own
                    spending cap.
                  </p>
                </section>
              )}
              <Field label="Schedule (optional)" hint="Leave empty to send after explicit confirmation. Uses your device timezone.">
                <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
              </Field>
            </>
          )}
          {step === 2 && (
            <div className="space-y-4 rounded-2xl border border-line bg-surface-2 p-4">
              <p className="font-semibold break-words">{f.name || 'Campaign draft'}</p>
              <p className="text-sm">Up to {recipientLimit} recipients</p>
              {wantsWa && (
                <p className="text-sm">
                  WhatsApp budget: {paidBudget || 'Not set'} INR · per attempt: {paidUnit || 'Not set'} INR · Admin approval required
                </p>
              )}
              {!!clientLinkId &&
                (propertyPreview.isError ? (
                  <ApiErrorState error={propertyPreview.error} onRetry={() => propertyPreview.refetch()} />
                ) : (
                  <div className="space-y-2">
                    <h3 className="font-semibold">Selected properties</h3>
                    <p className="text-sm">{propertyPreview.data?.properties.length ?? '…'} properties · reviewed client link</p>
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold text-brand-700">Review selected properties</summary>
                      <div className="mt-2 space-y-3">
                        {propertyPreview.data?.properties.map((p) => (
                          <p key={p.key} className="text-sm whitespace-pre-wrap break-words">
                            {p.caption}
                          </p>
                        ))}
                      </div>
                    </details>
                    <p className="text-xs text-muted">The reviewed link will be included. Current access and expiry are rechecked before sending.</p>
                  </div>
                ))}
              <div className="flex flex-wrap gap-2">
                <Badge>{CHANNEL_LABEL[f.channel]}</Badge>
                <Badge>{scheduledAt ? 'Scheduled' : 'Send after approval'}</Badge>
              </div>
              {preview.isError ? (
                <ApiErrorState error={preview.error} onRetry={() => preview.refetch()} />
              ) : (
                <p className="text-sm">
                  {preview.data?.total ?? '…'} eligible leads · {preview.data?.optedOut ?? 0} opted out
                  {wantsEmail ? ` · ${preview.data?.withEmail ?? 0} with email` : ''}
                </p>
              )}
              {wantsWa && (
                <p className="whitespace-pre-wrap break-words text-sm">
                  {campaignTemplatePreview(tpl?.body, f.params, propertyPreview.data?.url) || f.templateName || 'Select an approved WhatsApp template'}
                </p>
              )}
              {wantsEmail && (
                <div className="whitespace-pre-wrap break-words text-sm">
                  <b>{campaignMessagePreview(f.emailSubject, 'Client', propertyPreview.data?.url)}</b>
                  <p className="mt-2">{campaignMessagePreview(f.emailBody, 'Client', propertyPreview.data?.url)}</p>
                </div>
              )}
              {scheduledAt && <p className="text-sm">{new Date(scheduledAt).toLocaleString()}</p>}
              <p className="text-xs text-muted">
                Save keeps a draft. Sending needs a separate confirmation. STOP/unsubscribe and current firm access are checked before delivery. Email cap: 200
                attempts per firm/day; WhatsApp charges use your own account.
              </p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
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
      </section>
    </div>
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
            {c.status === 'DRAFT' && (
              <div className="space-y-2 rounded-2xl border border-line bg-surface-2 p-4">
                <h2 className="font-semibold">Message preview</h2>
                <p className="font-medium break-words">{c.emailSubject || c.templateName || 'WhatsApp template'}</p>
                <p className="text-sm whitespace-pre-wrap break-words">{c.emailBody || 'Approved template parameters are reviewed in Edit draft.'}</p>
                <p className="text-xs text-muted">Recipients are rechecked when you approve. Saving and editing never sends a message.</p>
              </div>
            )}
            {user?.role === 'BROKER_AGENT' && c.status === 'DRAFT' && (
              <p className="text-sm text-muted">
                Draft saved for Broker Admin approval. Only your currently assigned leads are eligible; saving sends no messages.
              </p>
            )}
            {c.status === 'DRAFT' ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" href={`/broker/campaigns/${id}/edit`}>
                  <Pencil className="size-4" /> Edit draft
                </Button>
                {canApprove && (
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
                {canApprove && c.status === 'PAUSED' && (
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
