import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Copy, ExternalLink, ShieldCheck, SlidersHorizontal } from 'lucide-react-native';
import {
  hasDelegatedAccess,
  inventoryClientLinkSchema,
  type ClientLinkPreview,
  type ClientLinkProperty,
  type InventoryClientLink,
  type InventoryClientLinkInput,
  type LedgerItem,
} from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { VisitPropertyPicker } from '@/components/visit-property-picker';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { Button, Chip, ErrorView, Input, Row, Sheet, Txt } from '@/ui';

export default function ClientLinks() {
  const { user } = useAuth();
  return <ScopedClientLinks key={JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions])} />;
}
function ScopedClientLinks() {
  const { user } = useAuth(),
    { c } = useTheme(),
    params = useLocalSearchParams<{ ids?: string }>();
  const owner = useRef(captureAccountContext()).current,
    alive = useRef(true),
    lock = useRef(false);
  const allowed = hasDelegatedAccess(user, 'inventory', 'view');
  const [tab, setTab] = useState<'new' | 'links'>('new'),
    [items, setItems] = useState<LedgerItem[]>([]);
  const [days, setDays] = useState('7'),
    [mode, setMode] = useState<InventoryClientLinkInput['mediaMode']>('BOTH');
  const [options, setOptions] = useState(false),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState<InventoryClientLink | null>(null);
  const [review, setReview] = useState<{ input: InventoryClientLinkInput; preview: ClientLinkPreview } | null>(null);
  const links = useQuery({
    queryKey: ['inventory-client-links', owner.scope, owner.epoch],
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
  const ids = params.ids ?? '';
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
  const choose = (rows: LedgerItem[]) => {
    if (rows.length > 20) return toast.info('Choose up to 20 properties for one link.');
    setItems(rows);
    setReview(null);
  };
  async function preview() {
    await run(async () => {
      const rows = await Promise.all(items.map((item) => api<LedgerItem>('/inventory/' + item.id, { ownerContext: owner })));
      const input = inventoryClientLinkSchema.parse({
        properties: rows.map((row) => ({ id: row.id, expectedRevision: row.revision })),
        mediaMode: mode,
        validityDays: Number(days),
        clientMutationId: Crypto.randomUUID(),
      });
      const result = await api<ClientLinkPreview>('/inventory/client-links/preview', { method: 'POST', body: input, ownerContext: owner });
      assertAccountContext(owner);
      if (alive.current) {
        setItems(rows);
        setReview({ input, preview: result });
      }
    });
  }
  async function create() {
    if (!review) return;
    await run(async () => {
      const row = await api<InventoryClientLink>('/inventory/client-links', { method: 'POST', body: review.input, ownerContext: owner });
      assertAccountContext(owner);
      if (alive.current) {
        setReady(row);
        void links.refetch();
      }
    });
  }
  async function handleLink(row: InventoryClientLink, action: 'copy' | 'share' | 'open') {
    await run(async () => {
      const current = (await api<InventoryClientLink[]>('/inventory/client-links', { ownerContext: owner })).find((link) => link.id === row.id);
      assertAccountContext(owner);
      if (!alive.current || !current || current.revokedAt || Date.parse(current.expiresAt) <= Date.now())
        throw new Error('This link has ended. Create a new link.');
      if (action === 'copy') {
        await Clipboard.setStringAsync(current.url);
        toast.success('Client link copied');
      } else if (action === 'share') await Share.share({ message: 'Selected properties: ' + current.url });
      else await Linking.openURL(current.url);
    });
  }
  const revoke = (row: InventoryClientLink) =>
    Alert.alert('Revoke client link?', 'It will stop opening immediately.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await api('/inventory/client-links/' + row.id + '/revoke', { method: 'POST', ownerContext: owner });
            assertAccountContext(owner);
            if (alive.current) {
              setReady(null);
              await links.refetch();
              toast.success('Client link revoked');
            }
          }),
      },
    ]);
  const formats = [
    ['BOTH', 'Reviewed photos + videos'],
    ['PHOTOS', 'Reviewed photos only'],
    ['VIDEOS', 'Reviewed videos only'],
    ['DETAILS', 'Details only'],
  ] as const;
  return (
    <BrokerScreen title="Client property links" back compactHeader>
      {!allowed ? (
        <Txt>Ask Broker Admin for Inventory view permission.</Txt>
      ) : (
        <View style={{ flex: 1, minHeight: 0, gap: 10, paddingHorizontal: 12, paddingBottom: 8 }}>
          <Row wrap>
            <Chip label="New link" active={tab === 'new'} onPress={() => setTab('new')} />
            <Chip
              label="Manage links"
              active={tab === 'links'}
              onPress={() => {
                setTab('links');
                void links.refetch();
              }}
            />
          </Row>
          <View style={{ flexDirection: 'row', gap: 7, padding: 10, borderRadius: 12, backgroundColor: c.surface2 }}>
            <ShieldCheck size={16} color={c.brand} />
            <Txt v="caption" color="muted" style={{ flex: 1 }}>
              Owner contacts, exact unit, grade and tenant type stay private. Only reviewed media is shared.
            </Txt>
          </View>
          {tab === 'new' ? (
            <>
              {review ? (
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>
                  <Row wrap>
                    <Txt v="bodyStrong" style={{ flex: 1 }}>
                      Client preview · {review.preview.properties.length}
                    </Txt>
                    <Button title="Change" size="sm" variant="ghost" disabled={busy} onPress={() => setReview(null)} />
                  </Row>
                  <Txt v="caption" color="muted">
                    Latest permitted details · Valid for {days} days
                  </Txt>
                  {review.preview.properties.map((property) => (
                    <ClientPreviewProperty key={property.key} property={property} />
                  ))}
                  {!!review.preview.reviewRequired.length && (
                    <NativeCard style={{ padding: 12, gap: 6 }}>
                      <Txt v="bodyStrong">Media review needed</Txt>
                      <Txt v="small">Ask Broker Admin to review media, or choose Details only.</Txt>
                      {review.preview.reviewRequired.map((row) => (
                        <Txt key={row.inventoryId} v="caption">
                          {row.propertyCode}
                        </Txt>
                      ))}
                    </NativeCard>
                  )}
                </ScrollView>
              ) : (
                <VisitPropertyPicker open value={null} onChange={() => undefined} purpose="photos" fill multiple={{ values: items, onChange: choose }} />
              )}
              <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 8, flexDirection: 'row', gap: 8 }}>
                <Button
                  title={review ? `${days} days` : `Options · ${days}d`}
                  accessibilityLabel="Client link options"
                  variant="secondary"
                  disabled={busy || !!review}
                  icon={<SlidersHorizontal size={16} color={c.brand} />}
                  style={{ minHeight: 44, minWidth: 0, paddingHorizontal: 10 }}
                  onPress={() => setOptions(true)}
                />
                <Button
                  title={review ? 'Create link' : `Review (${items.length})`}
                  loading={busy}
                  disabled={busy || !items.length || !!review?.preview.reviewRequired.length}
                  style={{ flex: 1, minWidth: 0, minHeight: 44 }}
                  onPress={() => void (review ? create() : preview())}
                />
              </View>
            </>
          ) : (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <Txt v="caption" color="muted">
                Latest 100 links
              </Txt>
              {links.isError ? (
                <ErrorView error={links.error} onRetry={() => void links.refetch()} />
              ) : links.isLoading ? (
                <Txt>Loading links…</Txt>
              ) : !links.data?.length ? (
                <Txt color="muted">No client links yet. Select properties to create a link.</Txt>
              ) : (
                links.data.map((row) => {
                  const ended = !!row.revokedAt || Date.parse(row.expiresAt) <= Date.now();
                  return (
                    <NativeCard key={row.id} style={{ padding: 12, gap: 8 }}>
                      <Row wrap>
                        <Txt v="bodyStrong" style={{ flex: 1 }}>
                          {row.propertyCount} {row.propertyCount === 1 ? 'property' : 'properties'}
                        </Txt>
                        <Txt v="caption" style={{ color: ended ? c.muted : c.success }}>
                          {row.revokedAt ? 'Revoked' : ended ? 'Expired' : 'Active'}
                        </Txt>
                      </Row>
                      <Txt v="caption" color="muted">
                        {row.mediaMode === 'DETAILS' ? 'Details only' : 'Reviewed media'} · Ends {new Date(row.expiresAt).toLocaleDateString('en-GB')}
                      </Txt>
                      <Row wrap>
                        <Button title="Copy" size="sm" variant="secondary" disabled={busy || ended} onPress={() => void handleLink(row, 'copy')} />
                        <Button title="Open" size="sm" variant="secondary" disabled={busy || ended} onPress={() => void handleLink(row, 'open')} />
                        {!ended && row.canRevoke && <Button title="Revoke" size="sm" variant="ghost" disabled={busy} onPress={() => revoke(row)} />}
                      </Row>
                    </NativeCard>
                  );
                })
              )}
            </ScrollView>
          )}
        </View>
      )}
      <Sheet open={options} onClose={() => setOptions(false)} title="Client link options">
        <View style={{ gap: 12 }}>
          <Txt v="bodyStrong">Include</Txt>
          {formats.map(([value, label]) => (
            <Chip key={value} label={label} active={mode === value} onPress={() => setMode(value)} />
          ))}
          <Txt v="bodyStrong">Valid for (days)</Txt>
          <Input accessibilityLabel="Client link validity days" value={days} onChangeText={setDays} keyboardType="number-pad" />
          <Txt v="caption" color="muted">
            1–30 days · Default 7 · Revoke at any time
          </Txt>
          <Button title="Done" onPress={() => setOptions(false)} />
        </View>
      </Sheet>
      <Sheet open={!!ready} onClose={() => setReady(null)} title="Client link ready">
        <View style={{ gap: 12 }}>
          {ready && (
            <>
              <Txt v="small">
                {ready.propertyCount} {ready.propertyCount === 1 ? 'property' : 'properties'} · Valid until{' '}
                {new Date(ready.expiresAt).toLocaleDateString('en-GB')}
              </Txt>
              <Txt v="caption" color="muted">
                No message has been sent. Choose when to copy or share.
              </Txt>
              <Txt v="caption" selectable>
                {ready.url}
              </Txt>
              <Row wrap>
                <Button title="Copy link" icon={<Copy size={16} color="white" />} disabled={busy} onPress={() => void handleLink(ready, 'copy')} />
                <Button title="Share" variant="secondary" disabled={busy} onPress={() => void handleLink(ready, 'share')} />
                <Button
                  title="Open preview"
                  variant="secondary"
                  icon={<ExternalLink size={16} color={c.brand} />}
                  disabled={busy}
                  onPress={() => void handleLink(ready, 'open')}
                />
              </Row>
              <Button
                title="Manage links"
                variant="ghost"
                onPress={() => {
                  setReady(null);
                  setTab('links');
                }}
              />
            </>
          )}
        </View>
      </Sheet>
    </BrokerScreen>
  );
}

function ClientPreviewProperty({ property }: { property: ClientLinkProperty }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <NativeCard style={{ padding: 12, gap: 8 }}>
      <Txt v="small" style={{ lineHeight: 23 }}>
        {property.caption}
      </Txt>
      <Txt v="caption" color="muted">
        {property.photoCount} reviewed {property.photoCount === 1 ? 'photo' : 'photos'} · {property.videoCount} reviewed{' '}
        {property.videoCount === 1 ? 'video' : 'videos'}
      </Txt>
      {!!property.facts.length && (
        <>
          <Button title={expanded ? 'Hide details' : 'More property details'} size="sm" variant="ghost" onPress={() => setExpanded(!expanded)} />
          {expanded &&
            property.facts.map((fact) => (
              <Txt key={fact.label} v="small">
                {fact.label}: {fact.value}
              </Txt>
            ))}
        </>
      )}
    </NativeCard>
  );
}
