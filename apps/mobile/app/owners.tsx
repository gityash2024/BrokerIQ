import { LeaseOperationsPanel } from '@/components/owners/lease-operations';
import { RentProofPanel } from '@/components/owners/rent-proofs';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Linking, ScrollView, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  CalendarClock,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  IndianRupee,
  KeyRound,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react-native';
import {
  formatINR,
  formatUiDate,
  hasDelegatedAccess,
  whatsappLink,
  type OwnerRecord,
  type OwnerDetail as OwnerDetailRecord,
  type OwnerInventorySummary,
  type OwnerListingSummary,
  type LeaseRecord,
  type OwnersOverview,
} from '@brokeriq/shared';
import { accountScope, api, assertAccountContext, captureAccountContext, qs, type AccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFlag } from '@/lib/config';
import { showError, useApiMutation, useDebounced } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { useFormDraft } from '@/lib/use-form-draft';
import { FormDraftNotice } from '@/components/form-draft-notice';
import { leaseDaysLeft, leaseFormBody, leaseFormError, ownerFormError, type LeaseForm, type OwnerForm } from '@/components/owners/owner-form';
import { BrokerScreen } from '@/launch/screen';
import { Badge, Button, Card, Chip, Empty, ErrorView, IconBtn, IconTile, Input, Loader, PressableScale, Row, Screen, Segmented, Sheet, Txt } from '@/ui';

type PropertySummary = OwnerInventorySummary;
type Owner = OwnerRecord;
type Lease = LeaseRecord;
type Overview = OwnersOverview;
type LeaseFilter = 'ALL' | 'ACTIVE' | 'ENDING' | 'RENEWED' | 'ENDED';
type LinkSelection = { id: string; label: string; kind: 'inventory' | 'listing' } | null;

const invalidations = [['owners'], ['owner'], ['tenancies'], ['tenancy'], ['owners-overview']];
const propertyLabel = (item?: PropertySummary | null) =>
  item ? [item.propertyCode || 'Inventory property', item.sector, item.houseNo ? '#' + item.houseNo : null, item.unitLabel].filter(Boolean).join(' · ') : '';
const leaseProperty = (lease: Lease) => propertyLabel(lease.inventory) || lease.listing?.title || 'No property linked';
const asDate = (value: string) => formatUiDate(new Date(value));
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

function openExternal(url: string, context: AccountContext) {
  try {
    assertAccountContext(context);
    void Linking.openURL(url).catch(showError);
  } catch (error) {
    showError(error);
  }
}

function closeEditor(dirty: boolean, busy: boolean, close: () => void) {
  if (busy) return;
  if (!dirty) return close();
  Alert.alert('Keep this local draft and close?', 'Your changes have not been saved. The local draft stays in this workspace.', [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Close', onPress: close },
  ]);
}

function Action({
  title,
  label = title,
  icon,
  onPress,
  danger = false,
  disabled = false,
}: {
  title: string;
  label?: string;
  icon: ReactNode;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        paddingHorizontal: 4,
        paddingVertical: 5,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {icon}
      <Txt v="caption" color={danger ? c.danger : c.brand} style={{ textAlign: 'center', minWidth: 0 }}>
        {title}
      </Txt>
    </PressableScale>
  );
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 9 }}>
      <Txt v="bodyStrong">{title}</Txt>
      {children}
    </View>
  );
}
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <Txt v="caption" color="muted">
        {label}
      </Txt>
      <Txt translate={false} v="bodyStrong">
        {children || '—'}
      </Txt>
    </View>
  );
}
function LeaseBadge({ lease }: { lease: Lease }) {
  const { c } = useTheme();
  const left = leaseDaysLeft(lease.endDate);
  const label =
    lease.status !== 'ACTIVE'
      ? lease.status === 'RENEWED'
        ? 'Renewed'
        : 'Ended'
      : left === null
        ? 'Active'
        : left < 0
          ? 'Term overdue'
          : left === 0
            ? 'Ends today'
            : left <= 30
              ? 'Ends in ' + left + ' days'
              : 'Active';
  return (
    <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
      <Badge label={label} color={lease.status !== 'ACTIVE' ? c.muted : left !== null && left <= 30 ? c.warning : c.success} />
    </View>
  );
}

/** Scope/permission changes remount open sheets; old mutations keep their original account fence. */
export default function Owners() {
  const { user, ready } = useAuth();
  const context = captureAccountContext();
  return <OwnersWorkspace key={accountScope(user ?? undefined) + ':' + context.epoch} ready={ready} />;
}

function OwnersWorkspace({ ready }: { ready: boolean }) {
  const { c } = useTheme(),
    { user } = useAuth();
  const params = useLocalSearchParams<{ ownerId?: string; tenancyId?: string; leaseId?: string; focus?: string; tab?: string }>();
  const context = captureAccountContext(),
    scope = context.scope;
  const canView = !!user && hasDelegatedAccess(user, 'owners', 'view');
  const canCreate = canView && hasDelegatedAccess(user, 'owners', 'create');
  const canEdit = canView && hasDelegatedAccess(user, 'owners', 'view', 'edit');
  const canEnd = canView && hasDelegatedAccess(user, 'owners', 'view', 'delete');
  const canDeleteOwner = canEnd && ['BROKER_ADMIN', 'SUB_BROKER_ADMIN'].includes(user?.role ?? '');
  const reportsOn = useFlag('owner_reports'),
    rentOn = useFlag('rent_tracker'),
    inspectOn = useFlag('inspections');
  const [tab, setTab] = useState<'owners' | 'leases'>(params.tab === 'leases' || params.tenancyId || params.leaseId || params.focus ? 'leases' : 'owners');
  const [ownerSearch, setOwnerSearch] = useState(''),
    [leaseSearch, setLeaseSearch] = useState('');
  const ownerTerm = useDebounced(ownerSearch.trim());
  const [filter, setFilter] = useState<LeaseFilter>('ALL');
  const [ownerId, setOwnerId] = useState<string | null>(params.ownerId ?? null),
    [leaseId, setLeaseId] = useState<string | null>(params.tenancyId ?? params.leaseId ?? params.focus ?? null);
  const [editOwner, setEditOwner] = useState<Owner | 'new' | null>(null),
    [editLease, setEditLease] = useState<Lease | 'new' | null>(null);
  const [renewFor, setRenewFor] = useState<Lease | null>(null),
    [payFor, setPayFor] = useState<Lease | null>(null);
  const [ownerLimit, setOwnerLimit] = useState(25),
    [leaseLimit, setLeaseLimit] = useState(25);
  const { width, fontScale } = useWindowDimensions();
  const columns = width / Math.max(1, fontScale) >= 700;
  const owners = useQuery({
    queryKey: ['owners', scope, ownerTerm],
    queryFn: () => api<Owner[]>('/broker/owners' + qs({ q: ownerTerm || undefined }), { ownerContext: context }),
    enabled: ready && canView,
  });
  const leases = useQuery({
    queryKey: ['tenancies', scope],
    queryFn: () => api<Lease[]>('/broker/tenancies', { ownerContext: context }),
    enabled: ready && canView,
  });
  const overview = useQuery({
    queryKey: ['owners-overview', scope],
    queryFn: () => api<Overview>('/broker/owners/overview', { ownerContext: context }),
    enabled: ready && canView,
  });
  const refreshed = () => {
    void owners.refetch();
    void leases.refetch();
    void overview.refetch();
  };
  const remove = useApiMutation(
    ({ owner, ownerContext }: { owner: Owner; ownerContext: AccountContext }) => api('/broker/owners/' + owner.id, { method: 'DELETE', ownerContext }),
    { success: 'Owner deleted', invalidate: invalidations, onSuccess: () => setOwnerId(null) },
  );
  const end = useApiMutation(
    ({ lease, ownerContext }: { lease: Lease; ownerContext: AccountContext }) =>
      api('/broker/tenancies/' + lease.id, {
        method: 'PATCH',
        body: { status: 'ENDED', ...(lease.updatedAt ? { expectedUpdatedAt: lease.updatedAt } : {}) },
        ownerContext,
      }),
    { success: 'Lease ended. Its history is retained.', invalidate: invalidations, onSuccess: () => setLeaseId(null) },
  );
  const deleteOwner = (owner: Owner) => {
    const ownerContext = captureAccountContext();
    Alert.alert('Delete this owner contact?', 'Linked properties or any lease history prevent deletion.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove.mutate({ owner, ownerContext }) },
    ]);
  };
  const endLease = (lease: Lease) => {
    const ownerContext = captureAccountContext();
    Alert.alert('End this lease?', 'The lease history and existing records will be kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End lease', style: 'destructive', onPress: () => end.mutate({ lease, ownerContext }) },
    ]);
  };
  const matchingLeases = useMemo(
    () =>
      (leases.data ?? []).filter((item) => {
        const left = leaseDaysLeft(item.endDate);
        const matchesStatus = filter === 'ALL' || (filter === 'ENDING' ? item.status === 'ACTIVE' && left !== null && left <= 30 : item.status === filter);
        const text = [item.tenantName, item.tenantPhone, item.owner?.name, leaseProperty(item)].filter(Boolean).join(' ').toLowerCase();
        return matchesStatus && text.includes(leaseSearch.trim().toLowerCase());
      }),
    [leases.data, filter, leaseSearch],
  );
  const rows = tab === 'owners' ? owners : leases;
  const metric = (label: string, value: number | undefined, icon: ReactNode, onPress: () => void) => (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ flex: 1, minWidth: 0, gap: 4, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, borderRadius: 16, padding: 10 }}
    >
      <Row gap={5}>
        {icon}
        <Txt v="h3" translate={false}>
          {value === undefined ? '—' : String(value)}
        </Txt>
      </Row>
      <Txt v="caption" color="muted">
        {label}
      </Txt>
    </PressableScale>
  );
  return (
    <BrokerScreen title="Owners & leases" subtitle="Properties, tenants and lease terms" back compactHeader>
      <Screen edges={[]} refreshing={rows.isRefetching} onRefresh={refreshed} contentStyle={{ gap: 12, paddingTop: 4 }}>
        {!ready ? (
          <Loader />
        ) : !canView ? (
          <Empty icon={<KeyRound size={26} color={c.brand} />} title="Owners access required" text="Ask your Broker Admin for access to this workspace." />
        ) : (
          <>
            <Row align="stretch" gap={7}>
              {metric('Owners', overview.data?.owners, <UsersRound size={16} color={c.brand} />, () => setTab('owners'))}
              {metric('Active leases', overview.data?.activeLeases, <KeyRound size={16} color={c.brand} />, () => {
                setTab('leases');
                setFilter('ACTIVE');
              })}
              {metric('Review terms', overview.data?.endingWithin30Days, <CalendarClock size={16} color={c.warning} />, () => {
                setTab('leases');
                setFilter('ENDING');
              })}
            </Row>
            {overview.isError && <ErrorView error={overview.error} onRetry={() => void overview.refetch()} />}
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'owners', label: 'Owners', icon: <UsersRound size={16} color={c.brand} /> },
                { value: 'leases', label: 'Leases', icon: <KeyRound size={16} color={c.brand} /> },
              ]}
            />
            <Row gap={8}>
              <Input
                accessibilityLabel={tab === 'owners' ? 'Search owners' : 'Search leases'}
                placeholder={tab === 'owners' ? 'Name or mobile' : 'Tenant, owner or property'}
                value={tab === 'owners' ? ownerSearch : leaseSearch}
                onChangeText={(value) => {
                  if (tab === 'owners') {
                    setOwnerSearch(value);
                    setOwnerLimit(25);
                  } else {
                    setLeaseSearch(value);
                    setLeaseLimit(25);
                  }
                }}
                containerStyle={{ flex: 1, minWidth: 0 }}
              />
              {canCreate && (
                <Button
                  accessibilityLabel={tab === 'owners' ? 'Add owner' : 'Add lease'}
                  icon={<Plus size={20} color={c.onPrimary} />}
                  onPress={() => (tab === 'owners' ? setEditOwner('new') : setEditLease('new'))}
                  style={{ width: 48, paddingHorizontal: 0 }}
                />
              )}
            </Row>
            {tab === 'leases' && (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0 }}>
                  {(['ALL', 'ACTIVE', 'ENDING', 'RENEWED', 'ENDED'] as LeaseFilter[]).map((value) => (
                    <Chip
                      key={value}
                      label={
                        value === 'ALL'
                          ? 'All'
                          : value === 'ENDING'
                            ? 'Review terms'
                            : value === 'ACTIVE'
                              ? 'Active'
                              : value === 'RENEWED'
                                ? 'Renewed'
                                : 'Ended'
                      }
                      active={filter === value}
                      onPress={() => {
                        setFilter(value);
                        setLeaseLimit(25);
                      }}
                    />
                  ))}
                </ScrollView>
                {overview.data && (
                  <Txt v="caption" color="muted">
                    Agreed active rent: {formatINR(overview.data.monthlyRent)}/month. This is not verified collections.
                  </Txt>
                )}
              </>
            )}
            {rows.isError ? (
              <ErrorView error={rows.error} onRetry={() => void rows.refetch()} />
            ) : rows.isPending ? (
              <Loader />
            ) : tab === 'owners' ? (
              <>
                <Txt v="caption" color="muted" translate={false}>
                  {(owners.data?.length ?? 0) + ' owners listed'}
                </Txt>
                {!owners.data?.length ? (
                  <Empty
                    icon={<UserRound size={26} color={c.brand} />}
                    title={ownerTerm ? 'No matching owners' : 'No owners yet'}
                    text={
                      ownerTerm
                        ? 'Try another name or mobile number.'
                        : 'Add a contact, or record the owner on a property. Existing linked owner contacts are retained.'
                    }
                  />
                ) : (
                  <View style={{ flexDirection: columns ? 'row' : 'column', flexWrap: 'wrap', gap: 10 }}>
                    {owners.data.slice(0, ownerLimit).map((owner) => {
                      return (
                        <Card key={owner.id} style={{ width: columns ? '49%' : '100%', padding: 12, gap: 10 }}>
                          <PressableScale
                            accessibilityRole="button"
                            accessibilityLabel={'Open owner ' + owner.name}
                            onPress={() => setOwnerId(owner.id)}
                            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}
                          >
                            <IconTile size={38} icon={<UserRound size={20} color={c.brand} />} />
                            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                              <Txt v="bodyStrong" translate={false} numberOfLines={2}>
                                {owner.name}
                              </Txt>
                              <Txt v="small" color="muted" translate={false} numberOfLines={1}>
                                {owner.phone || 'Contact restricted'}
                              </Txt>
                            </View>
                            <ChevronRight size={18} color={c.muted} />
                          </PressableScale>
                          <Row wrap gap={6}>
                            <Badge
                              label={(owner._count?.inventoryItems ?? 0) + ' ' + ((owner._count?.inventoryItems ?? 0) === 1 ? 'property' : 'properties')}
                              color={c.brand}
                            />
                            {!!owner._count?.listings && <Badge label={owner._count.listings + ' listings'} color={c.muted} />}
                            {!!owner.tenancies?.[0] && <Badge label={'Next term ' + asDate(owner.tenancies[0].endDate)} color={c.muted} />}
                          </Row>
                          <Row gap={4} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 3 }}>
                            {owner.phone && (
                              <Action
                                title="Call"
                                label={'Call owner ' + owner.name}
                                icon={<Phone size={18} color={c.brand} />}
                                onPress={() => openExternal('tel:' + owner.phone, context)}
                              />
                            )}
                            {owner.phone && (
                              <Action
                                title="WhatsApp"
                                label={'WhatsApp owner ' + owner.name}
                                icon={<MessageCircle size={18} color={c.success} />}
                                onPress={() => openExternal(whatsappLink(owner.phone!, 'नमस्ते ' + owner.name + ' जी,'), context)}
                              />
                            )}
                            <Action
                              title="Details"
                              label={'Owner details for ' + owner.name}
                              icon={<MoreHorizontal size={18} color={c.brand} />}
                              onPress={() => setOwnerId(owner.id)}
                            />
                          </Row>
                        </Card>
                      );
                    })}
                  </View>
                )}
                {(owners.data?.length ?? 0) > ownerLimit && (
                  <Button title="Show more owners" variant="secondary" onPress={() => setOwnerLimit(ownerLimit + 25)} style={{ alignSelf: 'flex-start' }} />
                )}
              </>
            ) : (
              <>
                <Txt v="caption" color="muted" translate={false}>
                  {matchingLeases.length + ' matching leases'}
                </Txt>
                {!matchingLeases.length ? (
                  <Empty
                    icon={<KeyRound size={26} color={c.brand} />}
                    title={leaseSearch || filter !== 'ALL' ? 'No matching leases' : 'No leases yet'}
                    text="Rent deals retain their automatic lease flow. You can also add an existing lease without creating a duplicate property."
                  />
                ) : (
                  <View style={{ flexDirection: columns ? 'row' : 'column', flexWrap: 'wrap', gap: 10 }}>
                    {matchingLeases.slice(0, leaseLimit).map((lease) => (
                      <Card key={lease.id} style={{ width: columns ? '49%' : '100%', padding: 12, gap: 8 }}>
                        <PressableScale
                          accessibilityRole="button"
                          accessibilityLabel={'Open lease for ' + lease.tenantName}
                          onPress={() => setLeaseId(lease.id)}
                          style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-start' }}
                        >
                          <IconTile size={36} icon={<KeyRound size={18} color={c.brand} />} />
                          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                            <Txt v="bodyStrong" translate={false} numberOfLines={2}>
                              {lease.tenantName}
                            </Txt>
                            <LeaseBadge lease={lease} />
                          </View>
                          <ChevronRight size={18} color={c.muted} />
                        </PressableScale>
                        <Txt v="small" color="muted" numberOfLines={2} translate={false}>
                          {leaseProperty(lease)}
                        </Txt>
                        <Row wrap justify="space-between">
                          <Txt v="bodyStrong" translate={false}>
                            {formatINR(lease.rent)}/month
                          </Txt>
                          <Txt v="caption" color="muted" translate={false}>
                            {asDate(lease.startDate) + ' → ' + asDate(lease.endDate)}
                          </Txt>
                        </Row>
                        <Row gap={4} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 3 }}>
                          {lease.status === 'ACTIVE' && rentOn && (
                            <Action
                              title="Rent"
                              label={'Record rent for ' + lease.tenantName}
                              icon={<IndianRupee size={18} color={c.brand} />}
                              onPress={() => setPayFor(lease)}
                            />
                          )}
                          {lease.status === 'ACTIVE' && inspectOn && (
                            <Action
                              title="Checklist"
                              icon={<ClipboardCheck size={18} color={c.brand} />}
                              onPress={() => router.push('/inspection/' + lease.id)}
                            />
                          )}
                          <Action
                            title="Details"
                            label={'Lease details for ' + lease.tenantName}
                            icon={<MoreHorizontal size={18} color={c.brand} />}
                            onPress={() => setLeaseId(lease.id)}
                          />
                        </Row>
                      </Card>
                    ))}
                  </View>
                )}
                {matchingLeases.length > leaseLimit && (
                  <Button title="Show more leases" variant="secondary" onPress={() => setLeaseLimit(leaseLimit + 25)} style={{ alignSelf: 'flex-start' }} />
                )}
              </>
            )}
            <OwnerDetail
              id={ownerId}
              scope={scope}
              onClose={() => setOwnerId(null)}
              canEdit={canEdit}
              canDelete={canDeleteOwner}
              reportsOn={reportsOn}
              onEdit={(owner) => {
                setOwnerId(null);
                setEditOwner(owner);
              }}
              onDelete={deleteOwner}
              deleting={remove.isPending}
              onLease={(id) => {
                setOwnerId(null);
                setLeaseId(id);
              }}
            />
            <LeaseDetail
              id={leaseId}
              scope={scope}
              onClose={() => setLeaseId(null)}
              canEdit={canEdit}
              canEnd={canEnd}
              rentOn={rentOn}
              inspectOn={inspectOn}
              ending={end.isPending}
              onEdit={(lease) => {
                setLeaseId(null);
                setEditLease(lease);
              }}
              onRenew={(lease) => {
                setLeaseId(null);
                setRenewFor(lease);
              }}
              onEnd={endLease}
              onRent={(lease) => {
                setLeaseId(null);
                setPayFor(lease);
              }}
            />
            {editOwner && canCreate && editOwner === 'new' && <OwnerEditor onClose={() => setEditOwner(null)} />}
            {editOwner && canEdit && editOwner !== 'new' && <OwnerEditor owner={editOwner} onClose={() => setEditOwner(null)} />}
            {editLease && canCreate && editLease === 'new' && <LeaseEditor owners={owners.data ?? []} onClose={() => setEditLease(null)} />}
            {editLease && canEdit && editLease !== 'new' && !editLease.privacyRestricted && (
              <LeaseEditor lease={editLease} owners={owners.data ?? []} onClose={() => setEditLease(null)} />
            )}
            {renewFor && canEdit && <RenewSheet lease={renewFor} onClose={() => setRenewFor(null)} />}
            {payFor && rentOn && <RentPaidSheet tenancy={payFor} onClose={() => setPayFor(null)} />}
          </>
        )}
      </Screen>
    </BrokerScreen>
  );
}

function OwnerDetail({
  id,
  scope,
  onClose,
  canEdit,
  canDelete,
  reportsOn,
  onEdit,
  onDelete,
  deleting,
  onLease,
}: {
  id: string | null;
  scope: string;
  onClose: () => void;
  canEdit: boolean;
  canDelete: boolean;
  reportsOn: boolean;
  onEdit: (owner: Owner) => void;
  onDelete: (owner: Owner) => void;
  deleting: boolean;
  onLease: (id: string) => void;
}) {
  const { c } = useTheme(),
    context = captureAccountContext();
  const q = useQuery({
    queryKey: ['owner', scope, id],
    queryFn: () => api<OwnerDetailRecord>('/broker/owners/' + encodeURIComponent(id!), { ownerContext: context }),
    enabled: !!id,
    refetchInterval: 15000,
  });
  const owner = q.isError ? undefined : q.data;
  const removable = !!owner && !owner.privacyRestricted && !(owner.listings?.length || owner.inventoryItems?.length || owner.tenancies?.length);
  return (
    <Sheet open={!!id} onClose={onClose} title="Owner details" full icon={<UserRound size={20} color={c.brand} />}>
      {q.isError ? (
        <ErrorView error={q.error} onRetry={() => void q.refetch()} />
      ) : !owner ? (
        <Loader />
      ) : (
        <>
          <View style={{ gap: 5 }}>
            <Txt v="h3" translate={false}>
              {owner.name}
            </Txt>
            <Txt translate={false} color="muted">
              {owner.phone || 'Contact restricted'}
            </Txt>
            {!!owner.email && (
              <Txt translate={false} color="muted">
                {owner.email}
              </Txt>
            )}
          </View>
          <Row wrap gap={6}>
            {canEdit && <Button title="Edit" size="sm" variant="secondary" icon={<Edit3 size={16} color={c.brand} />} onPress={() => onEdit(owner)} />}
            {canDelete && removable && (
              <Button
                title="Delete"
                size="sm"
                variant="ghost"
                color={c.danger}
                loading={deleting}
                icon={<Trash2 size={16} color={c.danger} />}
                onPress={() => onDelete(owner)}
              />
            )}
          </Row>
          {reportsOn && !owner.privacyRestricted && owner.canManageReportLink !== false && <OwnerReportActions key={owner.id} owner={owner} scope={scope} />}
          {!!owner.notes && (
            <Section title="Notes">
              <Txt translate={false} color="muted">
                {owner.notes}
              </Txt>
            </Section>
          )}
          {!!owner.tags?.length && (
            <Row wrap>
              {owner.tags.map((tag, index) => (
                <Badge key={tag + index} label={tag} color={c.brand} />
              ))}
            </Row>
          )}
          <Section title="Properties">
            {!owner.listings?.length && !owner.inventoryItems?.length ? (
              <Txt v="small" color="muted">
                No linked properties.
              </Txt>
            ) : (
              <>
                {owner.inventoryItems?.map((item) => (
                  <Card
                    key={item.id}
                    onPress={() => {
                      onClose();
                      router.push('/inventory/' + item.id);
                    }}
                    style={{ padding: 10 }}
                  >
                    <Row>
                      <Building2 size={18} color={c.brand} />
                      <Txt translate={false} style={{ flex: 1, minWidth: 0 }}>
                        {propertyLabel(item)}
                      </Txt>
                      <ChevronRight size={18} color={c.muted} />
                    </Row>
                  </Card>
                ))}
                {owner.listings?.map((item) => (
                  <Card
                    key={item.id}
                    onPress={
                      item.slug
                        ? () => {
                            onClose();
                            router.push('/property/' + item.slug);
                          }
                        : undefined
                    }
                    style={{ padding: 10 }}
                  >
                    <Row>
                      <Building2 size={18} color={c.brand} />
                      <Txt translate={false} style={{ flex: 1, minWidth: 0 }}>
                        {item.title}
                      </Txt>
                      <ChevronRight size={18} color={c.muted} />
                    </Row>
                  </Card>
                ))}
              </>
            )}
          </Section>
          <Section title="Lease history">
            {!owner.tenancies?.length ? (
              <Txt v="small" color="muted">
                No lease history recorded.
              </Txt>
            ) : (
              owner.tenancies.map((lease) => (
                <Card key={lease.id} onPress={() => onLease(lease.id)} style={{ padding: 10, gap: 6 }}>
                  <Txt v="bodyStrong" translate={false}>
                    {lease.tenantName}
                  </Txt>
                  <LeaseBadge lease={lease} />
                  <Txt v="small" color="muted" translate={false}>
                    {formatINR(lease.rent) + '/month · ' + asDate(lease.startDate) + ' → ' + asDate(lease.endDate)}
                  </Txt>
                </Card>
              ))
            )}
          </Section>
        </>
      )}
    </Sheet>
  );
}

function OwnerReportActions({ owner, scope }: { owner: Owner; scope: string }) {
  const context = captureAccountContext();
  const key = ['owner-report-link', scope, owner.id];
  const path = '/broker/owners/' + encodeURIComponent(owner.id);
  const report = useQuery({
    queryKey: key,
    queryFn: () => api<{ url: string | null; expiresAt: string | null; weeklyReport: boolean }>(path + '/report-link', { ownerContext: context }),
  });
  const [days, setDays] = useState(7);
  const create = useApiMutation(() => api(path + '/report-link', { method: 'POST', body: { expiresInDays: days }, ownerContext: context }), {
    success: 'Report link created',
    invalidate: [key],
  });
  const revoke = useApiMutation(() => api(path + '/report-link', { method: 'DELETE', ownerContext: context }), {
    success: 'Report link revoked',
    invalidate: [key],
  });
  const weekly = useApiMutation((on: boolean) => api(path + '/weekly-report', { method: 'PUT', body: { on }, ownerContext: context }), {
    success: 'Weekly email setting updated',
    invalidate: [key],
  });
  if (report.isError) return <ErrorView error={report.error} onRetry={() => report.refetch()} />;
  if (report.isPending) return <Loader />;
  const { url, expiresAt, weeklyReport } = report.data;
  return (
    <Section title="Owner report">
      {url && expiresAt && (
        <Txt v="small" color="muted">
          Expires {asDate(expiresAt)}
        </Txt>
      )}
      <Row wrap gap={6}>
        {[1, 7, 14, 30].map((option) => (
          <Chip key={option} label={option + (option === 1 ? ' day' : ' days')} active={days === option} onPress={() => setDays(option)} />
        ))}
      </Row>
      <Row wrap gap={6}>
        <Button
          size="sm"
          variant="secondary"
          title={url ? 'Replace report link' : 'Create report link'}
          loading={create.isPending}
          onPress={() => create.mutate(undefined)}
        />
        {!!url && !!owner.phone && (
          <Button
            size="sm"
            variant="whatsapp"
            title="Send to owner"
            onPress={() => void openExternal(whatsappLink(owner.phone, 'Your BrokerIQ property report: ' + url), context)}
          />
        )}
        {!!url && <Button size="sm" variant="ghost" title="Revoke link" loading={revoke.isPending} onPress={() => revoke.mutate(undefined)} />}
      </Row>
      {!!owner.email || weeklyReport ? (
        <Button
          size="sm"
          variant="secondary"
          title={weeklyReport ? 'Disable weekly email' : 'Enable weekly email'}
          loading={weekly.isPending}
          onPress={() =>
            weeklyReport
              ? weekly.mutate(false)
              : Alert.alert('Enable weekly email?', 'Enable this when the owner has agreed to receive the property report by email.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Enable', onPress: () => weekly.mutate(true) },
                ])
          }
        />
      ) : (
        <Txt v="caption" color="muted">
          Add the owner's email to enable weekly reports.
        </Txt>
      )}
    </Section>
  );
}

function LeaseDetail({
  id,
  scope,
  onClose,
  canEdit,
  canEnd,
  rentOn,
  inspectOn,
  ending,
  onEdit,
  onRenew,
  onEnd,
  onRent,
}: {
  id: string | null;
  scope: string;
  onClose: () => void;
  canEdit: boolean;
  canEnd: boolean;
  rentOn: boolean;
  inspectOn: boolean;
  ending: boolean;
  onEdit: (lease: Lease) => void;
  onRenew: (lease: Lease) => void;
  onEnd: (lease: Lease) => void;
  onRent: (lease: Lease) => void;
}) {
  const { c } = useTheme(),
    context = captureAccountContext();
  const q = useQuery({
    queryKey: ['tenancy', scope, id],
    queryFn: () => api<Lease>('/broker/tenancies/' + encodeURIComponent(id!), { ownerContext: context }),
    enabled: !!id,
    refetchInterval: 15000,
  });
  const lease = q.isError ? undefined : q.data;
  const agreementOn = useFlag('rent_agreement');
  const rentProofOn = useFlag('rent_tracker');
  return (
    <Sheet open={!!id} onClose={onClose} title="Lease details" full icon={<KeyRound size={20} color={c.brand} />}>
      {q.isError ? (
        <ErrorView error={q.error} onRetry={() => void q.refetch()} />
      ) : !lease ? (
        <Loader />
      ) : (
        <>
          <Txt v="h3" translate={false}>
            {lease.tenantName}
          </Txt>
          <LeaseBadge lease={lease} />
          <Txt v="small" color="muted" translate={false}>
            {leaseProperty(lease)}
          </Txt>
          <Row gap={12} align="flex-start">
            <Fact label="Monthly rent">{formatINR(lease.rent)}</Fact>
            <Fact label="Owner">{lease.owner?.name}</Fact>
          </Row>
          <Row gap={12} align="flex-start">
            <Fact label="Starts">{asDate(lease.startDate)}</Fact>
            <Fact label="Ends">{asDate(lease.endDate)}</Fact>
          </Row>
          {!!lease.tenantPhone && (
            <Row wrap>
              <Button
                title="Call tenant"
                size="sm"
                variant="secondary"
                icon={<Phone size={16} color={c.brand} />}
                onPress={() => openExternal('tel:' + lease.tenantPhone, context)}
              />
              <Button
                title="WhatsApp"
                size="sm"
                variant="secondary"
                icon={<MessageCircle size={16} color={c.brand} />}
                onPress={() => openExternal(whatsappLink(lease.tenantPhone!, 'नमस्ते ' + lease.tenantName + ' जी,'), context)}
              />
            </Row>
          )}
          {!!lease.tenantEmail && <Fact label="Tenant email">{lease.tenantEmail}</Fact>}
          {!!lease.rentDueDay && <Fact label="Rent due day">{String(lease.rentDueDay)}</Fact>}
          {!!lease.notes && (
            <Section title="Notes">
              <Txt translate={false} color="muted">
                {lease.notes}
              </Txt>
            </Section>
          )}
          {(lease.inventory || lease.listing) && (
            <Button
              title="Open property"
              variant="secondary"
              icon={<Building2 size={17} color={c.brand} />}
              style={{ alignSelf: 'flex-start' }}
              onPress={() =>
                lease.inventory ? router.push('/inventory/' + lease.inventory.id) : lease.listing && router.push('/property/' + lease.listing.slug)
              }
            />
          )}
          <LeaseOperationsPanel leaseId={lease.id} />
          {rentProofOn && <RentProofPanel leaseId={lease.id} workspace="broker" />}
          {!!lease.terms && (
            <Section title="Agreed terms">
              {lease.terms.deposit != null && <Fact label="Deposit">{formatINR(lease.terms.deposit)}</Fact>}
              {lease.terms.noticeDays != null && <Fact label="Notice days">{String(lease.terms.noticeDays)}</Fact>}
              {lease.terms.lockInEndDate && <Fact label="Lock-in until">{asDate(lease.terms.lockInEndDate)}</Fact>}
              {[lease.terms.paymentTerms, lease.terms.utilityTerms, lease.terms.maintenanceTerms].filter(Boolean).map((term, i) => (
                <Txt key={i} translate={false} color="muted">
                  {term}
                </Txt>
              ))}
            </Section>
          )}
          {lease.status === 'ACTIVE' && !lease.privacyRestricted ? (
            <Section title="Next steps">
              <Row wrap gap={7}>
                {agreementOn && (
                  <Button
                    title="Create rent agreement"
                    size="sm"
                    variant="secondary"
                    onPress={() => router.push({ pathname: '/agreements/new', params: { lease: lease.id } })}
                  />
                )}
                {rentOn && <Button title="Record rent" size="sm" icon={<IndianRupee size={16} color={c.onPrimary} />} onPress={() => onRent(lease)} />}
                {inspectOn && (
                  <Button
                    title="Checklist"
                    size="sm"
                    variant="secondary"
                    icon={<ClipboardCheck size={16} color={c.brand} />}
                    onPress={() => router.push('/inspection/' + lease.id)}
                  />
                )}
                {canEdit && (
                  <Button title="Renew term" size="sm" variant="secondary" icon={<RefreshCw size={16} color={c.brand} />} onPress={() => onRenew(lease)} />
                )}
                {canEdit && (
                  <Button title="Edit lease" size="sm" variant="secondary" icon={<Edit3 size={16} color={c.brand} />} onPress={() => onEdit(lease)} />
                )}
                {canEnd && <Button title="End lease" size="sm" variant="ghost" color={c.danger} loading={ending} onPress={() => onEnd(lease)} />}
              </Row>
              <Txt v="caption" color="muted">
                Renewal creates the next term and retains this lease. Ended and renewed history remains available.
              </Txt>
            </Section>
          ) : (
            <Txt v="small" color="muted">
              This term is retained as history. It cannot be renewed or ended again.
            </Txt>
          )}
        </>
      )}
    </Sheet>
  );
}

function OwnerEditor({ owner, onClose }: { owner?: Owner; onClose: () => void }) {
  const initial = { name: owner?.name ?? '', phone: owner?.phone ?? '', email: owner?.email ?? '', notes: owner?.notes ?? '' };
  const [form, setForm] = useState<OwnerForm>(initial),
    [context] = useState(captureAccountContext);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const draft = useFormDraft('owner:' + (owner?.id ?? 'new'), form, dirty, owner?.updatedAt ?? null, setForm);
  const error = ownerFormError(form);
  const save = useApiMutation(
    () =>
      api<Owner>('/broker/owners' + (owner ? '/' + owner.id : ''), {
        method: owner ? 'PATCH' : 'POST',
        body: {
          ...form,
          name: form.name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim() || null,
          notes: owner?.privacyRestricted ? undefined : form.notes || null,
          ...(owner?.updatedAt ? { expectedUpdatedAt: owner.updatedAt } : {}),
        },
        ownerContext: context,
      }),
    {
      success: owner ? 'Owner updated' : 'Owner added',
      invalidate: invalidations,
      onSuccess: () => {
        void draft
          .clear()
          .finally(onClose)
          .catch(() => undefined);
      },
    },
  );
  return (
    <Sheet
      open
      title={owner ? 'Edit owner' : 'Add owner'}
      onClose={() => closeEditor(dirty, save.isPending, onClose)}
      footer={
        <Button
          title={owner ? 'Save changes' : 'Add owner'}
          loading={save.isPending}
          disabled={!!error || !draft.ready || !!draft.savedDraft || !!draft.error}
          onPress={() => save.mutate(undefined)}
        />
      }
    >
      <FormDraftNotice
        draft={draft}
        details={
          <>
            <Txt translate={false}>{draft.savedDraft?.value.name}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.phone}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.email}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.notes}</Txt>
          </>
        }
      />
      <Input label="Name" value={form.name} maxLength={80} editable={!save.isPending} onChangeText={(name) => setForm({ ...form, name })} />
      <Input label="Mobile" value={form.phone} keyboardType="phone-pad" editable={!save.isPending} onChangeText={(phone) => setForm({ ...form, phone })} />
      <Input
        label="Email (optional)"
        value={form.email}
        keyboardType="email-address"
        autoCapitalize="none"
        editable={!save.isPending}
        onChangeText={(email) => setForm({ ...form, email })}
      />
      {!owner?.privacyRestricted && (
        <Input
          label="Notes (optional)"
          value={form.notes}
          multiline
          maxLength={2000}
          editable={!save.isPending}
          onChangeText={(notes) => setForm({ ...form, notes })}
        />
      )}
      {dirty && !!error && (
        <Txt v="caption" color="danger" accessibilityRole="alert">
          {error}
        </Txt>
      )}
      {save.isError && <ErrorView error={save.error} />}
    </Sheet>
  );
}

function InventoryPicker({
  value,
  onChange,
  disabled,
  ownerId,
}: {
  value: LinkSelection;
  onChange: (value: LinkSelection) => void;
  disabled: boolean;
  ownerId?: string;
}) {
  const { c } = useTheme(),
    context = captureAccountContext();
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const q = useQuery({
    queryKey: ['owners-property-options', context.scope, term, ownerId],
    queryFn: () =>
      api<{ inventory: OwnerInventorySummary[]; listings: OwnerListingSummary[] }>(
        '/broker/owners/properties' + qs({ search: term, ownerId: ownerId || undefined }),
        { ownerContext: context },
      ),
    enabled: open,
  });
  const options = q.isError
    ? []
    : [
        ...(q.data?.inventory ?? []).map((x) => ({ id: x.id, label: propertyLabel(x), kind: 'inventory' as const })),
        ...(q.data?.listings ?? []).map((x) => ({ id: x.id, label: x.title, kind: 'listing' as const })),
      ];
  return (
    <View style={{ gap: 5 }}>
      <Txt v="caption" color="muted">
        Property (optional)
      </Txt>
      <Row>
        <Txt v="small" translate={false} style={{ flex: 1, minWidth: 0 }}>
          {value?.label ?? 'No property linked'}
        </Txt>
        <Button title="Choose" size="sm" variant="secondary" disabled={disabled} onPress={() => setOpen(true)} />
        {!!value && (
          <IconBtn accessibilityLabel="Clear linked property" disabled={disabled} onPress={() => onChange(null)}>
            <X size={17} color={c.muted} />
          </IconBtn>
        )}
      </Row>
      <Sheet open={open} title="Choose property" onClose={() => setOpen(false)}>
        <Input label="Search properties" value={search} onChangeText={setSearch} />
        {q.isError ? (
          <ErrorView error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <Loader />
        ) : !options.length ? (
          <Txt color="muted">No matching authorized properties.</Txt>
        ) : (
          options.map((item) => (
            <Card
              key={item.kind + item.id}
              onPress={() => {
                onChange(item);
                setOpen(false);
              }}
              style={{ padding: 10 }}
            >
              <Txt translate={false} v="bodyStrong">
                {item.label}
              </Txt>
              <Txt v="caption" color="muted">
                {item.kind === 'inventory' ? 'Inventory' : 'Published listing'}
              </Txt>
            </Card>
          ))
        )}
      </Sheet>
    </View>
  );
}

function LeaseEditor({ lease, owners, onClose }: { lease?: Lease; owners: Owner[]; onClose: () => void }) {
  const { user } = useAuth();
  const initial: LeaseForm = {
    tenantName: lease?.tenantName ?? '',
    tenantPhone: lease?.tenantPhone ?? '',
    rent: lease ? String(lease.rent) : '',
    startDate: lease?.startDate.slice(0, 10) ?? today(),
    endDate: lease?.endDate.slice(0, 10) ?? '',
    notes: lease?.notes ?? '',
    ownerId: lease?.ownerId ?? '',
    inventoryId: lease?.inventoryId ?? '',
    listingId: lease?.listingId ?? '',
    tenantEmail: lease?.tenantEmail ?? '',
    rentDueDay: lease?.rentDueDay == null ? '' : String(lease.rentDueDay),
    deposit: lease?.terms?.deposit == null ? '' : String(lease.terms.deposit),
    noticeDays: lease?.terms?.noticeDays == null ? '' : String(lease.terms.noticeDays),
    lockInEndDate: lease?.terms?.lockInEndDate?.slice(0, 10) ?? '',
    paymentTerms: lease?.terms?.paymentTerms ?? '',
    utilityTerms: lease?.terms?.utilityTerms ?? '',
    maintenanceTerms: lease?.terms?.maintenanceTerms ?? '',
  };
  const [form, setForm] = useState(initial),
    [context] = useState(captureAccountContext),
    [ownerPicker, setOwnerPicker] = useState(false);
  const [property, setProperty] = useState<LinkSelection>(
    lease?.inventory ? { id: lease.inventory.id, label: propertyLabel(lease.inventory), kind: 'inventory' } : null,
  );
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const draft = useFormDraft('lease:' + (lease?.id ?? 'new'), form, dirty, lease?.updatedAt ?? null, (value) => {
    setForm(value);
    setProperty(value.inventoryId ? { id: value.inventoryId, label: 'Linked inventory property', kind: 'inventory' } : null);
  });
  const error = leaseFormError(form, !!lease);
  const save = useApiMutation(
    () =>
      api<Lease>('/broker/tenancies' + (lease ? '/' + lease.id : ''), {
        method: lease ? 'PATCH' : 'POST',
        body: { ...leaseFormBody(form, !!lease), ...(lease?.updatedAt ? { expectedUpdatedAt: lease.updatedAt } : {}) },
        ownerContext: context,
      }),
    {
      success: lease ? 'Lease updated' : 'Lease added',
      invalidate: invalidations,
      onSuccess: () => {
        void draft
          .clear()
          .finally(onClose)
          .catch(() => undefined);
      },
    },
  );
  return (
    <Sheet
      open
      full
      title={lease ? 'Edit lease' : 'Add lease'}
      onClose={() => closeEditor(dirty, save.isPending, onClose)}
      footer={
        <Button
          title={lease ? 'Save changes' : 'Add lease'}
          loading={save.isPending}
          disabled={!!error || !draft.ready || !!draft.savedDraft || !!draft.error}
          onPress={() => save.mutate(undefined)}
        />
      }
    >
      <FormDraftNotice
        draft={draft}
        details={
          <>
            <Txt translate={false}>{draft.savedDraft?.value.tenantName}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.rent}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.startDate}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.endDate}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.notes}</Txt>
          </>
        }
      />
      {!lease && (
        <>
          <View style={{ gap: 5 }}>
            <Txt v="caption" color="muted">
              Owner (optional)
            </Txt>
            <Row>
              <Txt v="small" translate={false} style={{ flex: 1, minWidth: 0 }}>
                {owners.find((o) => o.id === form.ownerId)?.name ?? (form.ownerId ? 'Linked owner' : 'Use linked property owner')}
              </Txt>
              <Button title="Choose" variant="secondary" size="sm" disabled={save.isPending} onPress={() => setOwnerPicker(true)} />
              {!!form.ownerId && <Button title="Clear" size="sm" variant="ghost" onPress={() => setForm({ ...form, ownerId: '' })} />}
            </Row>
          </View>
          {hasDelegatedAccess(user, 'inventory', 'view') && (
            <InventoryPicker
              value={property}
              ownerId={form.ownerId}
              disabled={save.isPending}
              onChange={(value) => {
                setProperty(value);
                setForm({ ...form, inventoryId: value?.kind === 'inventory' ? value.id : '', listingId: value?.kind === 'listing' ? value.id : '' });
              }}
            />
          )}
          <Sheet open={ownerPicker} title="Choose owner" onClose={() => setOwnerPicker(false)}>
            {!owners.length ? (
              <Txt color="muted">Add an owner first, or leave the owner link blank.</Txt>
            ) : (
              owners.map((owner) => (
                <Card
                  key={owner.id}
                  onPress={() => {
                    setForm({ ...form, ownerId: owner.id });
                    setOwnerPicker(false);
                  }}
                  style={{ padding: 10 }}
                >
                  <Txt v="bodyStrong" translate={false}>
                    {owner.name}
                  </Txt>
                  <Txt v="caption" color="muted" translate={false}>
                    {owner.phone}
                  </Txt>
                </Card>
              ))
            )}
          </Sheet>
        </>
      )}
      <Input
        label="Tenant name"
        value={form.tenantName}
        maxLength={80}
        editable={!save.isPending}
        onChangeText={(tenantName) => setForm({ ...form, tenantName })}
      />
      <Input
        label="Tenant mobile (optional)"
        value={form.tenantPhone}
        keyboardType="phone-pad"
        editable={!save.isPending}
        onChangeText={(tenantPhone) => setForm({ ...form, tenantPhone })}
      />
      <Input
        label="Monthly rent (₹)"
        value={form.rent}
        keyboardType="decimal-pad"
        editable={!save.isPending}
        onChangeText={(rent) => setForm({ ...form, rent: rent.replace(/[^\d.]/g, '') })}
      />
      <Input
        dateMode="date"
        label="Start date"
        value={form.startDate}
        editable={!save.isPending}
        onChangeText={(startDate) => setForm({ ...form, startDate })}
      />
      <Input
        dateMode="date"
        label={lease ? 'End date' : 'End date (optional)'}
        value={form.endDate}
        editable={!save.isPending}
        onChangeText={(endDate) => setForm({ ...form, endDate })}
      />
      {!lease && (
        <Txt v="caption" color="muted">
          Leave the end date blank to use the existing11-month term.
        </Txt>
      )}
      <Input
        label="Tenant email (optional)"
        value={form.tenantEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        onChangeText={(tenantEmail) => setForm({ ...form, tenantEmail })}
      />
      <Input
        label="Rent due day (1–28, optional)"
        value={form.rentDueDay}
        keyboardType="number-pad"
        onChangeText={(rentDueDay) => setForm({ ...form, rentDueDay })}
      />
      <Section title="Agreed terms (optional)">
        <Input label="Deposit (₹)" value={form.deposit} keyboardType="decimal-pad" onChangeText={(deposit) => setForm({ ...form, deposit })} />
        <Input label="Notice days" value={form.noticeDays} keyboardType="number-pad" onChangeText={(noticeDays) => setForm({ ...form, noticeDays })} />
        <Input label="Lock-in until" dateMode="date" value={form.lockInEndDate} onChangeText={(lockInEndDate) => setForm({ ...form, lockInEndDate })} />
        <Input label="Payment terms" value={form.paymentTerms} multiline maxLength={2000} onChangeText={(paymentTerms) => setForm({ ...form, paymentTerms })} />
        <Input
          label="Utilities terms"
          value={form.utilityTerms}
          multiline
          maxLength={2000}
          onChangeText={(utilityTerms) => setForm({ ...form, utilityTerms })}
        />
        <Input
          label="Maintenance terms"
          value={form.maintenanceTerms}
          multiline
          maxLength={2000}
          onChangeText={(maintenanceTerms) => setForm({ ...form, maintenanceTerms })}
        />
      </Section>
      <Input
        label="Notes (optional)"
        value={form.notes}
        multiline
        maxLength={2000}
        editable={!save.isPending}
        onChangeText={(notes) => setForm({ ...form, notes })}
      />
      {dirty && !!error && (
        <Txt v="caption" color="danger" accessibilityRole="alert">
          {error}
        </Txt>
      )}
      {save.isError && <ErrorView error={save.error} />}
    </Sheet>
  );
}

function RenewSheet({ lease, onClose }: { lease: Lease; onClose: () => void }) {
  const [months, setMonths] = useState('11'),
    [context] = useState(captureAccountContext);
  const valid = /^\d+$/.test(months) && Number(months) >= 1 && Number(months) <= 60;
  const save = useApiMutation(
    () =>
      api('/broker/tenancies/' + lease.id, {
        method: 'PATCH',
        body: { renewMonths: Number(months), ...(lease.updatedAt ? { expectedUpdatedAt: lease.updatedAt } : {}) },
        ownerContext: context,
      }),
    { success: 'Next lease term created. Previous history retained.', invalidate: invalidations, onSuccess: onClose },
  );
  return (
    <Sheet
      open
      title="Renew lease"
      onClose={() => {
        if (!save.isPending) onClose();
      }}
      footer={<Button title="Confirm renewal" loading={save.isPending} disabled={!valid} onPress={() => save.mutate(undefined)} />}
    >
      <Txt v="bodyStrong" translate={false}>
        {lease.tenantName}
      </Txt>
      <Txt v="small" color="muted">
        The next term starts at this lease's end. The original lease will remain in its history.
      </Txt>
      <Fact label="Current term ends">{asDate(lease.endDate)}</Fact>
      <Input
        label="Renewal months (1–60)"
        value={months}
        keyboardType="number-pad"
        editable={!save.isPending}
        onChangeText={(v) => setMonths(v.replace(/\D/g, ''))}
      />
      {!valid && (
        <Txt v="caption" color="danger">
          Choose between1 and60 months.
        </Txt>
      )}
      {save.isError && <ErrorView error={save.error} />}
    </Sheet>
  );
}

const istMonth = () => today().slice(0, 7);
/** Existing rent/receipt endpoint semantics are retained; this form does not invent a payment ledger. */
function RentPaidSheet({ tenancy, onClose }: { tenancy: Lease; onClose: () => void }) {
  const [form, setForm] = useState({ amount: '', mode: 'UPI', reference: '' }),
    [context] = useState(captureAccountContext);
  const month = istMonth(),
    amount = Number(form.amount || tenancy.rent);
  const save = useApiMutation(
    async () => {
      const result = await api<{ receiptUrl: string }>('/broker/tenancies/' + tenancy.id + '/rent-payments', {
        method: 'POST',
        body: { month, amount, mode: form.mode, reference: form.reference || null },
        ownerContext: context,
      });
      assertAccountContext(context);
      return result;
    },
    {
      success: 'Rent recorded — receipt created',
      invalidate: [['tenancies'], ['rent-payments']],
      onSuccess: (r) => {
        onClose();
        if (r.receiptUrl) openExternal(r.receiptUrl, context);
      },
    },
  );
  const dirty = !!form.amount || form.mode !== 'UPI' || !!form.reference;
  return (
    <Sheet
      open
      title={formatUiDate(new Date(month + '-01T00:00:00Z'), { month: 'long', year: 'numeric', timeZone: 'UTC' }) + ' rent'}
      onClose={() => closeEditor(dirty, save.isPending, onClose)}
      footer={
        <Button
          title="Record rent + receipt"
          loading={save.isPending}
          disabled={!Number.isFinite(amount) || amount < 0}
          onPress={() => save.mutate(undefined)}
        />
      }
    >
      <Txt v="small" color="muted" translate={false}>
        {tenancy.tenantName + ' · ' + leaseProperty(tenancy)}
      </Txt>
      <Input
        label="Amount (₹)"
        placeholder={String(tenancy.rent)}
        value={form.amount}
        keyboardType="decimal-pad"
        editable={!save.isPending}
        onChangeText={(v) => setForm({ ...form, amount: v.replace(/[^\d.]/g, '') })}
      />
      <Row wrap gap={6}>
        {['UPI', 'BANK', 'CASH', 'CHEQUE'].map((mode) => (
          <Chip key={mode} label={mode} active={form.mode === mode} disabled={save.isPending} onPress={() => setForm({ ...form, mode })} />
        ))}
      </Row>
      <Input label="Ref / UTR (optional)" value={form.reference} editable={!save.isPending} onChangeText={(reference) => setForm({ ...form, reference })} />
      {save.isError && <ErrorView error={save.error} />}
    </Sheet>
  );
}
