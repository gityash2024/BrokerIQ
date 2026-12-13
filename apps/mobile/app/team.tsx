import { CompactFilterGrid } from '@/components/compact-filter-grid';
import { JumpFlatList } from '@/components/list-jump';
import { LoadingArtwork } from '@/components/request-loader';
import { firmRoleLabel } from '@brokeriq/shared';
import { useState } from 'react';
import { ChoiceField } from '@/launch/form';
import { ManagementExport } from '@/components/management-export';
import { TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Activity, ArrowUpRight, Crown, Search, Trophy, UserPlus } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { timeAgo } from '@brokeriq/shared';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { useTeam } from '@/components/crm';
import { Avatar, Badge, Button, Card, ErrorView, Header, IconBtn, Input, Row, Screen, Sheet, Txt } from '@/ui';

export default function Team() {
  const { c, isDark } = useTheme();
  const router = useRouter();
  const { user, isBrokerAdmin } = useAuth();
  const q = useTeam(true);
  const [performanceOpen, setPerformanceOpen] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'BROKER_ADMIN' | 'BROKER_AGENT' | 'SUB_BROKER_ADMIN' | 'PROPERTY_OWNER'>('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [kycFilter, setKycFilter] = useState<string | null>(null);
  const [memberFilter, setMemberFilter] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<string | null>('NAME');
  const [descending, setDescending] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const members = q.data?.members ?? [];
  const day = (date: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(date));
  const validDate = (date: string) =>
    !date || (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date);
  const invalidDates = !validDate(from) || !validDate(to) || !!(from && to && from > to);
  const filteredMembers = members
    .filter((member) => {
      if (
        invalidDates ||
        (roleFilter !== 'ALL' && member.role !== roleFilter) ||
        (statusFilter !== 'ALL' && member.status !== statusFilter) ||
        (kycFilter && member.kycStatus !== kycFilter) ||
        (memberFilter && member.id !== memberFilter)
      )
        return false;
      if ((from && day(member.createdAt) < from) || (to && day(member.createdAt) > to)) return false;
      const text = search.trim().toLowerCase();
      return !text || [member.name, member.email, member.phone].some((value) => value?.toLowerCase().includes(text));
    })
    .sort((a, b) => {
      const diff =
        sort === 'WON'
          ? (a.fulfillment?.dealsWonMonth ?? 0) - (b.fulfillment?.dealsWonMonth ?? 0)
          : sort === 'LEADS'
            ? a.stats.openLeads - b.stats.openLeads
            : sort === 'JOINED'
              ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
              : sort === 'ROLE'
                ? a.role.localeCompare(b.role)
                : sort === 'KYC'
                  ? a.kycStatus.localeCompare(b.kycStatus)
                  : a.name.localeCompare(b.name);
      return (descending ? -diff : diff) || a.id.localeCompare(b.id);
    });
  const exportIds = filteredMembers.filter((member) => !selected.size || selected.has(member.id)).map((member) => member.id);

  return (
    <Screen scroll={false} padded={false} edges={['top', 'bottom']}>
      <Header
        title="Team"
        right={
          <IconBtn
            access={isBrokerAdmin}
            accessibilityLabel="Invite team member"
            onPress={() => router.push('/team-invite')}
            style={{ backgroundColor: c.brand }}
          >
            <UserPlus size={20} color="#fff" />
          </IconBtn>
        }
      />

      {q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <JumpFlatList
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          ListHeaderComponent={
            <View style={{ gap: 8 }}>
              <Input placeholder="Search" value={search} onChangeText={setSearch} icon={<Search size={16} color={c.muted} />} style={{ minHeight: 40 }} />

              <Row gap={8}>
                <Button
                  title={`Filters · ${filteredMembers.length}`}
                  accessibilityLabel="Filters / Sort"
                  variant="secondary"
                  size="sm"
                  style={{ flex: 1, minWidth: 0 }}
                  onPress={() => setFilterOpen(true)}
                />
                <Button
                  title={selected.size ? 'Clear selection' : 'Select all'}
                  variant="ghost"
                  size="sm"
                  style={{ flex: 1, minWidth: 0 }}
                  onPress={() => setSelected(selected.size ? new Set() : new Set(filteredMembers.map((member) => member.id)))}
                />
              </Row>
              {invalidDates && <Txt color="danger">सही date range भरें: DD/MM/YYYY</Txt>}
            </View>
          }
          data={filteredMembers}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingHorizontal: 12, gap: 10, paddingBottom: 60 }}
          ListEmptyComponent={q.isLoading ? <LoadingArtwork h={100} /> : <Txt color="muted">No members match your filters.</Txt>}
          ListFooterComponent={
            (q.data?.invites ?? []).length ? (
              <View style={{ gap: 8, marginTop: 10 }}>
                <Txt v="label" color="subtle">
                  लंबित इनवाइट्स (Pending invites)
                </Txt>
                {(q.data?.invites ?? []).map((i) => (
                  <Card key={i.id} style={{ padding: 12 }}>
                    <Txt v="bodyStrong">{i.name}</Txt>
                    <Txt v="caption" color="muted">
                      {i.email} · {firmRoleLabel(i.role)}
                    </Txt>
                  </Card>
                ))}
              </View>
            ) : null
          }
          renderItem={({ item: m, index }) => {
            const memberAny = m as any;
            const loc = memberAny.lastLocation;
            const dealsTarget = memberAny.targets?.monthlyDeals;
            const dealsWon = memberAny.fulfillment?.dealsWonMonth ?? m.stats?.won30d ?? 0;
            const dealsPct = memberAny.fulfillment?.dealsPercent ?? (dealsTarget > 0 ? Math.min(100, Math.round((dealsWon / dealsTarget) * 100)) : 0);

            return (
              <Animated.View entering={FadeInDown.delay(index * 40)}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => router.push(`/team-member/${encodeURIComponent(m.id)}` as any)}
                  onLongPress={() =>
                    setSelected((old) => {
                      const next = new Set(old);
                      if (next.has(m.id)) next.delete(m.id);
                      else next.add(m.id);
                      return next;
                    })
                  }
                >
                  <Card
                    style={{
                      padding: 14,
                      gap: 10,
                      minWidth: 0,
                      opacity: m.status === 'ACTIVE' ? 1 : 0.5,
                      borderWidth: 1,
                      borderRadius: 16,
                      borderColor: c.line,
                    }}
                  >
                    {/* Top Row: Avatar & Name & Role */}
                    <Row gap={10} align="flex-start" style={{ minWidth: 0 }}>
                      <View>
                        <Avatar name={m.name} uri={m.avatarUrl} size={40} />
                        {index === 0 && members.length > 1 && (m.stats?.won30d ?? 0) > 0 && (
                          <View style={{ position: 'absolute', right: -4, top: -4 }}>
                            <Trophy size={16} color="#F59E0B" fill="#F59E0B" />
                          </View>
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Txt v="bodyStrong" translate={false} numberOfLines={2} accessibilityLabel={m.name} style={{ flexShrink: 1 }}>
                          {selected.has(m.id) ? '✓ ' : ''}
                          {m.name}
                        </Txt>
                        <Txt
                          v="caption"
                          color="muted"
                          translate={false}
                          numberOfLines={1}
                          ellipsizeMode="middle"
                          accessibilityLabel={m.phone || m.email || undefined}
                          style={{ flexShrink: 1 }}
                        >
                          {m.phone || m.email}
                        </Txt>
                        <Row gap={5} wrap style={{ minWidth: 0, marginTop: 3 }}>
                          {m.role === 'BROKER_ADMIN' ? (
                            <Badge label="Admin" color={c.brand} icon={<Crown size={10} color={c.brand} />} />
                          ) : (
                            <Badge label={firmRoleLabel(m.role)} color={c.info} />
                          )}
                          {m.status === 'SUSPENDED' && <Badge label="Suspended" color="#EF4444" />}
                          {m.id === user?.id && (
                            <Txt v="caption" color="muted">
                              (आप)
                            </Txt>
                          )}
                        </Row>
                      </View>
                    </Row>

                    {/* Middle Row: Live Location & Target Progress */}
                    {performanceOpen.includes(m.id) && (
                      <View
                        style={{
                          padding: 10,
                          borderRadius: 12,
                          backgroundColor: isDark ? '#141829' : '#F8FAFC',
                          gap: 6,
                        }}
                      >
                        <Row justify="space-between" align="center" gap={6} wrap>
                          {/* Live Location pill */}
                          {loc ? (
                            <Row gap={6} align="center" style={{ minWidth: 0, maxWidth: '100%' }}>
                              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' }} />
                              <Txt v="caption" style={{ flexShrink: 1, fontWeight: '600', color: isDark ? '#34D399' : '#047857' }}>
                                पिछली लोकेशन: {timeAgo(loc.capturedAt)}
                              </Txt>
                            </Row>
                          ) : (
                            <Row gap={6} align="center">
                              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.muted }} />
                              <Txt v="caption" color="muted">
                                Offline
                              </Txt>
                            </Row>
                          )}

                          {/* KYC status */}
                          <Txt
                            v="caption"
                            style={{
                              flexShrink: 1,
                              fontWeight: '600',
                              color:
                                m.kycStatus === 'VERIFIED'
                                  ? isDark
                                    ? '#34D399'
                                    : '#047857'
                                  : m.kycStatus === 'PENDING'
                                    ? isDark
                                      ? '#FBBF24'
                                      : '#92400E'
                                    : c.muted,
                            }}
                          >
                            KYC: {m.kycStatus || 'Not Submitted'}
                          </Txt>
                        </Row>

                        {/* Target Progress Bar */}
                        <View style={{ gap: 3, marginTop: 2 }}>
                          <Row justify="space-between" gap={6} wrap>
                            <Txt v="caption" color="muted">
                              मासिक डील्स लक्ष्य:
                            </Txt>
                            <Txt v="caption" style={{ flexShrink: 1, fontWeight: '600' }}>
                              {dealsWon} won · {dealsTarget == null ? 'Target not set' : `${dealsTarget} target (${dealsPct}%)`}
                            </Txt>
                          </Row>
                          <View style={{ height: 5, borderRadius: 3, backgroundColor: isDark ? '#232A42' : '#E2E8F0', overflow: 'hidden' }}>
                            <View
                              style={{
                                height: '100%',
                                width: `${dealsPct}%`,
                                backgroundColor: dealsPct >= 100 ? '#10B981' : dealsPct >= 50 ? '#F59E0B' : c.brand,
                                borderRadius: 3,
                              }}
                            />
                          </View>
                        </View>
                      </View>
                    )}

                    {/* Bottom Row: Leads & Activity stats */}
                    <Txt v="caption" color="muted" numberOfLines={1} ellipsizeMode="tail" style={{ flexShrink: 1, minWidth: 0 }}>
                      {m.stats?.openLeads ?? 0} open · {m.stats?.won30d ?? 0} won · {m.stats?.activities30d ?? 0} activities
                    </Txt>
                    <Row gap={8} align="center" style={{ minWidth: 0 }}>
                      <Button
                        title="Stats"
                        accessibilityLabel={performanceOpen.includes(m.id) ? 'Hide performance & location' : 'Performance & location'}
                        accessibilityState={{ expanded: performanceOpen.includes(m.id) }}
                        variant="ghost"
                        size="sm"
                        color={c.brand}
                        icon={<Activity size={16} color={c.brand} />}
                        style={{
                          flexGrow: 0,
                          flexShrink: 1,
                          minWidth: 96,
                          paddingHorizontal: 10,
                          backgroundColor: performanceOpen.includes(m.id) ? c.brandSoft : 'transparent',
                        }}
                        onPress={() => setPerformanceOpen((current) => (current.includes(m.id) ? current.filter((id) => id !== m.id) : [...current, m.id]))}
                      />
                      <Button
                        title="Details"
                        accessibilityLabel="View Details"
                        variant="ghost"
                        size="sm"
                        color={c.brand}
                        icon={<ArrowUpRight size={16} color={c.brand} />}
                        style={{ flexGrow: 0, flexShrink: 1, minWidth: 96, paddingHorizontal: 10 }}
                        onPress={() => router.push(`/team-member/${encodeURIComponent(m.id)}` as any)}
                      />
                    </Row>
                  </Card>
                </TouchableOpacity>
              </Animated.View>
            );
          }}
        />
      )}

      <Sheet open={filterOpen} onClose={() => setFilterOpen(false)} title="Team filters / exports">
        <CompactFilterGrid>
          <ChoiceField
            label="Role"
            value={roleFilter === 'ALL' ? null : roleFilter}
            choices={['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN', 'PROPERTY_OWNER']}
            emptyLabel="All roles"
            onChange={(value) => setRoleFilter((value || 'ALL') as any)}
          />
          <ChoiceField
            label="Account status"
            value={statusFilter === 'ALL' ? null : statusFilter}
            choices={['ACTIVE', 'SUSPENDED']}
            emptyLabel="All statuses"
            onChange={(value) => setStatusFilter(value || 'ALL')}
          />
          <ChoiceField
            label="KYC status"
            value={kycFilter}
            choices={['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED']}
            emptyLabel="All KYC"
            onChange={setKycFilter}
          />
          <ChoiceField
            label="Member"
            value={memberFilter}
            choices={members.map((member) => member.id)}
            labels={Object.fromEntries(members.map((member) => [member.id, member.name]))}
            emptyLabel="All members"
            onChange={setMemberFilter}
          />
          <Input dateMode="date" label="Joined from (IST)" placeholder="YYYY-MM-DD" value={from} onChangeText={setFrom} />
          <Input dateMode="date" label="Joined to (IST)" placeholder="YYYY-MM-DD" value={to} onChangeText={setTo} />
          <ChoiceField label="Sort by" value={sort} choices={['NAME', 'ROLE', 'KYC', 'JOINED', 'WON', 'LEADS']} onChange={setSort} />
          <Button title={descending ? 'Descending ↓' : 'Ascending ↑'} variant="secondary" onPress={() => setDescending(!descending)} />
        </CompactFilterGrid>
        {
          <ManagementExport
            access={hasDelegatedAccess(user, 'team', 'export')}
            endpoint="/broker/team/export"
            ids={exportIds}
            label={selected.size ? 'Selected + filtered' : 'Filtered'}
          />
        }
        <Txt color="muted">किसी card को long press करके अलग records चुनें।</Txt>
        <Button
          title="Filters reset"
          variant="ghost"
          onPress={() => {
            setRoleFilter('ALL');
            setStatusFilter('ALL');
            setKycFilter(null);
            setMemberFilter(null);
            setFrom('');
            setTo('');
            setSearch('');
            setSort('NAME');
            setDescending(false);
            setSelected(new Set());
          }}
        />
        <Button title="सूची देखें" onPress={() => setFilterOpen(false)} />
      </Sheet>
    </Screen>
  );
}
