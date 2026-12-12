import { OwnerLeases } from '@/components/owners/owner-leases';
import { JumpFlatList } from '@/components/list-jump';
import { NativeConnectProfile } from '@/launch/connect-profile';
import { useRef, useState } from 'react';
import { Redirect, router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View, useWindowDimensions } from 'react-native';
import { MoreHorizontal } from 'lucide-react-native';
import { useQuery } from '@tanstack/react-query';
import { ownerReportInputSchema, readableValue, type OwnerProperty } from '@brokeriq/shared';
import { api, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, ErrorView, Header, IconBtn, Input, Loader, Row, Screen, Segmented, Sheet, Txt } from '@/ui';
import { ChoiceField } from '@/launch/form';
import { PropertyDateField } from '@/launch/property-date-field';

export default function OwnerProperties() {
  const { user, ready, logout } = useAuth();
  const [workspace, setWorkspace] = useState<'properties' | 'leases'>('properties');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const [details, setDetails] = useState<OwnerProperty | null>(null);
  const { width } = useWindowDimensions();
  const columns = width >= 900 ? 2 : 1;
  const [selected, setSelected] = useState<OwnerProperty | null>(null);
  const { c } = useTheme();
  const list = useQuery({
    queryKey: ['owner-properties', user?.id, user?.organization?.id, page, search],
    queryFn: () => api<{ items: OwnerProperty[]; hasMore: boolean }>('/owner/properties?page=' + page + '&search=' + encodeURIComponent(search)),
    enabled: user?.role === 'PROPERTY_OWNER',
  });
  if (!ready) return <Loader />;
  if (user?.role !== 'PROPERTY_OWNER') return <Redirect href="/" />;
  return (
    <Screen scroll={false} padded={false} edges={['top', 'bottom']} style={{ backgroundColor: c.bg }}>
      <Header
        back={false}
        title="My properties"
        subtitle={user.organization?.name}
        right={
          <IconBtn accessibilityLabel="Owner account options" onPress={() => setAccountOpen(true)}>
            <MoreHorizontal size={22} color={c.fg} />
          </IconBtn>
        }
      />
      <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
        <Segmented
          value={workspace}
          onChange={setWorkspace}
          options={[
            { value: 'properties', label: 'Properties' },
            { value: 'leases', label: 'Leases & requests' },
          ]}
        />
      </View>
      {workspace === 'properties' && (
        <Row gap={8} style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
          <Input
            accessibilityLabel="Property ID"
            placeholder="Search Property ID"
            value={search}
            maxLength={32}
            containerStyle={{ flex: 1 }}
            onChangeText={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          <Button title="Add property" size="sm" onPress={() => router.push('/owner-property-edit' as never)} />
        </Row>
      )}
      {workspace === 'leases' ? (
        <OwnerLeases key={user.id + ':' + user.organization?.id} />
      ) : list.error ? (
        <ErrorView error={list.error} onRetry={() => list.refetch()} />
      ) : list.isPending ? (
        <Loader />
      ) : (
        <JumpFlatList
          key={columns}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? { gap: 16 } : undefined}
          data={list.data.items}
          keyExtractor={(property) => property.id}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 100, gap: 0 }}
          onRefresh={() => void list.refetch()}
          refreshing={list.isRefetching}
          ListEmptyComponent={<Txt color="muted">{search ? 'No matching property.' : 'Add a property or ask your broker to link an existing one.'}</Txt>}
          renderItem={({ item }) => (
            <Card style={{ flex: 1, paddingVertical: 12, gap: 6, borderWidth: 0, borderBottomWidth: 1, borderColor: c.line, borderRadius: 0 }}>
              <Row gap={8} style={{ alignItems: 'flex-start' }}>
                <Txt v="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                  {[item.houseNo && 'House ' + item.houseNo, item.unitLabel, item.sector].filter(Boolean).join(' · ') || 'Property'}
                </Txt>
                {(item.needsReview || item.hasPendingChanges) && <Badge label="In review" color={c.warning} />}
              </Row>
              {!!item.propertyCode && (
                <Txt v="caption" color="muted">
                  {item.propertyCode}
                </Txt>
              )}
              <Txt v="small" color="muted">
                {[
                  item.bhk && item.roomKind && item.bhk + ' ' + item.roomKind,
                  item.floor,
                  item.monthlyRent != null && '₹' + item.monthlyRent.toLocaleString('en-IN') + '/month',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
              <Row gap={8} wrap>
                <Button title="Update availability" size="sm" onPress={() => setSelected(item)} />
                <Button title="Details" size="sm" variant="secondary" onPress={() => setDetails(item)} />
              </Row>
            </Card>
          )}
          ListFooterComponent={
            page > 1 || list.data.hasMore ? (
              <Row gap={8}>
                <Button title="Previous" size="sm" variant="secondary" disabled={page <= 1} onPress={() => setPage(page - 1)} />
                <Button title="Next" size="sm" variant="secondary" disabled={!list.data.hasMore} onPress={() => setPage(page + 1)} />
              </Row>
            ) : null
          }
        />
      )}
      <Sheet open={accountOpen} onClose={() => setAccountOpen(false)} title="Owner account">
        <NativeConnectProfile />
        <Button
          title="Saved drafts"
          size="sm"
          variant="secondary"
          onPress={() => {
            setAccountOpen(false);
            router.push('/drafts');
          }}
        />
        <Button title="Sign out" variant="ghost" size="sm" onPress={() => void logout()} />
      </Sheet>
      <Sheet open={!!details} onClose={() => setDetails(null)} title="Property details">
        {details && (
          <View style={{ gap: 10 }}>
            <Txt v="bodyStrong">
              {[details.houseNo && 'House ' + details.houseNo, details.unitLabel, details.sector, details.propertyCode].filter(Boolean).join(' · ') ||
                'Property'}
            </Txt>
            <Txt color="muted">
              {[
                details.address,
                details.propertyType && readableValue(details.propertyType),
                details.monthlyRent != null && '₹' + details.monthlyRent.toLocaleString('en-IN') + '/month',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
            <Txt v="caption" color="muted">
              {[details.bhk && details.roomKind && details.bhk + ' ' + details.roomKind, details.floor].filter(Boolean).join(' · ')}
            </Txt>
            {details.ownerReport && (
              <Txt v="caption" color="muted">
                Last update sent · {readableValue(details.ownerReport.status)}
                {details.ownerReport.availableFrom && ' · ' + details.ownerReport.availableFrom}
              </Txt>
            )}
            {(details.needsReview || details.hasPendingChanges) && (
              <Txt v="caption" color="muted">
                Property awaiting broker review
              </Txt>
            )}
            <Button
              title="Edit details"
              size="sm"
              variant="secondary"
              onPress={() => {
                const item = details;
                setDetails(null);
                router.push({ pathname: '/owner-property-edit', params: { id: item.id } } as never);
              }}
            />
          </View>
        )}
      </Sheet>
      {selected && (
        <OwnerUpdateSheet
          item={selected}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            void list.refetch();
          }}
        />
      )}
    </Screen>
  );
}

function OwnerUpdateSheet({ item, onClose, onSaved }: { item: OwnerProperty; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState<string | null>(item.ownerReport?.status ?? 'AVAILABLE');
  const [availableFrom, setDate] = useState<string | null>(item.ownerReport?.availableFrom ?? null);
  const [note, setNote] = useState(item.ownerReport?.note ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mutationId = useRef<string | null>(null);
  async function save() {
    if (busy) return;
    mutationId.current ??= Crypto.randomUUID();
    const parsed = ownerReportInputSchema.safeParse({ clientMutationId: mutationId.current, status, availableFrom: availableFrom || undefined, note });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/owner/properties/' + encodeURIComponent(item.id) + '/update', { method: 'POST', body: parsed.data, ownerContext: captureAccountContext() });
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      open
      title="Update availability"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <View style={{ gap: 10 }}>
        <ChoiceField
          label="Availability"
          choices={['AVAILABLE', 'UPCOMING', 'RENTED', 'UNAVAILABLE']}
          labels={{ UPCOMING: 'Available from a future date' }}
          value={status}
          access={!busy}
          onChange={(value) => {
            mutationId.current = null;
            setStatus(value);
          }}
        />
        {
          <PropertyDateField
            label="Available from"
            value={availableFrom}
            onChange={(value) => {
              mutationId.current = null;
              setDate(value);
            }}
          />
        }
        <Input
          label="Note for your broker"
          maxLength={500}
          multiline
          value={note}
          editable={!busy}
          onChangeText={(value) => {
            mutationId.current = null;
            setNote(value);
          }}
        />
        {!!error && (
          <Txt color="danger" accessibilityRole="alert">
            {error}
          </Txt>
        )}
        <Button title="Send update to broker" loading={busy} onPress={() => void save()} />
      </View>
    </Sheet>
  );
}
