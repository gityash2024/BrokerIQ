import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, CheckCheck, Clock3, ImagePlus, Layers3, Plus, Radio, Send, ShieldCheck } from 'lucide-react-native';
import { SOCIAL_NETWORK_LABELS, type SocialBrandView, type SocialPublicationView, type SocialPropertyView, type SocialNetwork } from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { tr } from '@/lib/i18n';
import { BrokerScreen } from '@/launch/screen';
import { Badge as UiBadge, Button, Card, Chip, ErrorView, IconBtn, Input, Loader, Row, Sheet, Txt } from '@/ui';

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
export function SocialPublishing() {
  const { user } = useAuth();
  return <Workspace key={JSON.stringify([user?.id, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function Workspace() {
  const { width, fontScale } = useWindowDimensions();
  const wrapOverview = width < 350 || fontScale > 1.15;
  const { c } = useTheme(),
    owner = useRef(captureAccountContext()).current,
    options = { ownerContext: owner };
  const [tab, setTab] = useState('All posts'),
    [search, setSearch] = useState(''),
    [editor, setEditor] = useState<SocialPublicationView | null | undefined>(),
    [preview, setPreview] = useState<SocialPublicationView | null>(null),
    [connections, setConnections] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    [grant, setGrant] = useState<SocialBrandView | null>(null);
  const connection = useQuery({
      queryKey: ['social-connection', owner.scope, owner.epoch],
      queryFn: () => api<Connection>('/broker/social/connection', options),
    }),
    brands = useQuery({ queryKey: ['social-brands', owner.scope, owner.epoch], queryFn: () => api<Brands>('/broker/social/brands', options) }),
    posts = useQuery({ queryKey: ['social-posts', owner.scope, owner.epoch], queryFn: () => api<SocialPublicationView[]>('/broker/social/posts', options) });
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
  const action = (p: SocialPublicationView, a: string) => {
    const perform = () => void run(() => api(`/broker/social/posts/${p.id}/${a}`, { ...options, method: 'POST', body: { expectedRevision: p.revision } }));
    if (a === 'queue')
      Alert.alert(tr('Publish approved post'), tr('Publish this reviewed revision to the selected social channel?'), [
        { text: tr('Cancel'), style: 'cancel' },
        { text: tr(p.scheduledAt ? 'Schedule post' : 'Publish'), onPress: perform },
      ]);
    else if (a === 'cancel')
      Alert.alert(tr('Cancel this post?'), tr('Provider delivery may already have started.'), [
        { text: tr('Keep post'), style: 'cancel' },
        { text: tr('Cancel post'), onPress: perform },
      ]);
    else perform();
  };
  const rows = (posts.data ?? []).filter(
    (p) =>
      (tab !== 'Needs approval' || p.status === 'REVIEW') &&
      (tab !== 'Drafts' || p.status === 'DRAFT') &&
      (tab !== 'Calendar' || (!!p.scheduledAt && ['APPROVED', 'QUEUED', 'SCHEDULED'].includes(p.status))) &&
      [p.title, p.text, p.brand.name].some((v) => v.toLowerCase().includes(search.toLowerCase())),
  );
  return (
    <BrokerScreen
      title="Social publishing"
      back
      compactHeader
      toolbar={
        <IconBtn
          accessibilityLabel="Create social post"
          disabled={!brands.data?.brands.some((b) => b.enabled && b.networks.length)}
          onPress={() => setEditor(null)}
        >
          <Plus size={21} color={c.brand} />
        </IconBtn>
      }
    >
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 28, gap: 10 }} keyboardShouldPersistTaps="handled">
        <Txt v="caption" color="muted">
          Plan your property posts. Review together, then publish.
        </Txt>
        {error ? <ErrorView error={error} onRetry={() => setError(undefined)} /> : null}
        {posts.error || connection.error || brands.error ? (
          <ErrorView error={posts.error ?? connection.error ?? brands.error} onRetry={() => void reload()} />
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[
            { label: 'Drafts', icon: Layers3, value: posts.data?.filter((p) => p.status === 'DRAFT').length },
            { label: 'Needs approval', icon: ShieldCheck, value: posts.data?.filter((p) => p.status === 'REVIEW').length },
            { label: 'Scheduled', icon: Clock3, value: posts.data?.filter((p) => ['QUEUED', 'SCHEDULED'].includes(p.status)).length },
            { label: 'Published', icon: CheckCheck, value: posts.data?.filter((p) => p.status === 'PUBLISHED').length },
          ].map((m) => (
            <View
              key={m.label}
              style={{
                width: wrapOverview ? '48%' : undefined,
                flex: wrapOverview ? undefined : 1,
                flexShrink: 0,
                minWidth: 0,
                minHeight: 48,
                flexDirection: wrapOverview ? 'row' : 'column',
                alignItems: wrapOverview ? 'center' : undefined,
                paddingHorizontal: 6,
                paddingVertical: 10,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.surface,
                borderRadius: 14,
                gap: 4,
              }}
            >
              <Row style={{ justifyContent: 'space-between', gap: 4 }}>
                <Txt v="h2" style={{ flexShrink: 1 }}>
                  {m.value ?? '—'}
                </Txt>
                <m.icon size={15} color={c.brand} />
              </Row>
              <Txt v="caption" color="muted" style={wrapOverview ? { flex: 1 } : undefined}>
                {m.label}
              </Txt>
            </View>
          ))}
        </View>
        <Card onPress={() => setConnections(true)} style={{ padding: 12 }}>
          <Row style={{ gap: 10 }}>
            <Radio size={20} color={c.brand} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt v="bodyStrong">Your channels</Txt>
              <Txt v="caption" color="muted">
                {connection.data?.selectedOrganization?.name ?? 'Connect with Buffer Free'}
              </Txt>
            </View>
            {!wrapOverview && <Badge tone={connection.data?.connected ? 'success' : 'warning'}>{connection.data?.connected ? 'Connected' : 'Setup'}</Badge>}
          </Row>
          {wrapOverview && <Badge tone={connection.data?.connected ? 'success' : 'warning'}>{connection.data?.connected ? 'Connected' : 'Setup'}</Badge>}
        </Card>
        <View style={{ gap: 8 }}>
          <Input placeholder="Search posts or channels" value={search} onChangeText={setSearch} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {['All posts', 'Needs approval', 'Drafts', 'Calendar'].map((t) => (
              <Pressable
                key={t}
                accessibilityRole="tab"
                accessibilityLabel={tr(t)}
                accessibilityState={{ selected: tab === t }}
                onPress={() => setTab(t)}
                style={{
                  width: wrapOverview ? '48%' : undefined,
                  flex: wrapOverview ? undefined : 1,
                  flexShrink: 0,
                  minWidth: 0,
                  minHeight: 48,
                  paddingHorizontal: 4,
                  paddingVertical: 8,
                  justifyContent: 'center',
                  alignItems: 'center',
                  borderWidth: 1,
                  borderColor: tab === t ? c.brand : c.line,
                  backgroundColor: tab === t ? c.brandSoft : c.surface,
                  borderRadius: 12,
                }}
              >
                <Txt v="caption" color={tab === t ? 'brand' : 'muted'} style={{ textAlign: 'center' }}>
                  {t}
                </Txt>
              </Pressable>
            ))}
          </View>
        </View>
        {tab === 'Calendar' && (
          <Row>
            <CalendarDays size={18} color={c.brand} />
            <Txt v="small" color="muted" style={{ flex: 1 }}>
              Scheduled times use your device timezone.
            </Txt>
          </Row>
        )}
        {posts.isLoading ? (
          <Loader />
        ) : !rows.length ? (
          <Card style={{ padding: 18 }}>
            <View style={{ alignItems: 'center', gap: 10, paddingVertical: 18 }}>
              <Send size={30} color={c.brand} />
              <Txt v="title">{tab === 'Calendar' ? 'Your calendar is clear' : 'Your next property deserves a great post'}</Txt>
              <Txt v="small" color="muted" style={{ textAlign: 'center' }}>
                Connect a channel, choose a public property and prepare your first draft.
              </Txt>
            </View>
          </Card>
        ) : (
          rows.map((p) => (
            <Card key={p.id} style={{ padding: 14, gap: 12 }}>
              <Row style={{ alignItems: 'flex-start', gap: 10 }}>
                <View
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: 12,
                    overflow: 'hidden',
                    backgroundColor: c.brandSoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {p.media[0]?.kind === 'PHOTO' ? (
                    <Image source={{ uri: p.media[0].url }} style={{ width: 54, height: 54 }} contentFit="cover" />
                  ) : (
                    <ImagePlus size={23} color={c.brand} />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Txt v="title" numberOfLines={2}>
                    {p.title}
                  </Txt>
                  <Txt v="caption" color="muted" numberOfLines={2}>
                    {p.brand.name}
                  </Txt>
                </View>
              </Row>
              <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                <Badge
                  tone={
                    p.status === 'PUBLISHED'
                      ? 'success'
                      : ['REVIEW', 'NEEDS_REVIEW'].includes(p.status)
                        ? 'warning'
                        : ['UNCERTAIN', 'FAILED'].includes(p.status)
                          ? 'danger'
                          : 'neutral'
                  }
                >
                  {labels[p.status] ?? p.status}
                </Badge>
                {p.networks.map((n) => (
                  <Badge key={n} tone="brand">
                    {SOCIAL_NETWORK_LABELS[n]}
                  </Badge>
                ))}
              </Row>
              <Txt v="small" color="muted" numberOfLines={3}>
                {p.text || 'Property media post'}
              </Txt>
              {p.scheduledAt && (
                <Txt v="caption" color="muted">
                  {new Date(p.scheduledAt).toLocaleString()}
                </Txt>
              )}
              {p.lastError && (
                <Txt v="small" color="muted">
                  {p.lastError}
                </Txt>
              )}
              <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                <Button size="sm" variant="ghost" title="Preview" onPress={() => setPreview(p)} />
                {p.canEdit && <Button size="sm" variant="secondary" title="Edit draft" onPress={() => setEditor(p)} />}
                {p.status === 'DRAFT' && p.canEdit && <Button size="sm" title="Request approval" disabled={busy} onPress={() => action(p, 'submit')} />}
                {p.status === 'REVIEW' && p.canApprove && <Button size="sm" title="Review & approve" disabled={busy} onPress={() => setPreview(p)} />}
                {p.status === 'APPROVED' && p.canPublish && (
                  <Button size="sm" title={p.scheduledAt ? 'Schedule post' : 'Publish approved post'} disabled={busy} onPress={() => action(p, 'queue')} />
                )}
                {p.canPublish &&
                  ['SCHEDULED', 'UNCERTAIN', 'PUBLISHING', 'DISPATCHING', 'AWAITING_CONFIRMATION', 'PARTIAL', 'CANCEL_UNCERTAIN'].includes(p.status) && (
                    <Button size="sm" variant="secondary" title="Check status" disabled={busy} onPress={() => action(p, 'refresh')} />
                  )}
                {!['PUBLISHED', 'CANCELLED', 'UNCERTAIN', 'DISPATCHING', 'CANCEL_UNCERTAIN'].includes(p.status) && (p.canEdit || p.canPublish) && (
                  <Button size="sm" variant="ghost" title="Cancel" disabled={busy} onPress={() => action(p, 'cancel')} />
                )}
              </Row>
            </Card>
          ))
        )}
        <Row style={{ gap: 10, alignItems: 'flex-start', padding: 4 }}>
          <ShieldCheck size={18} color={c.brand} />
          <Txt v="caption" color="muted" style={{ flex: 1 }}>
            Agents prepare drafts. Admin approval is required unless channel authority has been delegated. Changed property details or permissions require a
            fresh review.
          </Txt>
        </Row>
      </ScrollView>
      <Sheet open={connections} onClose={() => setConnections(false)} title="Your social channels" full fillContent>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
          <Txt v="small" color="muted">
            Buffer Free supports 3 channels and 10 queued posts per channel. Provider quotas apply. No paid upgrades happen automatically.
          </Txt>
          {connection.data?.canManage && (
            <>
              <Button
                title={connection.data.connected ? 'Reconnect account' : 'Connect account'}
                loading={busy}
                onPress={() =>
                  void run(async () => {
                    const r = await api<{ authorizationUrl: string }>('/broker/social/connection/begin', {
                      ...options,
                      method: 'POST',
                      body: { native: true },
                    });
                    assertAccountContext(owner);
                    await WebBrowser.openAuthSessionAsync(r.authorizationUrl, 'brokeriq://social');
                  })
                }
              />
              {connection.data.organizations.map((o) => (
                <Button
                  key={o.id}
                  title={(o.id === connection.data?.selectedOrganization?.id ? '✓ ' : '') + o.name}
                  variant="secondary"
                  onPress={() => void run(() => api('/broker/social/connection/organization', { ...options, method: 'POST', body: { organizationId: o.id } }))}
                />
              ))}
              {connection.data.selectedOrganization && (
                <Button
                  title="Verify channels"
                  variant="secondary"
                  loading={busy}
                  onPress={() => void run(() => api('/broker/social/brands/verify', { ...options, method: 'POST', body: { provider: 'buffer' } }))}
                />
              )}
            </>
          )}
          {brands.data?.brands.map((b) => (
            <Card key={b.id} style={{ padding: 14, gap: 10 }}>
              <Txt v="title">{b.name}</Txt>
              <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                <Badge tone={b.enabled ? 'success' : 'neutral'}>{b.enabled ? 'Available' : 'Disabled'}</Badge>
                {b.networks.map((n) => (
                  <Badge key={n}>{SOCIAL_NETWORK_LABELS[n]}</Badge>
                ))}
              </Row>
              {b.canManage && (
                <Row style={{ flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    title="Team access"
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setConnections(false);
                      setGrant(b);
                    }}
                  />
                  <Button
                    title={b.enabled ? 'Disable' : 'Enable'}
                    size="sm"
                    variant="ghost"
                    onPress={() =>
                      void run(() =>
                        api(`/broker/social/brands/${b.id}`, { ...options, method: 'PUT', body: { enabled: !b.enabled, expectedRevision: b.revision } }),
                      )
                    }
                  />
                </Row>
              )}
            </Card>
          ))}
          {connection.data?.canManage && connection.data.connected && (
            <Button
              title="Disconnect"
              variant="ghost"
              onPress={() =>
                Alert.alert(tr('Disconnect account?'), tr('Pending posts will require review.'), [
                  { text: tr('Cancel'), style: 'cancel' },
                  { text: tr('Disconnect'), onPress: () => void run(() => api('/broker/social/connection', { ...options, method: 'DELETE' })) },
                ])
              }
            />
          )}
        </ScrollView>
      </Sheet>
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
      <Sheet open={!!preview} onClose={() => setPreview(null)} title="Post preview" full fillContent>
        {preview && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            <Txt v="title">{preview.title}</Txt>
            <Txt v="caption" color="muted">
              {preview.brand.name} · Revision {preview.revision}
            </Txt>
            <Badge tone="brand">{labels[preview.status] ?? preview.status}</Badge>
            {preview.media.map((m) =>
              m.kind === 'PHOTO' ? (
                <Image key={m.id} source={{ uri: m.url }} style={{ width: '100%', height: 220, borderRadius: 14 }} contentFit="contain" />
              ) : (
                <SocialVideo key={m.id} url={m.url} />
              ),
            )}
            <Txt style={{ lineHeight: 25 }}>{preview.text}</Txt>
            <Txt v="caption" color="muted">
              Preview only. Social networks may display media differently.
            </Txt>
            {preview.status === 'REVIEW' && preview.canApprove && (
              <Button
                title="Approve revision"
                disabled={busy}
                onPress={() => {
                  action(preview, 'approve');
                  setPreview(null);
                }}
              />
            )}
            {preview.providerStatuses.map((p) => (
              <Txt key={p.network} v="caption" color="muted">
                {p.network}: {p.status}
              </Txt>
            ))}
            <Txt v="title">Delivery history</Txt>
            {preview.attempts.length ? (
              preview.attempts.map((a) => (
                <Txt key={a.id} v="caption" color="muted">
                  {a.operation} · {a.state} · {new Date(a.createdAt).toLocaleString()}
                </Txt>
              ))
            ) : (
              <Txt v="caption" color="muted">
                No provider request has been made.
              </Txt>
            )}
          </ScrollView>
        )}
      </Sheet>
      {grant && (
        <GrantEditor
          owner={owner}
          brand={grant}
          onClose={() => setGrant(null)}
          onSaved={async () => {
            setGrant(null);
            await reload();
          }}
        />
      )}
    </BrokerScreen>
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
  const { c } = useTheme(),
    options = { ownerContext: owner };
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
  const mutationId = useRef(Crypto.randomUUID()).current;
  const [propertySearch, setPropertySearch] = useState('');
  const propertyQuery = useDebounced(propertySearch, 250);
  const properties = useQuery({
      queryKey: ['social-properties', owner.scope, owner.epoch, propertyQuery],
      queryFn: () => api<{ id: string; title: string; propertyCode: string }[]>('/broker/social/properties?q=' + encodeURIComponent(propertyQuery), options),
    }),
    source = useQuery({
      queryKey: ['social-property', owner.scope, owner.epoch, listingId],
      queryFn: () => api<SocialPropertyView>(`/broker/social/properties/${listingId}`, options),
      enabled: !!listingId,
    });
  const save = async () => {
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
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={initial ? 'Edit social draft' : 'Create social post'}
      full
      fillContent
      footer={
        <Row style={{ gap: 10, paddingHorizontal: 14 }}>
          <Button style={{ flex: 1 }} title="Cancel" variant="secondary" onPress={onClose} />
          <Button
            style={{ flex: 1 }}
            title="Save draft"
            loading={busy}
            disabled={!brandId || !listingId || !title.trim() || !networks.length}
            onPress={() => void save()}
          />
        </Row>
      }
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 15 }}>
        {error ? <ErrorView error={error} /> : null}
        {source.error ? <ErrorView error={source.error} /> : null}
        <Txt v="small" color="muted">
          Choose a channel
        </Txt>
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {brands
            .filter((b) => b.enabled)
            .map((b) => (
              <Chip
                key={b.id}
                label={b.name}
                active={brandId === b.id}
                onPress={() => {
                  setBrandId(b.id);
                  setNetworks([]);
                }}
              />
            ))}
        </Row>
        <Txt v="small" color="muted">
          Publish to
        </Txt>
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {brands
            .find((b) => b.id === brandId)
            ?.networks.map((n) => (
              <Chip
                key={n}
                label={SOCIAL_NETWORK_LABELS[n]}
                active={networks.includes(n)}
                onPress={() => setNetworks((v) => (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]))}
              />
            ))}
        </Row>
        <Input placeholder="Search public properties" value={propertySearch} onChangeText={setPropertySearch} />
        <Txt v="small" color="muted">
          Choose a public property
        </Txt>
        {properties.isLoading ? (
          <Loader />
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {properties.data?.map((p) => (
              <Chip
                key={p.id}
                label={p.propertyCode + ' · ' + p.title}
                active={listingId === p.id}
                onPress={() => {
                  setListingId(p.id);
                  setMediaIds([]);
                }}
              />
            ))}
          </ScrollView>
        )}
        <Input label="Internal post title" value={title} onChangeText={setTitle} maxLength={120} />
        <Input
          label="Caption"
          multiline
          numberOfLines={5}
          value={text}
          onChangeText={setText}
          maxLength={10000}
          style={{ minHeight: 128, textAlignVertical: 'top' }}
        />
        {source.data && (
          <>
            <Button
              size="sm"
              variant="secondary"
              title="Use public property details"
              onPress={() => {
                setText(source.data!.caption);
                if (!title) setTitle(source.data!.title);
              }}
            />
            <Txt v="small" color="muted">
              Choose up to 10 photos or one video for supported channels.
            </Txt>
            <Row style={{ flexWrap: 'wrap', gap: 10 }}>
              {source.data.media.map((m) => (
                <Pressable
                  key={m.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: mediaIds.includes(m.id) }}
                  accessibilityLabel={m.kind === 'PHOTO' ? 'Select property photo' : 'Select property video'}
                  onPress={() => setMediaIds((v) => (v.includes(m.id) ? v.filter((x) => x !== m.id) : [...v, m.id]))}
                  style={{
                    width: 82,
                    height: 82,
                    borderRadius: 12,
                    overflow: 'hidden',
                    borderWidth: 2,
                    borderColor: mediaIds.includes(m.id) ? c.brand : c.line,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {m.kind === 'PHOTO' ? <Image source={{ uri: m.url }} style={{ width: 78, height: 78 }} contentFit="cover" /> : <Txt v="caption">Video</Txt>}
                </Pressable>
              ))}
            </Row>
          </>
        )}
        <Input
          label="Schedule (optional)"
          dateMode="datetime-local"
          value={schedule}
          onChangeText={setSchedule}
          hint="Leave empty to publish after approval. Uses your device timezone."
        />
        <Card style={{ padding: 14, gap: 8 }}>
          <Txt v="caption" color="muted">
            Caption preview
          </Txt>
          <Txt v="small">{text || 'Your reviewed caption will appear here.'}</Txt>
        </Card>
        <Txt v="caption" color="muted">
          Internal tenant preferences and grade are not inserted. Review your caption and media before submitting.
        </Txt>
      </ScrollView>
    </Sheet>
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
    queryKey: ['social-grants', owner.scope, owner.epoch, brand.id],
    queryFn: () =>
      api<{
        members: { id: string; name: string; role: string }[];
        grants: { userId: string; canApprove: boolean; canPublish: boolean; enabled: boolean; networks: SocialNetwork[] }[];
      }>(`/broker/social/brands/${brand.id}/grants`, { ownerContext: owner }),
  });
  return (
    <Sheet
      open
      onClose={onClose}
      title="Channel team access"
      full
      fillContent
      footer={
        <Button
          title="Save access"
          loading={busy}
          disabled={!userId || !networks.length}
          style={{ marginHorizontal: 16 }}
          onPress={async () => {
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
        />
      }
    >
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <Txt v="small" color="muted">
          {brand.name}. Changing access requires existing approvals to be reviewed again.
        </Txt>
        {error ? <ErrorView error={error} /> : null}
        {q.error ? <ErrorView error={q.error} /> : null}
        <Txt v="title">Team member</Txt>
        {q.data?.members.map((m) => (
          <Button
            key={m.id}
            title={m.name + ' · ' + m.role}
            variant={userId === m.id ? 'primary' : 'secondary'}
            onPress={() => {
              setUserId(m.id);
              const g = q.data?.grants.find((g) => g.userId === m.id);
              setApprove(g?.canApprove ?? false);
              setPublish(g?.canPublish ?? false);
              setEnabled(g?.enabled ?? true);
              setNetworks(g?.networks ?? brand.networks);
            }}
          />
        ))}
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {brand.networks.map((n) => (
            <Chip
              key={n}
              label={SOCIAL_NETWORK_LABELS[n]}
              active={networks.includes(n)}
              onPress={() => setNetworks((v) => (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]))}
            />
          ))}
        </Row>
        <Chip label="Channel access enabled" active={enabled} onPress={() => setEnabled((v) => !v)} />
        <Chip label="Can approve this channel" active={approve} onPress={() => setApprove((v) => !v)} />
        <Chip label="Can publish approved posts" active={publish} onPress={() => setPublish((v) => !v)} />
      </ScrollView>
    </Sheet>
  );
}

function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: string }) {
  const { c } = useTheme();
  const colors: Record<string, string> = { neutral: c.muted, brand: c.brand, success: c.success, warning: c.warning, danger: c.danger };
  return <UiBadge label={String(children)} color={colors[tone] ?? c.muted} />;
}

function SocialVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url);
  return <VideoView player={player} nativeControls style={{ width: '100%', height: 220, borderRadius: 14 }} />;
}
