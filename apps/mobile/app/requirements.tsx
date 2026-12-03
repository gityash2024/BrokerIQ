import { JumpFlatList } from '@/components/list-jump';
import { InlineLoader } from '@/components/request-loader';
import { useState } from 'react';
import { View, Linking, Alert } from 'react-native';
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
import { WorkspaceHero, WorkspaceTag } from '@/launch/workspace';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { PropertyCard } from '@/launch/property-card';
import { NativeClientRequirementFilterFields } from '@/launch/client-requirement-filters';
import { Button, Txt, ErrorView, Sheet, Input } from '@/ui';
export default function Requirements() {
  const { user } = useAuth();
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
  return (
    <BrokerScreen title="Requirements" subtitle="Separate needs, clear matching reasons." back>
      <JumpFlatList
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ paddingBottom: 12, gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {['', 'DEMAND', 'OFFER', 'UNKNOWN'].map((kind) => (
                <Button
                  key={kind}
                  title={kind || 'All records'}
                  size="sm"
                  variant={intent === kind ? 'primary' : 'secondary'}
                  onPress={() => setIntent(kind)}
                />
              ))}
            </View>
            <Input accessibilityLabel="Search requirements" placeholder="Contact, phone or requirement notes" value={search} onChangeText={setSearch} />
            <Button title={`BHK & budget${filterCount ? ` (${filterCount})` : ''}`} size="sm" variant="secondary" onPress={() => setDraft(filters)} />
            <Button title="Scan / paste" variant="secondary" onPress={() => router.push('/capture?target=REQUIREMENT' as any)} />
            <Button title="Add requirement" onPress={() => router.push({ pathname: '/requirement-edit', params: leadId ? { leadId } : {} } as any)} />
          </View>
        }
        data={list.data?.pages.flatMap((p) => p.items) ?? []}
        keyExtractor={(r) => r.id}
        refreshing={list.isRefetching}
        onRefresh={() => list.refetch()}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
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
          <NativeCard>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <Txt v="h3" style={{ flex: 1 }}>
                {item.title || item.contactName || item.contactPhone || 'Contact not recorded'}
              </Txt>
              <WorkspaceTag
                tone={item.status === 'OPEN' ? 'success' : 'muted'}
                label={item.convertedAt ? 'Converted' : readableValue(item.intent || 'DEMAND')}
              />
            </View>
            <Txt>{item.localityNames.join(' · ')}</Txt>
            <Txt v="small" color="muted">
              {item.purpose || 'Purpose unknown'} · {item.bedrooms.length ? `${item.bedrooms.join('/')} ${item.roomKind || 'rooms'}` : 'Rooms unknown'}
            </Txt>
            <Txt>
              {item.minBudget != null ? formatINR(item.minBudget) : '—'} – {item.maxBudget != null ? formatINR(item.maxBudget) : '—'}
            </Txt>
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
              <Txt v="caption" color="muted">{`${item.minArea ?? 'Any'} – ${item.maxArea ?? 'Any'} ${item.areaUnit ? readableValue(item.areaUnit) : ''}`}</Txt>
            )}
            {!!item.notes && (
              <Txt v="small" color="muted">
                {item.notes}
              </Txt>
            )}
            {!!item.contactPhone && (
              <Button
                title={`Call ${item.contactPhone}`}
                variant="ghost"
                size="sm"
                onPress={() => Linking.openURL(`tel:${item.contactPhone}`).catch((error) => toast.error(errorMessage(error)))}
              />
            )}
            {canEdit && (
              <Button
                title="Review / edit"
                variant="secondary"
                size="sm"
                onPress={() => router.push({ pathname: '/requirement-edit', params: { id: item.id } } as any)}
              />
            )}
            {canDelete && (
              <Button
                size="sm"
                variant="ghost"
                title="Archive requirement"
                disabled={removal.isPending}
                onPress={() =>
                  Alert.alert('Archive this requirement?', undefined, [
                    { text: 'Keep', style: 'cancel' },
                    { text: 'Archive', style: 'destructive', onPress: () => removal.mutate(item.id) },
                  ])
                }
              />
            )}
            {(item.intent === 'DEMAND' || !item.intent) && <Button title="Find matches" variant="secondary" size="sm" onPress={() => setSelected(item.id)} />}
            {inventoryAllowed && item.intent === 'OFFER' && !item.convertedAt && item.status === 'OPEN' && (
              <Button
                title="Add reviewed offer to inventory"
                size="sm"
                loading={converting === item.id}
                disabled={!!converting}
                onPress={() =>
                  Alert.alert(
                    'Create inventory record?',
                    'Confirm the offered property purpose, locality and details first using Review / edit. This creates one independent inventory record and retains the original requirement.',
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
                          } catch (e) {
                            toast.error(errorMessage(e));
                          } finally {
                            setConverting(null);
                          }
                        },
                      },
                    ],
                  )
                }
              />
            )}
            {item.convertedAt && (
              <Txt v="caption" color="muted">
                Converted · original source retained
              </Txt>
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
