import { FilterDensityContext } from '@/lib/filter-density';
import { goBack } from '@/lib/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Alert, View, ScrollView as NativeScrollView } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ban, Megaphone, Plus, Send, Pause, Play, Pencil } from 'lucide-react-native';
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
import { BrokerScreen } from '@/launch/screen';
import { tr } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, Chip, Empty, ErrorView, IconBtn, Input, Loader, Row, Segmented, Sheet, Txt } from '@/ui';

const TONE: Record<string, string> = { DRAFT: '#64748B', PAUSED: '#64748B', SCHEDULED: '#F59E0B', RUNNING: '#F59E0B', DONE: '#10B981', CANCELLED: '#94A3B8' };
const CHANNEL: Record<string, string> = { WHATSAPP: 'WhatsApp', EMAIL: 'Email', BOTH: 'WhatsApp + Email' };

/** WhatsApp / email broadcasts to the firm's own leads (from the firm's own WhatsApp number). */
export function Campaigns() {
  const { user } = useAuth();
  return <ScopedCampaignList key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function ScopedCampaignList() {
  const owner = useRef(captureAccountContext()).current;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const { c } = useTheme();
  const list = useQuery({
    queryKey: ['campaigns', owner.scope, owner.epoch],
    queryFn: () => api<any[]>('/broker/campaigns', { ownerContext: owner }),
    refetchInterval: (q) => ((q.state.data as any[] | undefined)?.some((x) => x.status === 'RUNNING') ? 5000 : false),
  });
  return (
    <BrokerScreen
      title="Campaigns"
      back
      compactHeader
      toolbar={
        <IconBtn accessibilityLabel="New campaign" onPress={() => router.push('/campaigns/new')}>
          <Plus size={20} color={c.brand} />
        </IconBtn>
      }
    >
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 28, gap: 10 }}>
        <Input placeholder="Search recent campaigns" value={search} onChangeText={setSearch} />
        <NativeScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
          {['ALL', 'DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'DONE', 'CANCELLED'].map((value) => (
            <Chip key={value} label={value} active={status === value} style={{ minHeight: 44, paddingVertical: 6 }} onPress={() => setStatus(value)} />
          ))}
        </NativeScrollView>
        {list.isError ? (
          <ErrorView error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data ? (
          <Loader />
        ) : !list.data.length ? (
          <Empty
            icon={<Megaphone size={26} color={c.brand} />}
            title="अभी कोई campaign नहीं"
            text="नई listing या offer — सही leads को एक tap में भेजें। STOP लिखने वाले leads अपने-आप हट जाते हैं।"
            action={<Button title="पहला campaign बनाएँ" onPress={() => router.push('/campaigns/new')} />}
          />
        ) : (
          list.data
            .filter((x) => (status === 'ALL' || x.status === status) && x.name.toLowerCase().includes(search.toLowerCase()))
            .map((x) => (
              <Card
                key={x.id}
                style={{ padding: 14, gap: 4, marginTop: 10 }}
                onPress={() => router.push({ pathname: '/campaigns/[id]', params: { id: x.id } })}
              >
                <Row style={{ justifyContent: 'space-between' }}>
                  <Txt v="bodyStrong" style={{ flex: 1 }}>
                    {x.name}
                  </Txt>
                  <Badge label={x.status} color={TONE[x.status]} />
                </Row>
                <Txt
                  v="caption"
                  color="muted"
                >{`${CHANNEL[x.channel]} · ${timeAgo(x.createdAt)}${x.status !== 'DRAFT' ? ` · ${x.sent}/${x.total} भेजे` : ''}`}</Txt>
              </Card>
            ))
        )}
      </ScrollView>
    </BrokerScreen>
  );
}

function toggle<T>(arr: T[] | undefined, v: T) {
  const a = arr ?? [];
  return a.includes(v) ? a.filter((x) => x !== v) : [...a, v];
}
const num = (v: string) => (v.replace(/\D/g, '') ? Number(v.replace(/\D/g, '')) : null);

/** Who gets the campaign: stage, temperature, source, BHK, locality, tags, budget, recent activity. */
function SegmentFilters({ seg, onChange }: { seg: CampaignSegment; onChange: (s: CampaignSegment) => void }) {
  const [locQ, setLocQ] = useState('');
  const [tag, setTag] = useState('');
  const locs = useQuery({ queryKey: ['localities-all'], queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }), staleTime: 600_000 });
  const picked = (locs.data ?? []).filter((l) => seg.localityIds?.includes(l.id));
  const shown = locQ ? (locs.data ?? []).filter((l) => l.name.toLowerCase().includes(locQ.toLowerCase()) && !seg.localityIds?.includes(l.id)).slice(0, 12) : [];
  const label = (t: string) => (
    <Txt v="caption" color="muted" style={{ marginTop: 6 }}>
      {t}
    </Txt>
  );
  return (
    <FilterDensityContext.Provider value={true}>
      <View style={{ gap: 8 }}>
        {label('Stage')}
        <Row wrap>
          {LEAD_STAGES.map((s) => (
            <Chip key={s} label={LEAD_STAGE_LABELS[s]} active={!!seg.stages?.includes(s)} onPress={() => onChange({ ...seg, stages: toggle(seg.stages, s) })} />
          ))}
        </Row>
        {label('Temperature')}
        <Row wrap>
          {(['HOT', 'WARM', 'COLD'] as const).map((t) => (
            <Chip
              key={t}
              label={t === 'HOT' ? '🔥 Hot' : t === 'WARM' ? 'Warm' : 'Cold'}
              active={!!seg.temperatures?.includes(t)}
              onPress={() => onChange({ ...seg, temperatures: toggle(seg.temperatures, t) })}
            />
          ))}
        </Row>
        {label('Source')}
        <Row wrap>
          {LEAD_SOURCES.map((s) => (
            <Chip
              key={s}
              label={LEAD_SOURCE_LABELS[s]}
              active={!!seg.sources?.includes(s)}
              onPress={() => onChange({ ...seg, sources: toggle(seg.sources, s) })}
            />
          ))}
        </Row>
        {label('BHK')}
        <Row wrap>
          {[1, 2, 3, 4].map((b) => (
            <Chip key={b} label={`${b} BHK`} active={!!seg.bedrooms?.includes(b)} onPress={() => onChange({ ...seg, bedrooms: toggle(seg.bedrooms, b) })} />
          ))}
        </Row>
        {label('Locality (requirement)')}
        <Row wrap>
          {picked.map((l) => (
            <Chip key={l.id} label={`${l.name} ✕`} active onPress={() => onChange({ ...seg, localityIds: toggle(seg.localityIds, l.id) })} />
          ))}
        </Row>
        <Input placeholder="Locality खोजें…" value={locQ} onChangeText={setLocQ} />
        {shown.length > 0 && (
          <Row wrap>
            {shown.map((l) => (
              <Chip key={l.id} label={l.name} onPress={() => (onChange({ ...seg, localityIds: toggle(seg.localityIds, l.id) }), setLocQ(''))} />
            ))}
          </Row>
        )}
        {label('Tags')}
        <Row wrap>
          {(seg.tags ?? []).map((t) => (
            <Chip key={t} label={`${t} ✕`} active onPress={() => onChange({ ...seg, tags: toggle(seg.tags, t) })} />
          ))}
        </Row>
        <Input
          placeholder="Tag लिखकर done दबाएँ"
          value={tag}
          onChangeText={setTag}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (tag.trim()) onChange({ ...seg, tags: [...new Set([...(seg.tags ?? []), tag.trim()])] });
            setTag('');
          }}
        />
        {label('Budget (₹/month)')}
        <Row>
          <Input
            budget
            placeholder="Min"
            keyboardType="number-pad"
            value={seg.minBudget != null ? String(seg.minBudget) : ''}
            onChangeText={(v) => onChange({ ...seg, minBudget: num(v) })}
            containerStyle={{ flex: 1 }}
          />
          <Input
            budget
            placeholder="Max"
            keyboardType="number-pad"
            value={seg.maxBudget != null ? String(seg.maxBudget) : ''}
            onChangeText={(v) => onChange({ ...seg, maxBudget: num(v) })}
            containerStyle={{ flex: 1 }}
          />
        </Row>
        {label('पिछले कितने दिनों में active')}
        <Row wrap>
          {[null, 7, 30, 90].map((d) => (
            <Chip
              key={String(d)}
              label={d ? `${d} दिन` : 'कोई भी'}
              active={(seg.activeWithinDays ?? null) === d}
              onPress={() => onChange({ ...seg, activeWithinDays: d })}
            />
          ))}
        </Row>
      </View>
    </FilterDensityContext.Provider>
  );
}

export function CampaignEditor() {
  const { user } = useAuth(),
    params = useLocalSearchParams<{ id?: string }>();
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
  const { c } = useTheme();
  const [propertyReviewOpen, setPropertyReviewOpen] = useState(false);
  const owner = useRef(captureAccountContext()).current,
    loaded = useRef(false);
  const [step, setStep] = useState(0),
    [scheduledAt, setScheduledAt] = useState('');
  const [clientLinkId, setClientLinkId] = useState(''),
    [recipientLimit, setRecipientLimit] = useState('5000');
  const [linksOpen, setLinksOpen] = useState(false);
  const links = useQuery({
    queryKey: ['campaign-property-links', owner.scope, owner.epoch],
    queryFn: () => api<InventoryClientLink[]>('/inventory/client-links', { ownerContext: owner }),
    enabled: hasDelegatedAccess(user, 'inventory', 'view'),
  });
  const propertyPreview = useQuery({
    queryKey: ['campaign-property-preview', owner.scope, owner.epoch, clientLinkId],
    queryFn: () => api<CampaignPropertySelection>(`/broker/campaigns/client-links/${clientLinkId}`, { ownerContext: owner }),
    enabled: !!clientLinkId,
  });
  const [params, setParams] = useState<string[]>([]);
  const openedAt = useRef(Date.now()),
    loadedVersion = useRef<string | undefined>(undefined);
  const existing = useQuery({
    queryKey: ['campaign', owner.scope, owner.epoch, id, 'edit'],
    queryFn: () => api<any>(`/broker/campaigns/${id}`, { ownerContext: owner }),
    enabled: !!id,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const [f, setF] = useState({ name: '', channel: 'WHATSAPP', template: '', emailSubject: '', emailBody: '' });
  const [seg, setSeg] = useState<CampaignSegment>({ stages: ['NEW', 'CONTACTED', 'INTERESTED'] });
  useEffect(() => {
    if (!existing.data || existing.isFetching || existing.dataUpdatedAt < openedAt.current || loaded.current) return;
    loaded.current = true;
    const c = existing.data;
    loadedVersion.current = c.updatedAt;
    setF({
      name: c.name,
      channel: c.channel,
      template: c.templateName ? `${c.templateName}|${c.templateLanguage}` : '',
      emailSubject: c.emailSubject ?? '',
      emailBody: c.emailBody ?? '',
    });
    setSeg(c.segment ?? {});
    setParams(c.params ?? []);
    setScheduledAt(campaignScheduleValue(c.scheduledAt));
    setPaidBudget(c.paidBudgetPaise == null ? '' : String(c.paidBudgetPaise / 100));
    setPaidUnit(c.paidUnitPaise == null ? '' : String(c.paidUnitPaise / 100));
    setClientLinkId(c.clientLinkId ?? '');
    setRecipientLimit(String(c.recipientLimit ?? 5000));
  }, [existing.data, existing.isFetching, existing.dataUpdatedAt]);
  const segment = useDebounced(seg, 400);
  const preview = useQuery({
    queryKey: ['campaign-preview', owner.scope, owner.epoch, segment],
    queryFn: () => api<any>('/broker/campaigns/preview', { method: 'POST', body: { segment, campaignId: id }, ownerContext: owner }),
    enabled: true,
  });
  const templates = useQuery({
    queryKey: ['wa-templates', owner.scope, owner.epoch],
    queryFn: () => api<WaTemplate[]>('/whatsapp/templates'),
    enabled: f.channel !== 'EMAIL',
  });
  const approved = (templates.data ?? []).filter((t) => t.status === 'APPROVED');
  const tpl = approved.find((t) => `${t.name}|${t.language}` === f.template);
  let slots = 0,
    templateError = '';
  try {
    slots = campaignTemplateSlots(tpl?.body);
  } catch (e) {
    templateError = (e as Error).message;
  }
  const save = useApiMutation(
    () => {
      const [templateName, templateLanguage] = f.template.split('|');
      return api<any>(id ? `/broker/campaigns/${id}` : '/broker/campaigns', {
        method: id ? 'PATCH' : 'POST',
        ownerContext: owner,
        body: {
          name: f.name,
          channel: f.channel,
          segment: seg,
          templateName: f.channel === 'EMAIL' ? null : templateName || null,
          templateLanguage: f.channel === 'EMAIL' ? null : templateLanguage || null,
          params: params.slice(0, slots),
          scheduledAt: campaignScheduleIso(scheduledAt),
          expectedUpdatedAt: loadedVersion.current,
          paidBudgetPaise: f.channel === 'EMAIL' ? null : campaignMoneyMinor(paidBudget),
          paidUnitPaise: f.channel === 'EMAIL' ? null : campaignMoneyMinor(paidUnit),
          clientLinkId: clientLinkId || null,
          recipientLimit: Number(recipientLimit),
          emailSubject: f.emailSubject,
          emailBody: f.emailBody,
        },
      });
    },
    {
      success: 'Draft बन गया',
      invalidate: [['campaigns']],
      onSuccess: (r) => {
        assertAccountContext(owner);
        router.replace({ pathname: '/campaigns/[id]', params: { id: r.id } });
      },
    },
  );
  if (id && (existing.isError || (existing.data?.status && existing.data.status !== 'DRAFT')))
    return (
      <BrokerScreen title="Campaign" back>
        <ErrorView error={existing.error ?? new Error('Only drafts can be edited')} onRetry={() => existing.refetch()} />
      </BrokerScreen>
    );
  if (id && (!existing.data || !loaded.current))
    return (
      <BrokerScreen title="Campaign" back>
        <Loader />
      </BrokerScreen>
    );
  return (
    <BrokerScreen title={id ? 'Edit campaign draft' : 'नया campaign'} back>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
        <View style={{ gap: 12 }}>
          <Row wrap>
            {['Audience', 'Message', 'Review'].map((label, index) => (
              <Chip key={label} label={`${index + 1}. ${label}`} active={step === index} onPress={() => setStep(index)} />
            ))}
          </Row>
          {step === 0 && (
            <>
              <Input label="नाम" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="जैसे: Sector 65 नई listings" />
              <Segmented
                value={f.channel}
                onChange={(v) => setF({ ...f, channel: v })}
                options={[
                  { value: 'WHATSAPP', label: 'WhatsApp' },
                  { value: 'EMAIL', label: 'Email' },
                  { value: 'BOTH', label: 'दोनों' },
                ]}
              />
              <Card style={{ padding: 12, gap: 10 }}>
                <Txt v="bodyStrong">Properties (optional)</Txt>
                <Txt v="caption" color="muted">
                  Use a reviewed client link. Owner contact, exact unit, grades and tenant suitability stay private.
                </Txt>
                <Button
                  title={clientLinkId ? `${propertyPreview.data?.properties.length ?? '…'} selected properties` : 'Choose a property link'}
                  variant="secondary"
                  onPress={() => {
                    links.refetch();
                    setLinksOpen(true);
                  }}
                />
                <Button title="Create / review client link" variant="ghost" size="sm" onPress={() => router.push('/inventory-client-links')} />
              </Card>
              <Input label="Recipient limit (max5,000)" keyboardType="number-pad" value={recipientLimit} onChangeText={setRecipientLimit} />
              <Txt v="bodyStrong">किन leads को?</Txt>
              <SegmentFilters seg={seg} onChange={setSeg} />
              <Txt v="small">
                {preview.data ? `${preview.data.total} leads${f.channel !== 'WHATSAPP' ? ` · ${preview.data.withEmail} के पास email` : ''}` : '…'}
              </Txt>
            </>
          )}
          {step === 1 && (
            <>
              {f.channel !== 'EMAIL' &&
                (preview.data && !preview.data.whatsappConnected ? (
                  <Txt v="small" color="warning" onPress={() => router.push('/connectors')}>
                    पहले Connectors में अपना WhatsApp Business number जोड़ें →
                  </Txt>
                ) : (
                  <>
                    <Txt v="caption" color="muted">
                      Approved WhatsApp template; use {'{name}'} in a parameter for the lead's name
                    </Txt>
                    <Row wrap>
                      {approved.map((t) => (
                        <Chip
                          key={`${t.name}|${t.language}`}
                          label={`${t.name} (${t.language})`}
                          active={f.template === `${t.name}|${t.language}`}
                          onPress={() => {
                            setF({ ...f, template: `${t.name}|${t.language}` });
                            setParams([]);
                          }}
                        />
                      ))}
                    </Row>
                    {templates.data && !approved.length && (
                      <Txt v="caption" color="muted">
                        कोई approved template नहीं — website पर Inbox → Templates में Sync करें।
                      </Txt>
                    )}
                  </>
                ))}
              {f.channel !== 'EMAIL' && tpl?.body && (
                <Card style={{ padding: 12 }}>
                  <Txt v="small">{tpl.body}</Txt>
                </Card>
              )}
              {f.channel !== 'EMAIL' &&
                Array.from({ length: slots }, (_, index) => (
                  <Input
                    key={index}
                    label={`{{${index + 1}}}`}
                    hint={index === 0 ? '{name} = lead name' : undefined}
                    value={params[index] ?? ''}
                    onChangeText={(value) =>
                      setParams((old) => {
                        const next = [...old];
                        next[index] = value;
                        return next;
                      })
                    }
                  />
                ))}
              {!!templateError && (
                <Txt color="danger" v="small">
                  {templateError}
                </Txt>
              )}
              {f.channel !== 'WHATSAPP' && (
                <>
                  <Input label="Email subject" value={f.emailSubject} onChangeText={(v) => setF({ ...f, emailSubject: v })} />
                  <Input
                    label="Email message ({name} = नाम)"
                    value={f.emailBody}
                    onChangeText={(v) => setF({ ...f, emailBody: v })}
                    multiline
                    style={{ minHeight: 110 }}
                  />
                </>
              )}
              {f.channel !== 'EMAIL' && (
                <Card style={{ padding: 12, gap: 10 }}>
                  <Txt v="bodyStrong">Paid WhatsApp allowance</Txt>
                  <Input label="Campaign budget (₹)" keyboardType="decimal-pad" value={paidBudget} onChangeText={setPaidBudget} />
                  <Input label="Allowance per attempted send (₹)" keyboardType="decimal-pad" value={paidUnit} onChangeText={setPaidUnit} />
                  <Txt v="caption" color="muted">
                    Admin approval is required. BrokerIQ reserves your allowance per attempt; it does not set provider prices. Check your WhatsApp account's own
                    spending cap.
                  </Txt>
                </Card>
              )}
              <Input label="Schedule (optional)" dateMode="datetime-local" value={scheduledAt} onChangeText={setScheduledAt} />
              <Txt v="caption" color="muted">
                Leave empty for immediate sending after approval. Schedule uses your device timezone.
              </Txt>
            </>
          )}
          {step === 2 && (
            <Card style={{ padding: 14, gap: 10 }}>
              <Txt v="bodyStrong">{f.name || 'Campaign draft'}</Txt>
              <Txt v="small">{`Up to ${recipientLimit} recipients`}</Txt>
              {f.channel !== 'EMAIL' && (
                <Txt v="small">{`WhatsApp budget: ${paidBudget || 'Not set'} INR · per attempt: ${paidUnit || 'Not set'} INR · Admin approval required`}</Txt>
              )}
              {!!clientLinkId &&
                (propertyPreview.isError ? (
                  <ErrorView error={propertyPreview.error} onRetry={() => propertyPreview.refetch()} />
                ) : (
                  <View style={{ gap: 6 }}>
                    <Txt v="bodyStrong">Selected properties</Txt>
                    <Txt v="small">{`${propertyPreview.data?.properties.length ?? '…'} properties · reviewed client link`}</Txt>
                    <Button title="Review selected properties" variant="ghost" size="sm" onPress={() => setPropertyReviewOpen(true)} />
                    <Txt v="caption" color="muted">
                      The reviewed link will be included. Current access and expiry are rechecked before sending.
                    </Txt>
                  </View>
                ))}
              <Row wrap>
                <Badge label={CHANNEL[f.channel]} />
                <Badge label={scheduledAt ? 'Scheduled' : 'Send after approval'} />
              </Row>
              {preview.isError ? (
                <ErrorView error={preview.error} onRetry={() => preview.refetch()} />
              ) : (
                <Txt v="small">{`${preview.data?.total ?? '…'} eligible leads · ${preview.data?.optedOut ?? 0} opted out`}</Txt>
              )}
              {f.channel !== 'EMAIL' && <Txt v="small">{campaignTemplatePreview(tpl?.body, params, propertyPreview.data?.url) || f.template}</Txt>}
              {f.channel !== 'WHATSAPP' && (
                <>
                  <Txt v="bodyStrong">{campaignMessagePreview(f.emailSubject, 'Client', propertyPreview.data?.url)}</Txt>
                  <Txt v="small">{campaignMessagePreview(f.emailBody, 'Client', propertyPreview.data?.url)}</Txt>
                </>
              )}
              {!!scheduledAt && <Txt v="small">{new Date(scheduledAt).toLocaleString()}</Txt>}
              <Txt v="caption" color="muted">
                Save keeps a draft. Sending requires separate confirmation. STOP, unsubscribe and current firm access are checked before delivery. Email cap:
                200 attempts per firm/day. WhatsApp charges use your own account.
              </Txt>
            </Card>
          )}
        </View>
      </ScrollView>
      <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.surface }}>
        <Row>
          {step > 0 && <Button title="Back" variant="secondary" onPress={() => setStep(step - 1)} style={{ flex: 1 }} />}
          {step < 2 ? (
            <Button title="Continue" onPress={() => setStep(step + 1)} style={{ flex: 1 }} />
          ) : (
            <Button
              title="Save draft"
              style={{ flex: 1 }}
              loading={save.isPending}
              disabled={
                f.name.trim().length < 2 ||
                !!templateError ||
                Number(recipientLimit) < 1 ||
                Number(recipientLimit) > 5000 ||
                (!!clientLinkId && !propertyPreview.data)
              }
              onPress={() => save.mutate(undefined)}
            />
          )}
        </Row>
      </View>
      <Sheet open={propertyReviewOpen} onClose={() => setPropertyReviewOpen(false)} title="Selected property preview">
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 12 }}>
          {propertyPreview.data?.properties.map((p) => (
            <Txt key={p.key} v="small">
              {p.caption}
            </Txt>
          ))}
        </ScrollView>
      </Sheet>
      <Sheet open={linksOpen} onClose={() => setLinksOpen(false)} title="Property client links">
        <ScrollView style={{ maxHeight: 420 }}>
          <Button
            title="No property attachment"
            variant="ghost"
            onPress={() => {
              setClientLinkId('');
              setLinksOpen(false);
            }}
          />
          {links.isError ? (
            <ErrorView error={links.error} onRetry={() => links.refetch()} />
          ) : (
            links.data
              ?.filter((link) => !link.revokedAt && new Date(link.expiresAt) > new Date())
              .map((link) => (
                <Button
                  key={link.id}
                  variant="secondary"
                  title={`${link.propertyCount} properties · ${new Date(link.expiresAt).toLocaleDateString()}`}
                  onPress={() => {
                    setClientLinkId(link.id);
                    setLinksOpen(false);
                  }}
                />
              ))
          )}
        </ScrollView>
      </Sheet>
    </BrokerScreen>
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
  const { id } = useLocalSearchParams<{ id: string }>();
  const onClose = () => goBack('/campaigns');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['campaign', id, page, owner.scope, owner.epoch],
    queryFn: () => api<any>(`/broker/campaigns/${id}?page=${page}`, { ownerContext: owner }),
    enabled: !!id,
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
      success: 'Campaign शुरू',
      invalidate: [['campaigns'], ['campaign', id]],
    },
  );
  const cancel = useApiMutation(() => api(`/broker/campaigns/${id}/cancel`, { method: 'POST', ownerContext: owner }), {
    success: 'रोक दिया',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const remove = useApiMutation(() => api(`/broker/campaigns/${id}`, { method: 'DELETE', ownerContext: owner }), {
    success: 'Draft हटाया',
    invalidate: [['campaigns']],
    onSuccess: onClose,
  });
  const pause = useApiMutation(() => api(`/broker/campaigns/${id}/pause`, { method: 'POST', ownerContext: owner }), {
    success: 'Paused',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const resume = useApiMutation(() => api(`/broker/campaigns/${id}/resume`, { method: 'POST', ownerContext: owner }), {
    success: 'Resumed',
    invalidate: [['campaigns'], ['campaign', id]],
  });
  const x = q.data;
  return (
    <BrokerScreen title={x?.name ?? 'Campaign'} back>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        {q.isError ? (
          <ErrorView error={q.error} onRetry={() => q.refetch()} />
        ) : !x ? (
          <Loader />
        ) : (
          <View style={{ gap: 12 }}>
            <Row>
              <Badge label={x.status} color={TONE[x.status]} />
              <Txt v="caption" color="muted">
                {CHANNEL[x.channel]}
              </Txt>
            </Row>
            {x.channel !== 'EMAIL' && (
              <Card style={{ padding: 12, gap: 6 }}>
                <Txt v="bodyStrong">Paid WhatsApp allowance</Txt>
                <Txt v="small">{`Budget ${campaignMoneyLabel(x.paidBudgetPaise)} · per attempt ${campaignMoneyLabel(x.paidUnitPaise)}`}</Txt>
                <Txt
                  v="caption"
                  color="muted"
                >{`Reserved ${campaignMoneyLabel(x.paidReservedPaise ?? 0)}. Provider prices and account spending caps remain separate.`}</Txt>
              </Card>
            )}
            {x.pauseReason && (
              <Txt v="small" color="muted">
                {x.pauseReason}
              </Txt>
            )}
            {x.scheduledAt && <Txt v="small" color="muted">{`Scheduled: ${new Date(x.scheduledAt).toLocaleString()}`}</Txt>}
            {x.status === 'DRAFT' && (
              <Card style={{ padding: 14, gap: 8 }}>
                <Txt v="bodyStrong">Message preview</Txt>
                <Txt v="small">{x.emailSubject || x.templateName || 'WhatsApp template'}</Txt>
                <Txt v="small">{x.emailBody || 'Approved template parameters are reviewed in Edit draft.'}</Txt>
                <Txt v="caption" color="muted">
                  Recipients are rechecked when you approve. Save/edit never sends a message.
                </Txt>
              </Card>
            )}
            {user?.role === 'BROKER_AGENT' && x.status === 'DRAFT' && (
              <Txt v="small" color="muted">
                Draft saved for Broker Admin approval. Only your currently assigned leads are eligible; no messages are sent by saving.
              </Txt>
            )}
            {x.status === 'DRAFT' ? (
              <>
                <Button
                  title="Edit draft"
                  variant="secondary"
                  icon={<Pencil size={16} />}
                  onPress={() => router.push({ pathname: '/campaigns/[id]/edit', params: { id } })}
                />
                {canApprove && (
                  <Button
                    title={x.scheduledAt && new Date(x.scheduledAt) > new Date() ? 'Approve schedule' : 'अभी भेजें'}
                    full
                    icon={<Send size={16} color="#fff" />}
                    loading={start.isPending}
                    onPress={() =>
                      Alert.alert(
                        tr('अभी भेजें?'),
                        tr('भेजने के बाद रोक सकते हैं, वापस नहीं ले सकते।') +
                          (x.channel !== 'EMAIL'
                            ? `\nApprove WhatsApp budget ${campaignMoneyLabel(x.paidBudgetPaise)}, allowance ${campaignMoneyLabel(x.paidUnitPaise)} per attempted send. Provider charges remain separate; check its account spending cap.`
                            : ''),
                        [
                          { text: tr('Cancel'), style: 'cancel' },
                          { text: tr('भेजें'), onPress: () => start.mutate(undefined) },
                        ],
                      )
                    }
                  />
                )}
                <Button title="Draft हटाएँ" variant="ghost" full loading={remove.isPending} onPress={() => remove.mutate(undefined)} />
              </>
            ) : (
              <>
                <Txt v="h3">{`${x.sent} / ${x.total} भेजे`}</Txt>
                <Txt v="small" color="muted">{`${x.failed} failed · ${x.skipped} skipped`}</Txt>
                {canApprove && x.status === 'PAUSED' && (
                  <Button
                    title="Resume"
                    icon={<Play size={16} />}
                    loading={resume.isPending}
                    onPress={() =>
                      Alert.alert('Resume pending recipients?', 'Already sent messages will not be sent again.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Resume', onPress: () => resume.mutate(undefined) },
                      ])
                    }
                  />
                )}
                {canApprove && ['RUNNING', 'SCHEDULED'].includes(x.status) && (
                  <Button title="Pause" variant="secondary" icon={<Pause size={16} />} loading={pause.isPending} onPress={() => pause.mutate(undefined)} />
                )}
                {canApprove && ['RUNNING', 'SCHEDULED', 'PAUSED'].includes(x.status) && (
                  <Button
                    title="बाकी रोकें"
                    variant="danger"
                    icon={<Ban size={16} color="#fff" />}
                    loading={cancel.isPending}
                    onPress={() => cancel.mutate(undefined)}
                  />
                )}
                <Txt v="caption" color="muted">
                  In-flight delivery may finish after Pause/Cancel. REVIEW means inspect provider receipts before a manual follow-up.
                </Txt>
                {x.recipients.items.slice(0, 50).map((r: any) => (
                  <Row key={r.id} style={{ justifyContent: 'space-between' }}>
                    <Txt v="small" style={{ flex: 1 }}>
                      {r.name}
                    </Txt>
                    {!!r.error && (
                      <Txt v="caption" color="muted" style={{ flex: 1 }}>
                        {r.error}
                      </Txt>
                    )}
                    <Badge label={r.status} color={r.status === 'SENT' ? '#10B981' : r.status === 'FAILED' ? '#EF4444' : '#94A3B8'} />
                  </Row>
                ))}
                {x.recipients.totalPages > 1 && (
                  <Row>
                    <Button title="Previous" size="sm" variant="secondary" disabled={page <= 1} onPress={() => setPage(page - 1)} />
                    <Txt v="small">{`${page} / ${x.recipients.totalPages}`}</Txt>
                    <Button title="Next" size="sm" variant="secondary" disabled={page >= x.recipients.totalPages} onPress={() => setPage(page + 1)} />
                  </Row>
                )}
              </>
            )}
          </View>
        )}
      </ScrollView>
    </BrokerScreen>
  );
}
