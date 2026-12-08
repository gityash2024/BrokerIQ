import { JumpFlatList } from '@/components/list-jump';
import { InlineLoader } from '@/components/request-loader';
import { useState } from 'react';
import { View, Linking, Alert, useWindowDimensions } from 'react-native';
import { Archive, ChevronDown, ChevronUp, Eye, Pencil, Phone, Plus, ScanLine, SlidersHorizontal } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  formatINR,
  hasDelegatedAccess,
  readableValue,
  moduleAllowed,
  clientRequirementFilterSchema,
  emptyClientRequirementFilters,
  type ClientRequirementFilterDraft,
} from '@brokeriq/shared';
import { api, del, qs, errorMessage } from '@/lib/api';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { WorkspaceTag } from '@/launch/workspace';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { PropertyCard } from '@/launch/property-card';
import { NativeClientRequirementFilterFields } from '@/launch/client-requirement-filters';
import { Button, Txt, ErrorView, Sheet, Input, Row, Segmented } from '@/ui';
export default function Requirements() {
  const { user } = useAuth();
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const columns = width >= 900 ? 2 : 1;
  const [expanded, setExpanded] = useState<string[]>([]);
  const config = useConfig();
  const canEdit = hasDelegatedAccess(user, 'leads', 'view', 'edit');
  const canDelete = hasDelegatedAccess(user, 'leads', 'view', 'delete');
  const removal = useApiMutation((id: string) => del('/broker-requirements/' + id), { invalidate: [['broker-requirements']] });
  const inventoryAllowed = config.loaded && !!user && moduleAllowed(config.modules, 'inventory', user.role);
  const { leadId } = useLocalSearchParams<{ leadId?: string }>();
  const [search, setSearch] = useState('');
  const term = useDebounced(search);
  const [selected, setSelected] = useState<string | null>(null);
  const [intent, setIntent] = useState('');
  const [filters, setFilters] = useState(emptyClientRequirementFilters);
  const [draft, setDraft] = useState<ClientRequirementFilterDraft | null>(null);
  const validation = draft === null ? null : clientRequirementFilterSchema.safeParse(draft);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const [converting, setConverting] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['broker-requirements', leadId, term, intent, filters],
    queryFn: ({ pageParam }) => api<any>(`/broker-requirements${qs({ page: pageParam, leadId, search: term, intent, ...filters })}`),
    initialPageParam: 1,
    getNextPageParam: (p) => (p.page < p.totalPages ? p.page + 1 : undefined),
  });
  const matches = useQuery({
    queryKey: ['requirement-matches', selected],
    queryFn: () => api<any>(`/broker-requirements/${selected}/matches`),
    enabled: !!selected,
  });
  const convertOffer = (item: any) =>
    Alert.alert(
      'Create inventory record?',
      'Confirm the offered property purpose, locality and details first using Edit. This creates one independent inventory record and retains the original requirement.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm conversion',
          onPress: async () => {
            setConverting(item.id);
            try {
              await api(`/broker-requirements/${item.id}/convert`, { body: { expectedRevision: item.revision } });
              await list.refetch();
              toast.success('Independent inventory record created');
            } catch (error) {
              toast.error(errorMessage(error));
            } finally {
              setConverting(null);
            }
          },
        },
      ],
    );
  return (
    <BrokerScreen title="Requirements" subtitle="Separate needs, clear matching reasons." back>
      <JumpFlatList
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        key={columns}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? { gap: 16 } : undefined}
        ListHeaderComponent={
          <View style={{ paddingBottom: 8, gap: 8 }}>
            <Row gap={8}>
              <Input
                accessibilityLabel="Search requirements"
                placeholder="Contact, phone or notes"
                value={search}
                onChangeText={setSearch}
                containerStyle={{ flex: 1 }}
              />
              <Button
                title={`Filters${filterCount ? ` (${filterCount})` : ''}`}
                accessibilityLabel="BHK and budget filters"
                icon={<SlidersHorizontal size={17} color={c.brand} />}
                size="sm"
                variant="secondary"
                onPress={() => setDraft(filters)}
              />
            </Row>
            <Segmented
              value={intent}
              onChange={setIntent}
              options={[
                { value: '', label: 'All' },
                { value: 'DEMAND', label: 'Needs' },
                { value: 'OFFER', label: 'Offers' },
                { value: 'UNKNOWN', label: 'Review' },
              ]}
            />
            <Row gap={8}>
              <Button
                title="Scan / paste"
                icon={<ScanLine size={17} color={c.brand} />}
                style={{ flex: 1 }}
                variant="secondary"
                onPress={() => router.push('/capture?target=REQUIREMENT' as any)}
              />
              <Button
                title="Add requirement"
                icon={<Plus size={17} color={c.onPrimary} />}
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/requirement-edit', params: leadId ? { leadId } : {} } as any)}
              />
            </Row>
          </View>
        }
        data={list.data?.pages.flatMap((p) => p.items) ?? []}
        keyExtractor={(r) => r.id}
        refreshing={list.isRefetching}
        onRefresh={() => list.refetch()}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()}
        contentContainerStyle={{ paddingHorizontal: 12, gap: 0, paddingBottom: 40 }}
        ListEmptyComponent={
          list.error ? (
            <ErrorView error={list.error} onRetry={() => list.refetch()} />
          ) : list.isPending ? (
            <InlineLoader style={{ padding: 40 }} />
          ) : (
            <NativeCard>
              <Txt v="title">No requirements match</Txt>
              <Txt v="small" color="muted">
                Add a client need or import a message for review.
              </Txt>
            </NativeCard>
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <InlineLoader style={{ padding: 16 }} /> : null}
        renderItem={({ item }) => (
          <NativeCard
            style={{
              flex: 1,
              paddingHorizontal: 0,
              paddingVertical: 12,
              gap: 6,
              borderBottomWidth: 1,
              borderBottomColor: c.line,
              borderRadius: 0,
              backgroundColor: c.surface,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <Txt v="bodyStrong" style={{ flex: 1 }} numberOfLines={expanded.includes(item.id) ? undefined : 2}>
                {item.title || item.contactName || item.contactPhone || 'Contact not recorded'}
              </Txt>
              <WorkspaceTag
                tone={item.status === 'OPEN' ? 'success' : 'muted'}
                label={item.convertedAt ? 'Converted' : readableValue(item.intent || 'DEMAND')}
              />
            </View>
            {!!item.localityNames.length && (
              <Txt v="small" color="muted" numberOfLines={expanded.includes(item.id) ? undefined : 1}>
                {item.localityNames.join(' · ')}
              </Txt>
            )}
            <Txt v="small" color="muted">
              {item.purpose || 'Purpose unknown'} · {item.bedrooms.length ? `${item.bedrooms.join('/')} ${item.roomKind || 'rooms'}` : 'Rooms unknown'}
            </Txt>
            <Txt>
              {item.minBudget != null ? formatINR(item.minBudget) : '—'} – {item.maxBudget != null ? formatINR(item.maxBudget) : '—'}
            </Txt>
            <Row gap={8} wrap>
              {!!item.contactPhone && (
                <Button
                  title="Call"
                  accessibilityLabel={`Call ${item.contactPhone}`}
                  variant="ghost"
                  size="sm"
                  icon={<Phone size={16} color={c.brand} />}
                  onPress={() => Linking.openURL(`tel:${item.contactPhone}`).catch((error) => toast.error(errorMessage(error)))}
                />
              )}
              {(item.intent === 'DEMAND' || !item.intent) && (
                <Button title="Find matches" icon={<Eye size={16} color={c.brand} />} variant="secondary" size="sm" onPress={() => setSelected(item.id)} />
              )}
              {canEdit && (
                <Button
                  title="Edit"
                  accessibilityLabel="Review or edit requirement"
                  icon={<Pencil size={16} color={c.brand} />}
                  variant="secondary"
                  size="sm"
                  onPress={() => router.push({ pathname: '/requirement-edit', params: { id: item.id } } as any)}
                />
              )}
              <Button
                title={expanded.includes(item.id) ? 'Less' : 'Details & actions'}
                icon={expanded.includes(item.id) ? <ChevronUp size={16} color={c.brand} /> : <ChevronDown size={16} color={c.brand} />}
                variant="ghost"
                size="sm"
                onPress={() => setExpanded((current) => (current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]))}
              />
            </Row>
            {inventoryAllowed && item.intent === 'OFFER' && !item.convertedAt && item.status === 'OPEN' && (
              <Button
                title="Add reviewed offer to inventory"
                icon={<Plus size={16} color={c.onPrimary} />}
                size="sm"
                loading={converting === item.id}
                disabled={!!converting}
                onPress={() => convertOffer(item)}
              />
            )}
            {expanded.includes(item.id) && (
              <View style={{ gap: 8, paddingTop: 6 }}>
                {!!item.propertyTypes?.length && (
                  <Txt v="caption" color="muted">
                    {item.propertyTypes.map(readableValue).join(' · ')}
                  </Txt>
                )}
                {!!item.furnishing && (
                  <Txt v="caption" color="muted">
                    {readableValue(item.furnishing)}
                  </Txt>
                )}
                {(item.minArea != null || item.maxArea != null) && (
                  <Txt
                    v="caption"
                    color="muted"
                  >{`${item.minArea ?? 'Any'} – ${item.maxArea ?? 'Any'} ${item.areaUnit ? readableValue(item.areaUnit) : ''}`}</Txt>
                )}
                {!!item.notes && (
                  <Txt v="small" color="muted">
                    {item.notes}
                  </Txt>
                )}
                {canDelete && (
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Archive requirement"
                    icon={<Archive size={16} color={c.muted} />}
                    disabled={removal.isPending}
                    onPress={() =>
                      Alert.alert('Archive this requirement?', undefined, [
                        { text: 'Keep', style: 'cancel' },
                        { text: 'Archive', style: 'destructive', onPress: () => removal.mutate(item.id) },
                      ])
                    }
                  />
                )}
                {item.convertedAt && (
                  <Txt v="caption" color="muted">
                    Converted · original source retained
                  </Txt>
                )}
              </View>
            )}
          </NativeCard>
        )}
      />
      <Sheet open={draft !== null} onClose={() => setDraft(null)} title="BHK and budget filters">
        {draft && (
          <View style={{ gap: 10 }}>
            <NativeClientRequirementFilterFields value={draft} onChange={setDraft} />
            {validation && !validation.success && (
              <Txt v="caption" color="danger">
                {validation.error.issues[0].message}
              </Txt>
            )}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Reset" variant="secondary" style={{ flex: 1 }} onPress={() => setDraft(emptyClientRequirementFilters)} />
              <Button
                title="Apply filters"
                style={{ flex: 1 }}
                disabled={!validation?.success}
                onPress={() => {
                  setFilters(draft);
                  setDraft(null);
                }}
              />
            </View>
          </View>
        )}
      </Sheet>
      <Sheet open={!!selected} onClose={() => setSelected(null)} title="Inventory matches">
        {matches.error ? (
          <ErrorView error={matches.error} onRetry={() => matches.refetch()} />
        ) : matches.isPending ? (
          <InlineLoader style={{ padding: 40 }} />
        ) : (
          <View style={{ gap: 12 }}>
            {['available', 'unknown'].map((group) => (
              <View key={group} style={{ gap: 12 }}>
                <Txt v="h3">{group === 'available' ? 'Confirmed available' : 'Availability needs confirmation'}</Txt>
                {(matches.data?.[group] ?? []).map((result: any) => (
                  <View key={result.item.id} style={{ gap: 6 }}>
                    <PropertyCard item={result.item} />
                    <Txt v="caption" color="muted">
                      {result.reasons.join(' · ')}
                    </Txt>
                  </View>
                ))}
                {matches.data && !matches.data[group]?.length && <Txt color="muted">No matching properties</Txt>}
              </View>
            ))}
          </View>
        )}
      </Sheet>
    </BrokerScreen>
  );
}
