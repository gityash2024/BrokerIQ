import { useRef, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Clock3,
  Clapperboard,
  FileText,
  Images,
  Layers3,
  Maximize2,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react-native';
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
const feedTabs = [
  { key: 'All posts', label: 'Posts', icon: Layers3 },
  { key: 'Needs approval', label: 'Review', icon: ShieldCheck },
  { key: 'Drafts', label: 'Drafts', icon: FileText },
  { key: 'Calendar', label: 'Calendar', icon: CalendarDays },
] as const;

function statusTone(status: string) {
  if (status === 'PUBLISHED') return 'success';
  if (['REVIEW', 'NEEDS_REVIEW'].includes(status)) return 'warning';
  if (['UNCERTAIN', 'FAILED'].includes(status)) return 'danger';
  if (['APPROVED', 'QUEUED', 'SCHEDULED'].includes(status)) return 'brand';
  return 'neutral';
}

export function SocialPublishing() {
  const { user } = useAuth();
  return <Workspace key={JSON.stringify([user?.id, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function Workspace() {
  const { width, fontScale } = useWindowDimensions();
  const wrapTabs = width / Math.max(1, fontScale) < 300;
  const { c } = useTheme(),
    owner = useRef(captureAccountContext()).current,
    options = { ownerContext: owner };
  const [tab, setTab] = useState<(typeof feedTabs)[number]['key']>('All posts'),
    [search, setSearch] = useState(''),
    [searchOpen, setSearchOpen] = useState(false),
    [postMenuId, setPostMenuId] = useState<string | null>(null),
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
  const publications = posts.data ?? [];
  const postMenu = publications.find((post) => post.id === postMenuId);
  const canCreate = !!brands.data?.brands.some((brand) => brand.enabled && brand.networks.length);
  const query = search.trim().toLowerCase();
  const reviewCount = publications.filter((post) => post.status === 'REVIEW').length;
  const draftCount = publications.filter((post) => post.status === 'DRAFT').length;
  const scheduledCount = publications.filter((post) => ['QUEUED', 'SCHEDULED'].includes(post.status)).length;

  const rows = publications.filter(
    (p) =>
      (tab !== 'Needs approval' || p.status === 'REVIEW') &&
      (tab !== 'Drafts' || p.status === 'DRAFT') &&
      (tab !== 'Calendar' || (!!p.scheduledAt && ['APPROVED', 'QUEUED', 'SCHEDULED'].includes(p.status))) &&
      [p.title, p.text, p.brand.name, ...p.networks.map((network) => SOCIAL_NETWORK_LABELS[network])].some((value) => value.toLowerCase().includes(query)),
  );
  const canCancel = (post: SocialPublicationView) =>
    !['PUBLISHED', 'CANCELLED', 'UNCERTAIN', 'DISPATCHING', 'CANCEL_UNCERTAIN'].includes(post.status) && (post.canEdit || post.canPublish);

  return (
    <BrokerScreen
      title="Social publishing"
      back
      compactHeader
      toolbar={
        <IconBtn
          accessibilityLabel={searchOpen ? 'Close search' : 'Search posts'}
          onPress={() => {
            setSearchOpen(!searchOpen);
            if (searchOpen) setSearch('');
          }}
        >
          {searchOpen ? <X size={20} color={c.fg} /> : <Search size={20} color={c.fg} />}
        </IconBtn>
      }
    >
      <FlatList
        data={rows}
        keyExtractor={(post) => post.id}
        initialNumToRender={3}
        windowSize={5}
        contentContainerStyle={{ padding: 14, paddingBottom: 88 }}
        keyboardShouldPersistTaps="handled"
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        ListHeaderComponentStyle={{ marginBottom: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {searchOpen && (
              <Input
                autoFocus
                placeholder="Search posts or channels"
                value={search}
                onChangeText={setSearch}
                returnKeyType="search"
                icon={<Search size={17} color={c.muted} />}
              />
            )}
            {!searchOpen && (
              <>
                {canCreate && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={tr('Create social post')}
                    onPress={() => setEditor(null)}
                    style={({ pressed }) => ({ borderRadius: 20, overflow: 'hidden', opacity: pressed ? 0.88 : 1 })}
                  >
                    <LinearGradient
                      colors={['#27134F', '#5931A7', '#713AC3']}
                      start={{ x: 0, y: 0.2 }}
                      end={{ x: 1, y: 1 }}
                      style={{ minHeight: 76, padding: 12, justifyContent: 'center' }}
                    >
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          right: -24,
                          top: -54,
                          width: 152,
                          height: 152,
                          borderRadius: 76,
                          borderWidth: 22,
                          borderColor: '#FFFFFF13',
                        }}
                      />
                      <Row style={{ gap: 12 }}>
                        <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF25' }}>
                          <Plus size={23} color="#fff" />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Txt v="title" color="white">
                            Create a post
                          </Txt>
                          <Txt v="caption" color="#EAE0FF">
                            Start with a property listing
                          </Txt>
                        </View>
                        <ArrowUpRight size={20} color="#fff" />
                      </Row>
                    </LinearGradient>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setConnections(true)}
                  style={({ pressed }) => ({
                    minHeight: 48,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 9,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 14,
                    backgroundColor: pressed ? c.surface2 : c.surface,
                    borderWidth: 1,
                    borderColor: c.line,
                  })}
                >
                  <Radio size={18} color={c.brand} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt v="bodyStrong">Your channels</Txt>
                    <Txt v="caption" color="muted" numberOfLines={1}>
                      {connection.data?.selectedOrganization?.name ?? 'Connect with Buffer Free'}
                    </Txt>
                  </View>
                  {connection.data && (
                    <Txt v="caption" color={connection.data.connected ? 'success' : 'brand'} style={{ flexShrink: 1, textAlign: 'right' }}>
                      {connection.data.connected ? 'Connected' : 'Setup'}
                    </Txt>
                  )}
                  <ChevronRight size={16} color={c.muted} />
                </Pressable>
              </>
            )}
            {error ? <ErrorView error={error} onRetry={() => setError(undefined)} /> : null}
            {posts.error || connection.error || brands.error ? (
              <ErrorView error={posts.error ?? connection.error ?? brands.error} onRetry={() => void reload()} />
            ) : null}
            <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderColor: c.line }}>
              {feedTabs.map(({ key, label, icon: Icon }) => {
                const selected = tab === key;
                const count = key === 'Needs approval' ? reviewCount : key === 'Drafts' ? draftCount : key === 'Calendar' ? scheduledCount : 0;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityLabel={tr(key)}
                    accessibilityValue={
                      key === 'All posts'
                        ? { text: `${publications.filter((post) => post.status === 'PUBLISHED').length} ${tr('Published')}` }
                        : count
                          ? { text: String(count) }
                          : undefined
                    }
                    accessibilityState={{ selected }}
                    onPress={() => setTab(key)}
                    style={({ pressed }) => ({
                      width: wrapTabs ? '50%' : '25%',
                      minHeight: 52,
                      paddingHorizontal: 3,
                      paddingVertical: 5,
                      gap: 3,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderBottomWidth: 2,
                      borderBottomColor: selected ? c.brand : 'transparent',
                      backgroundColor: pressed || selected ? c.brandSoft : 'transparent',
                      borderTopLeftRadius: 10,
                      borderTopRightRadius: 10,
                    })}
                  >
                    <Row style={{ gap: 4, justifyContent: 'center' }}>
                      <Icon size={17} color={selected ? c.brand : c.muted} />
                      {count > 0 && (
                        <Txt v="label" color={selected ? 'brand' : 'muted'}>
                          {count}
                        </Txt>
                      )}
                    </Row>
                    <Txt v="caption" color={selected ? 'brand' : 'muted'} style={{ textAlign: 'center' }}>
                      {label}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>
            {tab === 'Calendar' && (
              <Row style={{ gap: 8 }}>
                <CalendarDays size={18} color={c.brand} />
                <Txt v="caption" color="muted" style={{ flex: 1 }}>
                  Scheduled times use your device timezone.
                </Txt>
              </Row>
            )}
          </View>
        }
        ListEmptyComponent={
          posts.isLoading ? (
            <Loader />
          ) : (
            <Card style={{ padding: 20, alignItems: 'center', gap: 10 }}>
              <Send size={27} color={c.brand} />
              <Txt v="title" style={{ textAlign: 'center' }}>
                {query
                  ? 'No matching posts'
                  : tab === 'Calendar'
                    ? 'Your calendar is clear'
                    : tab === 'Drafts'
                      ? 'No drafts yet'
                      : tab === 'Needs approval'
                        ? 'No posts need approval'
                        : 'No posts yet'}
              </Txt>
              {query ? <Button title="Clear search" variant="ghost" size="sm" onPress={() => setSearch('')} /> : null}
              {!query && tab === 'All posts' && (
                <Button title={canCreate ? 'Create a post' : 'Your channels'} size="sm" onPress={() => (canCreate ? setEditor(null) : setConnections(true))} />
              )}
            </Card>
          )
        }
        renderItem={({ item: p }) => (
          <PostFeedCard
            post={p}
            busy={busy}
            canCancel={canCancel(p)}
            onPreview={() => setPreview(p)}
            onEdit={() => setEditor(p)}
            onSubmit={() => action(p, 'submit')}
            onPublish={() => action(p, 'queue')}
            onRefresh={() => action(p, 'refresh')}
            onMenu={() => setPostMenuId(p.id)}
          />
        )}
      />
      <Sheet open={!!postMenu} onClose={() => setPostMenuId(null)} title="Post actions">
        {postMenu?.canEdit && (
          <Button
            title="Edit draft"
            variant="secondary"
            onPress={() => {
              setPostMenuId(null);
              setEditor(postMenu);
            }}
          />
        )}
        {postMenu && canCancel(postMenu) && (
          <Button
            title="Cancel post"
            variant="ghost"
            color={c.danger}
            disabled={busy}
            onPress={() => {
              setPostMenuId(null);
              action(postMenu, 'cancel');
            }}
          />
        )}
      </Sheet>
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
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 24, gap: 12 }}>
            <View style={{ backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
              <Row style={{ padding: 12, gap: 9 }}>
                <View style={{ width: 38, height: 38, backgroundColor: c.brandSoft, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
                  <Clapperboard size={19} color={c.brand} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt v="bodyStrong">{preview.brand.name}</Txt>
                  <Txt v="caption" color="muted">
                    Revision {preview.revision}
                  </Txt>
                </View>
              </Row>
              {preview.media.map((media) =>
                media.kind === 'PHOTO' ? (
                  <Image
                    key={media.id}
                    source={{ uri: media.url }}
                    style={{ width: '100%', aspectRatio: 1.55, backgroundColor: c.surface2 }}
                    contentFit="contain"
                  />
                ) : (
                  <SocialVideo key={media.id} url={media.url} />
                ),
              )}
              <View style={{ padding: 12, gap: 8 }}>
                <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                  <Badge tone={statusTone(preview.status)}>{labels[preview.status] ?? preview.status}</Badge>
                  {preview.networks.map((network) => (
                    <Badge key={network}>{SOCIAL_NETWORK_LABELS[network]}</Badge>
                  ))}
                </Row>
                <Txt v="h3">{preview.title}</Txt>
                {!!preview.text && <Txt style={{ lineHeight: 23 }}>{preview.text}</Txt>}
              </View>
            </View>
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
function PostFeedCard({
  post,
  busy,
  canCancel,
  onPreview,
  onEdit,
  onSubmit,
  onPublish,
  onRefresh,
  onMenu,
}: {
  post: SocialPublicationView;
  busy: boolean;
  canCancel: boolean;
  onPreview: () => void;
  onEdit: () => void;
  onSubmit: () => void;
  onPublish: () => void;
  onRefresh: () => void;
  onMenu: () => void;
}) {
  const { c } = useTheme();
  const cover = post.media.find((item) => item.kind === 'PHOTO');
  const hasVideo = post.media.some((item) => item.kind === 'VIDEO');
  const canSubmit = post.canEdit && post.status === 'DRAFT';
  const canReview = post.canApprove && post.status === 'REVIEW';
  const canPublish = post.canPublish && post.status === 'APPROVED';
  const canRefresh =
    post.canPublish && ['SCHEDULED', 'UNCERTAIN', 'PUBLISHING', 'DISPATCHING', 'AWAITING_CONFIRMATION', 'PARTIAL', 'CANCEL_UNCERTAIN'].includes(post.status);
  const primary = canReview
    ? { title: 'Review & approve', run: onPreview }
    : canPublish
      ? { title: post.scheduledAt ? 'Schedule post' : 'Publish approved post', run: onPublish }
      : canSubmit
        ? { title: 'Request approval', run: onSubmit }
        : canRefresh
          ? { title: 'Check status', run: onRefresh }
          : post.canEdit
            ? { title: 'Edit draft', run: onEdit }
            : null;

  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
      <Row style={{ paddingLeft: 11, paddingRight: 4, gap: 8, minHeight: 52, paddingVertical: 3 }}>
        <View style={{ height: 32, width: 32, borderRadius: 12, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Clapperboard size={16} color={c.brand} />
        </View>
        <Txt v="bodyStrong" style={{ flex: 1, minWidth: 0 }} numberOfLines={2}>
          {post.brand.name}
        </Txt>
        {(post.canEdit || canCancel) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Post actions')}
            onPress={onMenu}
            style={({ pressed }) => ({
              minHeight: 48,
              minWidth: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 14,
              backgroundColor: pressed ? c.brandSoft : 'transparent',
            })}
          >
            <MoreHorizontal size={21} color={c.muted} />
          </Pressable>
        )}
      </Row>
      {post.media.length > 0 && (
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Preview post media')} onPress={onPreview} style={{ aspectRatio: 1.95 }}>
          {cover ? (
            <Image
              source={{ uri: cover.url }}
              style={{ width: '100%', height: '100%', backgroundColor: c.brandSoft }}
              contentFit="cover"
              recyclingKey={cover.id}
            />
          ) : (
            <LinearGradient colors={['#2A1A50', '#603CB0']} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF30' }}>
                <Play size={23} color="#fff" fill="#fff" />
              </View>
            </LinearGradient>
          )}
          <Row style={{ position: 'absolute', bottom: 9, left: 10, right: 10, justifyContent: 'space-between', gap: 6 }}>
            <Row style={{ flexShrink: 1, backgroundColor: '#1B142CE8', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, gap: 5 }}>
              {hasVideo ? <Clapperboard size={14} color="#fff" /> : <Images size={14} color="#fff" />}
              <Txt v="caption" color="white" style={{ flexShrink: 1 }}>
                {post.media.length > 1 ? `${post.media.length} ${tr('Media')}` : hasVideo ? 'Video' : 'Photo'}
              </Txt>
            </Row>
            <View style={{ backgroundColor: '#1B142CE8', borderRadius: 8, padding: 7 }}>
              <Maximize2 size={15} color="#fff" />
            </View>
          </Row>
        </Pressable>
      )}
      <View style={{ padding: 12, gap: 7 }}>
        <Row style={{ flexWrap: 'wrap', gap: 6 }}>
          <Badge tone={statusTone(post.status)}>{labels[post.status] ?? post.status}</Badge>
          {post.networks.map((network) => (
            <Badge key={network}>{SOCIAL_NETWORK_LABELS[network]}</Badge>
          ))}
        </Row>
        <Txt v="h3" numberOfLines={2}>
          {post.title}
        </Txt>
        {!!post.text && (
          <Txt v="small" color="muted" numberOfLines={2}>
            {post.text}
          </Txt>
        )}
        {post.scheduledAt && (
          <Row style={{ gap: 6 }}>
            <Clock3 size={15} color={c.brand} />
            <Txt v="caption" color="muted" style={{ flex: 1 }}>
              {new Date(post.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
            </Txt>
          </Row>
        )}
        {!!post.lastError && (
          <Txt v="small" color="danger">
            {post.lastError}
          </Txt>
        )}
        <Row style={{ flexWrap: 'wrap', gap: 6 }}>
          <Button size="sm" variant="secondary" title="Preview" onPress={onPreview} />
          {primary && <Button size="sm" title={primary.title} disabled={busy} onPress={primary.run} style={{ flexGrow: 1, maxWidth: '100%' }} />}
        </Row>
      </View>
    </View>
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
