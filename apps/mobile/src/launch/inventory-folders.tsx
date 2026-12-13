import { canEditAssignedInventory } from '@brokeriq/shared';
import { PropertyGradeEditor } from '@/components/property-grade-editor';
import { CompactActionRail } from '@/components/compact-action-rail';
import { SectorDelegation } from '@/components/sector-delegation';
import { inventoryAccessNeedsRefresh, inventoryAccessRefreshInterval } from '@brokeriq/shared';
import { useInventoryAccessClock } from '@/lib/use-inventory-access-clock';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, FlatList, Linking, Pressable, ScrollView, Switch, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, ChevronRight, Folder, Search, SlidersHorizontal, Square, Building2, KeyRound, ClipboardList } from 'lucide-react-native';
import {
  hasDelegatedAccess,
  isAvailableInventoryGroup,
  inventoryPossessionLabel,
  inventoryCreatedLabel,
  inventoryAvailabilityDate,
  inventoryAvailabilityLabel,
  lastSurveyNoAnswer,
  normalizePropertyCode,
  type SurveyWhatsAppNote,
  inventoryDate,
  inventoryPrice,
  inventoryCardTitle,
  inventoryConfigurationLabel,
  readableValue,
  type InventoryFolder,
  type InventoryFolderMode,
  type InventoryFolders,
  type LedgerItem,
  type PagedLedger,
} from '@brokeriq/shared';
import { InlineLoader, LoadingArtwork } from '@/components/request-loader';
import { ListJumpControls, resultPage, useListJump } from '@/components/list-jump';
import { api, errorMessage, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { Button, Chip, ErrorView, IconBtn, Input, Row, Segmented, Sheet, Txt } from '@/ui';
import { BrokerScreen, NativeCard } from './screen';
import { NativeInventoryEntryActions } from './inventory-entry-actions';
import { NativeInventoryTabs } from './inventory-tabs';
import { NativeInventoryRecordActions } from './inventory-record-actions';
import { NativeInventoryBulkActions } from '@/launch/inventory-bulk-actions';
import { NativeInventoryFolderControls } from './inventory-folder-controls';
import { SurveyPhotoAction } from './survey-photo-action';
import { SurveyPhoneAction } from './survey-phone-action';
import { inventoryDateFilter } from '@brokeriq/shared';
import { InventoryHighlights, InventoryMediaThumbnail } from '@/components/inventory-highlights';
import { NativeInventoryFilterFields } from './inventory-filter-fields';

const initialFilters = { sector: '', minBudget: '', maxBudget: '', dateFrom: '', dateTo: '' };

export function NativeInventoryFolders({ initialMode = 'AVAILABLE' }: { initialMode?: 'AVAILABLE' | 'SURVEY' } = {}) {
  const { user } = useAuth();
  const { c } = useTheme();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const expanded = width >= 900;
  const [today, setToday] = useState(inventoryDate);
  const current = today.slice(0, 7);
  useEffect(() => {
    const timer = setInterval(() => setToday(inventoryDate()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const [mode, setMode] = useState<Exclude<InventoryFolderMode, 'REVIEW'>>(initialMode);
  const survey = mode === 'SURVEY';
  const [recordActions, setRecordActions] = useState<LedgerItem | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [surveyShelf, setSurveyShelf] = useState<'PENDING' | 'NO_ANSWER'>('PENDING');
  const [hideEmptyFolders, setHideEmptyFolders] = useState(false);
  const [selectedPath, setPath] = useState<InventoryFolder[]>([]);
  const kind = selectedPath[0]?.kind;
  const path = mode === 'AVAILABLE' && !kind && selectedPath.length && !isAvailableInventoryGroup(selectedPath[0]?.key) ? [] : selectedPath;
  const availableGroup = mode === 'AVAILABLE' && !kind && isAvailableInventoryGroup(path[0]?.key) ? path[0].key : undefined;
  useFocusEffect(
    useCallback(() => {
      if (!path.length && mode === initialMode) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        if (path.length) setPath(path.slice(0, -1));
        else setMode(initialMode);
        return true;
      });
      return () => back.remove();
    }, [initialMode, mode, path]),
  );
  const [search, setSearch] = useState('');
  const [openFilters, setOpenFilters] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>(initialFilters);
  const [draft, setDraft] = useState<Record<string, string>>(initialFilters);
  const sectors = useQuery({
    queryKey: ['ledger-sectors', user?.id, user?.organization?.id, mode],
    queryFn: () => api<{ sector: string }[]>('/inventory/sectors' + qs({ folderMode: mode })),
    enabled: !!user && openFilters,
  });
  const [busy, setBusy] = useState('');
  const term = useDebounced(search);
  const query = {
    ...filters,
    search: survey && !path.length && !normalizePropertyCode(term) ? '' : term,
    dateFrom: inventoryDateFilter(filters.dateFrom),
    dateTo: inventoryDateFilter(filters.dateTo, true),
    folderMode: mode,
    ...(mode === 'AVAILABLE' ? { availableView: 'TRANSACTION_SECTOR', availableGroup } : {}),
    surveyShelf: survey ? surveyShelf : undefined,
    ...(hideEmptyFolders ? { hideEmptyFolders: 'true' } : {}),
    currentInventory: mode === 'AVAILABLE' ? 'true' : undefined,
    ...(kind === 'CUSTOM'
      ? { customFolderId: path[0].key }
      : kind === 'SECTOR'
        ? { folderSector: path[0].key }
        : survey
          ? { folderSector: path[0]?.key }
          : term
            ? {}
            : mode === 'AVAILABLE'
              ? { folderSector: path[1]?.key, folderFurnishing: path[2]?.key }
              : { folderSector: path[0]?.key }),
  };
  const leaf = !!kind || Boolean(normalizePropertyCode(term)) || (!survey && Boolean(term)) || path.length === (mode === 'AVAILABLE' ? 3 : 1);
  const notes = useQuery({
    queryKey: ['survey-whatsapp-notes', user?.id],
    queryFn: () => api<SurveyWhatsAppNote[]>('/inventory/survey-notes'),
    enabled: survey && notesOpen && user?.role === 'BROKER_ADMIN',
  });
  const folders = useQuery({
    queryKey: ['inventory-folders', user?.id, today, query],
    queryFn: () => api<InventoryFolders>(`/inventory/folders${qs(query)}`),
    enabled: !!user && (!leaf || survey),
  });
  const jumpScope = JSON.stringify([query, user?.id, user?.organization?.id]);
  const [anchor, setAnchor] = useState({ scope: '', page: 1 });
  const startPage = anchor.scope === jumpScope ? anchor.page : 1;
  const scroll = useListJump();
  const list = useRef<FlatList<InventoryFolder | LedgerItem>>(null);

  const records = useInfiniteQuery({
    queryKey: ['inventory-folder-items', user?.id, today, query, startPage],
    queryFn: ({ pageParam }) => api<PagedLedger>(`/inventory${qs({ ...query, page: pageParam, pageSize: 30 })}`),
    initialPageParam: startPage,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: !!user && leaf,
    refetchInterval: (state) => inventoryAccessRefreshInterval(state.state.data?.pages.flatMap((page) => page.items) ?? []),
  });
  const active = leaf ? records : folders;
  const photoCounts = leaf ? records.data?.pages[0]?.photoCounts : folders.data?.photoCounts;
  const canEdit = hasDelegatedAccess(user, 'inventory', 'edit');
  const canCreate = hasDelegatedAccess(user, 'inventory', 'create');
  const surveySector = survey && path[0]?.key && path[0].key !== '__unset__' && kind !== 'CUSTOM' ? path[0].key : undefined;
  const surveyCustomFolderId = kind === 'CUSTOM' ? path[0].key : undefined;
  const cachedRecords = records.data?.pages.flatMap((page) => page.items) ?? [];
  const accessClock = useInventoryAccessClock(recordActions ? [...cachedRecords, recordActions] : cachedRecords);
  const expiredIds = new Set(cachedRecords.filter((item) => inventoryAccessNeedsRefresh(item, accessClock)).map((item) => item.id));
  const visibleRecords = cachedRecords.filter((item) => !expiredIds.has(item.id));
  const visibleRecordActions = recordActions && !inventoryAccessNeedsRefresh(recordActions, accessClock) ? recordActions : null;
  useEffect(() => {
    if (recordActions && !visibleRecordActions) setRecordActions(null);
  }, [recordActions, visibleRecordActions]);
  const rows: (InventoryFolder | LedgerItem)[] = leaf
    ? visibleRecords
    : [...(folders.data?.folders ?? []), ...(folders.data?.extraFolders ?? [])].filter(
        (folder) => !survey || !term || folder.label.toLowerCase().includes(term.toLowerCase()),
      );

  const bulkScope = JSON.stringify([user?.id, user?.organization?.id, query]);
  const [bulkSelection, setBulkSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const selecting = bulkSelection.scope === bulkScope;
  const selection = selecting ? bulkSelection.ids.filter((id) => !expiredIds.has(id)) : [];
  const select = (ids: string[]) => setBulkSelection({ scope: bulkScope, ids });
  const expiredSelection = bulkSelection.ids.filter((id) => expiredIds.has(id)).join('\0');
  useEffect(() => {
    if (expiredSelection) setBulkSelection((current) => ({ ...current, ids: current.ids.filter((id) => !expiredSelection.split('\0').includes(id)) }));
  }, [expiredSelection]);

  function setShelf(next: Exclude<InventoryFolderMode, 'REVIEW'>) {
    setMode(next);
    setPath([]);
  }

  async function markNoAnswer(item: LedgerItem) {
    if (!canEdit || item.canEdit === false || busy) return;
    setBusy(item.id);
    try {
      await api(`/inventory/${encodeURIComponent(item.id)}/survey-call`, { method: 'PATCH', body: { expectedRevision: item.revision } });
      await Promise.all(['inventory-folder-items', 'ledger-item', 'ledger'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      toast.success('No answer recorded. Property moved to No answer.');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy('');
    }
  }

  function moveToRent(item: LedgerItem) {
    if (busy) return;
    Alert.alert(
      'Mark rented out',
      item.publishedListing?.status === 'ACTIVE' ? 'This will withdraw the public listing.' : 'Move this property to its rented sector?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark rented out',
          onPress: async () => {
            setBusy(item.id);
            try {
              await api(`/inventory/${item.id}`, { method: 'PATCH', body: { availability: 'RENTED', status: 'RENTED', expectedRevision: item.revision } });
              await Promise.all(
                [
                  'inventory-folders',
                  'inventory-folder-items',
                  'ledger',
                  'ledger-item',
                  'ledger-stats',
                  'broker-today',
                  'agent-assignments',
                  'agent-assignment-records',
                ].map((key) => qc.invalidateQueries({ queryKey: [key] })),
              );
              toast.success('Marked as rented out');
            } catch (error) {
              toast.error(errorMessage(error));
            } finally {
              setBusy('');
            }
          },
        },
      ],
    );
  }

  const header = (
    <View style={{ gap: 8, paddingBottom: 4, paddingTop: 8 }}>
      <Row gap={8}>
        <Input
          icon={<Search size={18} color={c.muted} />}
          accessibilityLabel="Search inventory"
          placeholder="Search inventory"
          value={search}
          onChangeText={setSearch}
          containerStyle={{ flex: 1 }}
        />
        <IconBtn
          accessibilityLabel="Inventory filters and tools"
          onPress={() => {
            setDraft(filters);
            setOpenFilters(true);
          }}
        >
          <SlidersHorizontal size={20} color={c.fg} />
        </IconBtn>
        <NativeInventoryFolderControls
          compact
          onCreated={(folder) => setPath([{ key: folder.kind === 'CUSTOM' ? folder.id : folder.label, label: folder.label, kind: folder.kind, count: 0 }])}
        />
      </Row>
      <NativeInventoryTabs active="/broker/inventory" />
      <CompactActionRail
        accessibilityLabel="Inventory status"
        tabs
        actions={[
          {
            key: 'AVAILABLE',
            label: 'Available',
            icon: <Building2 size={17} color={mode === 'AVAILABLE' ? c.brand : c.muted} />,
            selected: mode === 'AVAILABLE',
            onPress: () => setShelf('AVAILABLE'),
          },
          {
            key: 'RENTED',
            label: 'Rented out',
            icon: <KeyRound size={17} color={mode === 'RENTED' ? c.brand : c.muted} />,
            selected: mode === 'RENTED',
            onPress: () => setShelf('RENTED'),
          },
          {
            key: 'SURVEY',
            label: 'Survey',
            icon: <ClipboardList size={17} color={mode === 'SURVEY' ? c.brand : c.muted} />,
            selected: mode === 'SURVEY',
            onPress: () => setShelf('SURVEY'),
          },
        ]}
      />

      {survey && (
        <Segmented
          value={surveyShelf}
          onChange={setSurveyShelf}
          options={[
            { value: 'PENDING', label: `Pending ${folders.data?.surveyCounts?.pending ?? ''}`.trim() },
            { value: 'NO_ANSWER', label: `No answer ${folders.data?.surveyCounts?.noAnswer ?? ''}`.trim() },
          ]}
        />
      )}
      {survey && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <SurveyPhotoAction allowed={canCreate} sector={surveySector} customFolderId={surveyCustomFolderId} />
          <SurveyPhoneAction allowed={canCreate} sector={surveySector} customFolderId={surveyCustomFolderId} />
        </View>
      )}
      {!leaf && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="Show only folders with properties"
          accessibilityState={{ checked: hideEmptyFolders }}
          onPress={() => setHideEmptyFolders((value) => !value)}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          {hideEmptyFolders ? <CheckSquare size={20} color={c.brand} /> : <Square size={20} color={c.muted} />}
          <Txt v="small" style={{ flex: 1 }}>
            Show only folders with properties
          </Txt>
        </Pressable>
      )}
      {survey && user?.role === 'BROKER_ADMIN' && (
        <Button title={notesOpen ? 'Hide WhatsApp notes' : 'WhatsApp notes'} variant="secondary" onPress={() => setNotesOpen(!notesOpen)} />
      )}
      {survey && notesOpen && user?.role === 'BROKER_ADMIN' && (
        <>
          {notes.isLoading && <Txt v="caption">Loading notes…</Txt>}
          {notes.isError && <Button title="Retry notes" variant="secondary" onPress={() => void notes.refetch()} />}
          {notes.data?.length === 0 && <Txt v="caption">No WhatsApp notes to review.</Txt>}
          {notes.data?.map((note) => (
            <Button
              key={note.id}
              variant="secondary"
              title={`${note.conversation.contactName || note.conversation.contactPhone || 'WhatsApp'} · ${note.state === 'REVIEW' ? 'Needs review' : 'No Survey match'} · ${note.body.slice(0, 80)}`}
              onPress={() => router.push(`/wa/${note.conversationId}`)}
            />
          ))}
        </>
      )}

      {!!path.length && (
        <Row gap={5} wrap>
          <Chip label={mode === 'AVAILABLE' ? 'Available' : readableValue(mode)} onPress={() => setPath([])} />
          {path.map((folder, index) => (
            <Chip key={folder.key} label={folder.label} onPress={() => setPath(path.slice(0, index + 1))} />
          ))}
        </Row>
      )}
      {canEdit && leaf && (
        <Button
          title={selecting ? 'Done selecting' : 'Select properties'}
          size="sm"
          variant="secondary"
          onPress={() => {
            if (selecting) setBulkSelection({ scope: '', ids: [] });
            else select([]);
          }}
        />
      )}
      {canEdit && leaf && selecting && (
        <NativeInventoryBulkActions
          key={bulkScope}
          selected={selection}
          onSelect={select}
          filters={query}
          count={records.data?.pages[0]?.total ?? 0}
          pageIds={rows.flatMap((row) => ('id' in row && row.canEdit !== false ? [row.id] : []))}
        />
      )}
    </View>
  );
  return (
    <BrokerScreen
      title={survey ? 'Survey' : 'Inventory'}
      toolbar={
        <NativeInventoryEntryActions
          compact
          survey={survey}
          params={{
            ...(mode === 'AVAILABLE' && availableGroup && path[1]?.key !== '__unset__' && path[1]?.key
              ? { sector: path[1].key }
              : (kind === 'SECTOR' || (survey && !kind)) && path[0]?.key && path[0].key !== '__unset__'
                ? { sector: path[0].key }
                : {}),
            ...(availableGroup === 'COMMERCIAL' ? { category: 'COMMERCIAL' } : availableGroup ? { purpose: availableGroup } : {}),
            ...(mode === 'AVAILABLE' && availableGroup && path[2]?.key ? { furnishing: path[2].key } : {}),
            ...(kind === 'CUSTOM' ? { customFolderId: path[0].key } : {}),
            makeAvailable: '1',
            directoryMonth: current,
          }}
        />
      }
    >
      <View style={{ flex: 1, flexDirection: expanded ? 'row' : 'column' }}>
        {expanded && (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ width: 300, flexGrow: 0, borderRightWidth: 1, borderRightColor: c.line }}
            contentContainerStyle={{ padding: 12 }}
          >
            {header}
          </ScrollView>
        )}
        <FlatList
          ref={list}
          onScroll={scroll.measure}
          scrollEventThrottle={64}
          style={{ flex: 1 }}
          data={rows}
          keyExtractor={(row) => ('id' in row ? row.id : row.key)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120, gap: 0 }}
          keyboardShouldPersistTaps="handled"
          refreshing={active.isRefetching}
          onRefresh={() => active.refetch()}
          onEndReached={() => {
            if (leaf && records.hasNextPage && !records.isFetchingNextPage) void records.fetchNextPage();
          }}
          ListHeaderComponent={expanded ? null : header}
          ListEmptyComponent={
            active.isError ? (
              <ErrorView error={active.error} onRetry={() => active.refetch()} />
            ) : active.isPending ? (
              <LoadingArtwork h={256} />
            ) : (
              <Txt color="muted" style={{ padding: 12 }}>
                {leaf ? 'No properties match this view.' : 'No folders match this view.'}
              </Txt>
            )
          }
          ListFooterComponent={leaf && records.isFetchingNextPage ? <InlineLoader style={{ padding: 12 }} /> : null}
          renderItem={({ item }) =>
            'id' in item ? (
              <NativeCard style={{ gap: 8, padding: 12, marginVertical: 5, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 14 }}>
                {selecting && canEdit && item.canEdit !== false && (
                  <Button
                    size="sm"
                    variant="secondary"
                    title={selection.includes(item.id) ? 'Deselect ' + item.propertyCode : 'Select ' + item.propertyCode}
                    onPress={() => select(selection.includes(item.id) ? selection.filter((id) => id !== item.id) : [...selection, item.id])}
                  />
                )}
                <Row gap={10} style={{ alignItems: 'flex-start' }}>
                  <InventoryMediaThumbnail item={item} />
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    {mode === 'AVAILABLE' && (inventoryAvailabilityDate(item) ?? '') > today && (
                      <Txt v="caption" color="brand">
                        {inventoryAvailabilityLabel(item)}
                      </Txt>
                    )}
                    {!survey && (
                      <Txt v="title" style={{ lineHeight: 24, paddingVertical: 1, includeFontPadding: true, flexShrink: 1 }}>
                        {inventoryPrice(item)}
                      </Txt>
                    )}
                    <Txt color="brand" v="bodyStrong" numberOfLines={2} onPress={() => router.push(`/inventory/${item.id}`)}>
                      {inventoryCardTitle(item)}
                    </Txt>
                    <Row gap={8} wrap>
                      <Txt v="caption" color="muted" style={{ flex: 1 }}>
                        {[inventoryConfigurationLabel(item), item.furnishing ? readableValue(item.furnishing) : null].filter(Boolean).join(' · ')}
                      </Txt>
                      {!survey && (
                        <Switch
                          accessibilityLabel={mode === 'AVAILABLE' ? 'Property is available' : 'Make property available'}
                          value={mode === 'AVAILABLE'}
                          disabled={!canEdit || item.canEdit === false || !!busy}
                          onValueChange={() =>
                            mode === 'AVAILABLE' ? moveToRent(item) : router.push({ pathname: '/inventory-edit', params: { id: item.id, makeAvailable: '1' } })
                          }
                        />
                      )}
                    </Row>
                  </View>
                  {!survey && <NativeInventoryRecordActions item={item} />}
                </Row>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <InventoryHighlights item={item} style={{ flex: 1 }} />
                  <PropertyGradeEditor item={item} />
                </View>
                <Txt v="caption" color="muted">
                  {inventoryCreatedLabel(item)} · {inventoryPossessionLabel(item)}
                </Txt>
                {survey && lastSurveyNoAnswer(item.notes) && (
                  <Txt v="caption" color="muted">
                    {lastSurveyNoAnswer(item.notes)}
                  </Txt>
                )}
                {survey && (
                  <Row wrap gap={8}>
                    {!!(item.contacts?.find((contact) => contact.phone)?.phone ?? item.ownerPhone) && (
                      <Button
                        title="Call contact"
                        size="sm"
                        variant="ghost"
                        onPress={() =>
                          void Linking.openURL(`tel:${item.contacts?.find((contact) => contact.phone)?.phone ?? item.ownerPhone}`).catch(() =>
                            toast.error('Unable to open phone'),
                          )
                        }
                      />
                    )}
                    <Button
                      title="Confirm availability"
                      size="sm"
                      variant="secondary"
                      disabled={(!canEdit && !canEditAssignedInventory(user, item)) || item.canEdit === false}
                      onPress={() => router.push({ pathname: '/inventory-edit', params: { id: item.id, makeAvailable: '1' } })}
                    />
                    <Button title="More" size="sm" variant="ghost" onPress={() => setRecordActions(item)} />
                  </Row>
                )}
                {user?.role === 'BROKER_AGENT' && ['LOCKED', 'EXPIRED', 'REJECTED', 'REVOKED'].includes(item.detailAccess ?? '') && (
                  <Button title="Request full details" size="sm" variant="ghost" onPress={() => router.push(`/inventory/${item.id}`)} />
                )}
              </NativeCard>
            ) : (
              <View>
                <NativeCard
                  style={{
                    paddingVertical: 12,
                    minHeight: 72,
                    paddingHorizontal: 12,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: c.line,
                    marginTop: 10,
                    backgroundColor: c.surface,
                    shadowOpacity: 0,
                    elevation: 0,
                  }}
                  onPress={() => setPath([...path, item])}
                >
                  <Row gap={12}>
                    <View style={{ width: 42, height: 42, backgroundColor: c.brandSoft, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }}>
                      <Folder size={20} color={c.brand} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt v="bodyStrong">{item.label}</Txt>
                      <Txt v="caption" color="muted">
                        {item.count} {item.count === 1 ? 'property' : 'properties'}
                      </Txt>
                    </View>
                    <ChevronRight size={18} color={c.fg} />
                  </Row>
                </NativeCard>
                {survey && surveyShelf === 'PENDING' && item.count > 0 && !path.length && item.kind !== 'CUSTOM' && (
                  <View style={{ alignItems: 'flex-end', paddingTop: 4 }}>
                    <SectorDelegation sector={item.key} scope="SURVEY_PENDING" />
                  </View>
                )}
              </View>
            )
          }
        />
        {scroll.visible && leaf && records.data && (
          <ListJumpControls
            onInteractionStart={scroll.hold}
            onInteractionEnd={scroll.release}
            onJump={(to) => {
              const total = records.data!.pages[0]?.totalPages ?? 1;
              const page = resultPage(to, Math.max(total, 1));
              if (page === startPage && to === 'bottom') list.current?.scrollToEnd({ animated: !scroll.reducedMotion });
              else {
                setAnchor({ scope: jumpScope, page });
                scroll.reset();
                list.current?.scrollToOffset({ offset: 0, animated: false });
              }
            }}
          />
        )}
      </View>
      <Sheet open={!!visibleRecordActions} onClose={() => setRecordActions(null)} title="Survey actions">
        {visibleRecordActions &&
          (() => {
            const item = visibleRecordActions;
            return (
              <View style={{ gap: 10 }}>
                <Button
                  title="No answer"
                  size="sm"
                  variant="ghost"
                  disabled={!canEdit || item.canEdit === false || !!busy}
                  onPress={() => void markNoAnswer(item)}
                />
                <Button
                  title="Mark rented out"
                  size="sm"
                  variant="ghost"
                  disabled={!canEdit || item.canEdit === false || !!busy}
                  onPress={() => moveToRent(item)}
                />
                <NativeInventoryRecordActions item={item} inline onOpen={() => setRecordActions(null)} />
              </View>
            );
          })()}
      </Sheet>
      <Sheet
        open={openFilters}
        onClose={() => setOpenFilters(false)}
        title="Inventory filters"
        footer={
          <Row gap={10}>
            <Button title="Reset filters" variant="secondary" style={{ flex: 1 }} onPress={() => setDraft(initialFilters)} />
            <Button
              title="Apply filters"
              style={{ flex: 1 }}
              onPress={() => {
                const from = inventoryDateFilter(draft.dateFrom);
                const to = inventoryDateFilter(draft.dateTo, true);
                if ((draft.dateFrom && !from) || (draft.dateTo && !to) || (from && to && from > to)) {
                  toast.error('Enter a valid record date range');
                  return;
                }
                setFilters(draft);
                setOpenFilters(false);
              }}
            />
          </Row>
        }
      >
        <Txt v="caption" color="muted">
          Browse properties with complete details. Review older or incomplete records in All Inventory.
        </Txt>
        {photoCounts && (
          <Row gap={12} wrap>
            <Txt v="caption">With photos: {photoCounts.withPhotos}</Txt>
            <Txt v="caption">Without photos: {photoCounts.withoutPhotos}</Txt>
          </Row>
        )}
        <NativeInventoryFilterFields
          filters={draft}
          setFilters={setDraft}
          sectors={sectors.data?.map(({ sector }) => sector) ?? []}
          canViewArchived={user?.role !== 'BROKER_AGENT'}
          dates={{ from: draft.dateFrom, to: draft.dateTo }}
          setDates={({ from, to }) => setDraft({ ...draft, dateFrom: from, dateTo: to })}
        />
      </Sheet>
    </BrokerScreen>
  );
}
