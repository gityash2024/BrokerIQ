import { CompactFilterGrid } from '@/components/compact-filter-grid';
import { formatUiDate } from '@brokeriq/shared';
import { leadDialUrl } from '@brokeriq/shared';
import { JumpFlatList } from '@/components/list-jump';
import { canUseBrokerChat } from '@brokeriq/shared';
import { openLeadInbox } from '@/lib/inbox-composer';
import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { AlarmClock, ClipboardList, Inbox, MessageCircle, Phone, Plus, Search, SlidersHorizontal, GitBranch, CalendarDays } from 'lucide-react-native';
import {
  leadEnquiryOverview,
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  formatPriceShort,
  timeAgo,
  clientRequirementFilterSchema,
  emptyClientRequirementFilters,
} from '@brokeriq/shared';
import { BrokerScreen } from '@/launch/screen';
import { ChoiceField } from '@/launch/form';
import { NativeClientRequirementFilterFields } from '@/launch/client-requirement-filters';
import { api, qs } from '@/lib/api';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { showError, useDebounced } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import { useTheme } from '@/lib/theme';
import { SourceBadge, StageBadge, TempBadge } from '@/components/crm';
import { Avatar, Chip, Empty, ErrorView, IconBtn, Input, PressableScale, Row, Txt, Button, Sheet } from '@/ui';

function Action({ color, icon, label, align }: { color: string; icon: React.ReactNode; label: string; align: 'left' | 'right' }) {
  return (
    <View
      style={{
        width: 96,
        backgroundColor: color,
        justifyContent: 'center',
        alignItems: align === 'left' ? 'flex-start' : 'flex-end',
        paddingHorizontal: 22,
        borderRadius: 18,
        marginVertical: 0,
      }}
    >
      {icon}
      <Txt v="caption" color="white" style={{ marginTop: 4 }}>
        {label}
      </Txt>
    </View>
  );
}

function LeadItem({ l }: { l: any }) {
  const { user } = useAuth();
  const chatAllowed = canUseBrokerChat(user);
  const { c } = useTheme();
  const ref = useRef<SwipeableMethods>(null);
  const enquiry = leadEnquiryOverview(l);
  const summary = enquiry.summary;
  const dialUrl = leadDialUrl(l.phone);
  return (
    <ReanimatedSwipeable
      friction={2}
      leftThreshold={70}
      rightThreshold={70}
      renderLeftActions={dialUrl ? () => <Action color="#4F46E5" icon={<Phone size={22} color="#fff" />} label="Call" align="left" /> : undefined}
      renderRightActions={
        chatAllowed ? () => <Action color="#16A34A" icon={<MessageCircle size={22} color="#fff" />} label="WhatsApp" align="right" /> : undefined
      }
      ref={ref}
      onSwipeableOpen={(dir) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        // "left" = left-side actions revealed (swiped right) → Call
        if (String(dir) === 'left') {
          if (dialUrl) void Linking.openURL(dialUrl).catch(showError);
        } else if (chatAllowed) openLeadInbox(l.id);
        ref.current?.close();
      }}
    >
      <View style={{ backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
      <PressableScale
        onPress={() => router.push(`/lead/${l.id}`)}
        accessibilityLabel={`Open ${l.name || l.phone} lead`}
        style={{ padding: 12, gap: 6 }}
      >
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={8} style={{ flex: 1 }}>
            <Avatar name={l.name} size={36} />
            <View style={{ flex: 1 }}>
              <Txt v="bodyStrong" numberOfLines={1}>
                {l.name || l.phone}
              </Txt>
              <Txt v="caption" color="muted">
                {l.reference && `${l.reference} · `}
                {l.phone}
              </Txt>
            </View>
          </Row>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Txt v="caption" color="subtle">
              {timeAgo(l.lastActivityAt ?? l.createdAt)}
            </Txt>
            <Row gap={4}>
              <TempBadge t={l.temperature} />
              {!!l.scoredAt && (
                <Txt v="caption" color="muted">
                  {l.score}
                </Txt>
              )}
            </Row>
          </View>
        </Row>
        {!!enquiry.location && (
          <Txt v="small" color="brand">
            {enquiry.location}
          </Txt>
        )}
        {!!summary && (
          <Txt v="small" color="muted" numberOfLines={1}>
            {summary}
          </Txt>
        )}
        <Row wrap gap={6}>
          <StageBadge stage={l.stage} />
          {l.repeatCount > 0 && (
            <Txt v="caption" color="warning">
              ↻ {l.repeatCount + 1}x enquiry
            </Txt>
          )}
          {l.nextFollowUpAt && (
            <Row gap={3}>
              <AlarmClock size={11} color={new Date(l.nextFollowUpAt) < new Date() ? c.danger : c.muted} />
              <Txt v="caption" color={new Date(l.nextFollowUpAt) < new Date() ? 'danger' : 'muted'}>
                {formatUiDate(new Date(l.nextFollowUpAt), { day: 'numeric', month: 'short' })}
              </Txt>
            </Row>
          )}
          {!l.assignedTo && (
            <Txt v="caption" color="warning">
              Unassigned
            </Txt>
          )}
        </Row>
      </PressableScale>
        <Row style={{ justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: c.line, paddingLeft: 12, paddingRight: 6, minHeight: 50 }}>
          <SourceBadge source={l.source} />
          <Row gap={4}>
            {dialUrl && <IconBtn accessibilityLabel={`Call ${l.name || l.phone}`} onPress={() => void Linking.openURL(dialUrl).catch(showError)} style={{ backgroundColor: c.brandSoft }}><Phone size={18} color={c.brand} /></IconBtn>}
            {chatAllowed && <IconBtn accessibilityLabel={`Message ${l.name || l.phone}`} onPress={() => openLeadInbox(l.id)} style={{ backgroundColor: c.brandSoft }}><MessageCircle size={18} color={c.brand} /></IconBtn>}
          </Row>
        </Row>
      </View>
    </ReanimatedSwipeable>
  );
}

export default function Leads() {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const q = useDebounced(text);
  const [view, setView] = useState('');
  const [stage, setStage] = useState('');
  const [source, setSource] = useState('');
  const [temperature, setTemperature] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filters, setFilters] = useState(false);
  const [dateField, setDateField] = useState('createdAt');
  const [responseSla, setResponseSla] = useState('');
  const [clientFilters, setClientFilters] = useState(emptyClientRequirementFilters);
  const [clientDraft, setClientDraft] = useState(emptyClientRequirementFilters);
  const clientValidation = clientRequirementFilterSchema.safeParse(clientDraft);
  const params = useLocalSearchParams();
  const parameterKey = JSON.stringify(
    ['stage', 'source', 'temperature', 'from', 'to', 'dateField', 'responseSla', 'view', 'q', 'bedrooms', 'minBudget', 'maxBudget'].map((key) =>
      typeof params[key] === 'string' ? params[key] : '',
    ),
  );
  useEffect(() => {
    const [nextStage, nextSource, nextTemp, nextFrom, nextTo, nextDateField, nextSla, nextView, nextText, bedrooms, minBudget, maxBudget] =
      JSON.parse(parameterKey);
    setStage(nextStage);
    setSource(nextSource);
    setTemperature(nextTemp);
    setFrom(nextFrom);
    setTo(nextTo);
    setDateField(nextDateField || 'createdAt');
    setResponseSla(nextSla);
    setView(nextView);
    setText(nextText);
    setClientFilters({ bedrooms, minBudget, maxBudget });
  }, [parameterKey]);

  const now = new Date();
  const istDate = (value: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
  const todayStr = istDate(now);
  const sevenDaysAgoStr = istDate(new Date(now.getTime() - 7 * 86400000));
  const startOfMonthStr = todayStr.slice(0, 7) + '-01';

  const resetFilters = () => {
    setView('');
    setStage('');
    setSource('');
    setTemperature('');
    setFrom('');
    setTo('');
    setDateField('createdAt');
    setResponseSla('');
    setClientFilters(emptyClientRequirementFilters);
    setClientDraft(emptyClientRequirementFilters);
  };

  const activeCount = [view, stage, source, temperature, from, to, ...Object.values(clientFilters)].filter(Boolean).length;

  const list = useInfiniteQuery({
    queryKey: ['leads', q, view, stage, source, temperature, from, to, dateField, responseSla, clientFilters],
    queryFn: ({ pageParam }) =>
      api<any>(
        `/leads${qs({
          q,
          dateField,
          responseSla: responseSla || undefined,
          view: view || undefined,
          stage: stage || undefined,
          source: source || undefined,
          temperature: temperature || undefined,
          from: from || undefined,
          to: to || undefined,
          ...clientFilters,
          page: pageParam,
          pageSize: 25,
        })}`,
      ),
    initialPageParam: 1,
    getNextPageParam: (p) => (p.page < p.totalPages ? p.page + 1 : undefined),
  });
  useRealtime('notification', () => list.refetch());

  const { user } = useAuth();
  return (
    <BrokerScreen title="Leads & Requirements" subtitle={list.data ? `${list.data.pages[0].total} contacts` : 'Contacts, follow-ups and visits.'}>
      <JumpFlatList
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: 10, paddingBottom: 12 }}>
            <Input value={text} onChangeText={setText} placeholder="Lead ID / name / phone" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button access={hasDelegatedAccess(user, 'leads', 'create')} title="Add lead" icon={<Plus size={16} color="#fff" />} size="sm" onPress={() => router.push('/add-lead')} />
              <Button title="Requirements" icon={<ClipboardList size={16} color={c.brand} />} size="sm" variant="secondary" onPress={() => router.push('/requirements')} />
              <Button
                title={activeCount > 0 ? `Filters (${activeCount})` : 'Filters'}
                icon={<SlidersHorizontal size={16} color={c.brand} />}
                size="sm"
                variant={activeCount > 0 ? 'secondary' : 'ghost'}
                onPress={() => {
                  setClientDraft(clientFilters);
                  setFilters(true);
                }}
              />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button title="Pipeline" icon={<GitBranch size={16} color={c.brand} />} size="sm" variant="ghost" onPress={() => router.push('/pipeline')} />
              <Button title="Follow-ups" icon={<AlarmClock size={16} color={c.brand} />} size="sm" variant="ghost" onPress={() => router.push('/follow-ups')} />
              <Button title="Visits" icon={<CalendarDays size={16} color={c.brand} />} size="sm" variant="ghost" onPress={() => router.push('/visits')} />
            </View>

            {activeCount > 0 && (
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {!!view && <Chip label={`View: ${view}`} active onPress={() => setView('')} />}
                {!!stage && <Chip label={`Stage: ${stage.replace(/_/g, ' ')}`} active onPress={() => setStage('')} />}
                {!!source && <Chip label={`Source: ${source}`} active onPress={() => setSource('')} />}
                {!!temperature && <Chip label={`Temp: ${temperature}`} active onPress={() => setTemperature('')} />}
                {(!!from || !!to) && (
                  <Chip
                    label={`Date: ${from || '…'} to ${to || '…'}`}
                    active
                    onPress={() => {
                      setFrom('');
                      setTo('');
                      setDateField('createdAt');
                      setResponseSla('');
                    }}
                  />
                )}
                <Button title="Reset all" size="sm" variant="ghost" onPress={resetFilters} />
              </View>
            )}
          </View>
        }
        data={list.data?.pages.flatMap((p) => p.items) ?? []}
        keyExtractor={(l) => l.id}
        contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 12, paddingBottom: 30 }}
        refreshing={list.isRefetching}
        onRefresh={() => list.refetch()}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()}
        renderItem={({ item }) => <LeadItem l={item} />}
        ListEmptyComponent={
          list.error ? <ErrorView error={list.error} /> : <Empty title="No leads yet" text="Add a contact or capture a requirement from Inbox." />
        }
      />
      <Sheet open={filters} onClose={() => setFilters(false)} title="Lead filters">
        <View style={{ gap: 10, paddingBottom: 10 }}>
          <CompactFilterGrid>
            <ChoiceField label="View" value={view} choices={['new', 'due', 'mine', 'stale']} onChange={(v) => setView(v ?? '')} emptyLabel="All views" />
            <ChoiceField label="Stage" value={stage} choices={LEAD_STAGES} onChange={(v) => setStage(v ?? '')} emptyLabel="All stages" />
            <ChoiceField
              label="Source"
              value={source}
              choices={['HOUSING', 'ACRES99', 'MAGICBRICKS', 'NOBROKER', 'WHATSAPP', 'WALK_IN', 'REFERRAL', 'FACEBOOK', 'INSTAGRAM']}
              onChange={(v) => setSource(v ?? '')}
              emptyLabel="All sources"
            />
            <ChoiceField
              label="Temperature"
              value={temperature}
              choices={['HOT', 'WARM', 'COLD']}
              onChange={(v) => setTemperature(v ?? '')}
              emptyLabel="All temperatures"
            />
          </CompactFilterGrid>
          <NativeClientRequirementFilterFields value={clientDraft} onChange={setClientDraft} />
          {!clientValidation.success && (
            <Txt v="caption" color="danger">
              {clientValidation.error.issues[0].message}
            </Txt>
          )}

          <View style={{ gap: 8, marginTop: 4 }}>
            <Txt v="caption" color="muted">
              Custom Date (अपने हिसाब से Date चुनें)
            </Txt>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Button
                title="Today"
                size="sm"
                variant={from === todayStr && to === todayStr ? 'primary' : 'secondary'}
                onPress={() => {
                  setFrom(todayStr);
                  setTo(todayStr);
                }}
              />
              <Button
                title="Last 7 Days"
                size="sm"
                variant={from === sevenDaysAgoStr ? 'primary' : 'secondary'}
                onPress={() => {
                  setFrom(sevenDaysAgoStr);
                  setTo(todayStr);
                }}
              />
              <Button
                title="This Month"
                size="sm"
                variant={from === startOfMonthStr ? 'primary' : 'secondary'}
                onPress={() => {
                  setFrom(startOfMonthStr);
                  setTo(todayStr);
                }}
              />
              {(!!from || !!to) && (
                <Button
                  title="Clear date"
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setFrom('');
                    setTo('');
                    setDateField('createdAt');
                    setResponseSla('');
                  }}
                />
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <View style={{ flex: 1 }}>
                <Input dateMode="date" label="From Date" value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD" />
              </View>
              <View style={{ flex: 1 }}>
                <Input dateMode="date" label="To Date" value={to} onChangeText={setTo} placeholder="YYYY-MM-DD" />
              </View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Button title="Reset all" variant="secondary" onPress={resetFilters} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Apply filters"
                disabled={!clientValidation.success}
                onPress={() => {
                  setClientFilters(clientDraft);
                  setFilters(false);
                }}
              />
            </View>
          </View>
        </View>
      </Sheet>
    </BrokerScreen>
  );
}
