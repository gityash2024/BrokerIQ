import { useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { BadgeIndianRupee, CalendarCheck, ChevronRight, Clock, FileBarChart2, Inbox, SlidersHorizontal, Trophy } from 'lucide-react-native';
import {
  LEAD_SOURCES,
  LEAD_SOURCE_COLORS,
  LEAD_SOURCE_LABELS,
  LEAD_STAGES,
  LEAD_STAGE_COLORS,
  LEAD_STAGE_LABELS,
  VISIT_STATUS_LABELS,
  displayCalendarDate,
  formatMoneyINR,
  hasDelegatedAccess,
  formatUiDate,
  type AnalyticsQuery,
  type AnalyticsRecordKind,
  type AnalyticsRecords,
  type AnalyticsSummary,
  type LeadSource,
  type LeadStage,
  type VisitStatus,
} from '@brokeriq/shared';
import { api, accountScope, captureAccountContext, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { parseReportingRange, reportingRange, reportingRangeDraft, type ReportingPeriod } from '@/lib/reporting-range';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { ReportBar, ReportMetric, ReportSection } from '@/components/analytics-ui';
import { BrokerScreen } from '@/launch/screen';
import { Button, Chip, ErrorView, IconBtn, Input, Loader, Row, Segmented, Sheet, Txt } from '@/ui';

const STATUS: Record<string, string> = {
  PENDING: 'Pending',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  ACTIVE: 'Active',
  ARCHIVED: 'Archived',
  DRAFT: 'Draft',
  SOLD: 'Sold',
  RENTED: 'Rented',
  UNKNOWN: 'Unknown',
  AVAILABLE: 'Available',
  NO_ANSWER: 'No answer',
  INACTIVE: 'Inactive',
  SENT: 'Sent',
  PAID: 'Paid',
  OPEN: 'Open',
  CLOSED: 'Closed',
};
type Selection = { kind: AnalyticsRecordKind; title: string; status?: string; query?: AnalyticsQuery; scope: string };
const safeDestination = (href: string) => /^\/(?:lead\/[^/?#]+|inventory\/[^/?#]+|deals|visits|follow-ups|invoices)(?:\?[^#]*)?$/.test(href);
const totalOf = (rows: { count: number }[]) => rows.reduce((sum, item) => sum + item.count, 0);

export default function Analytics() {
  const { c } = useTheme();
  const t = useT();
  const { user, ready } = useAuth();
  const scope = accountScope(user ?? undefined);
  const owner = captureAccountContext();
  const [filters, setFilters] = useState<{ scope: string; query: AnalyticsQuery; period: ReportingPeriod }>(() => ({
    scope,
    query: reportingRange('30'),
    period: '30',
  }));
  const [fallbackRange] = useState(() => reportingRange('30'));
  const current: { scope: string; query: AnalyticsQuery; period: ReportingPeriod } =
    filters.scope === scope ? filters : { scope, query: fallbackRange, period: '30' };
  const [filterScope, setFilterScope] = useState<string | null>(null);
  const [draft, setDraft] = useState({ ...reportingRangeDraft(fallbackRange), source: '', stage: '', agentId: '' });
  const [agentSearch, setAgentSearch] = useState('');
  const [selection, setSelection] = useState<Selection | null>(null);
  const dailyScroll = useRef<ScrollView>(null);
  const positionedDaily = useRef<string | null>(null);
  const q = useQuery({
    queryKey: ['analytics', scope, current.query],
    queryFn: () => api<AnalyticsSummary>(`/broker/analytics${qs(current.query)}`, { ownerContext: owner }),
    enabled: ready && !!user,
  });
  const selected = selection?.scope === scope ? selection : null;
  const records = useInfiniteQuery({
    queryKey: ['analytics-records', scope, selected],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<AnalyticsRecords>(
        `/broker/analytics/records${qs({ ...selected?.query, kind: selected!.kind, status: selected?.status, page: pageParam, pageSize: 20 })}`,
        { ownerContext: owner },
      ),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: !!selected,
  });
  useEffect(() => {
    setFilterScope(null);
    setSelection(null);
    setAgentSearch('');
  }, [scope]);
  const d = q.data;
  const range = { from: String(current.query.from ?? fallbackRange.from), to: String(current.query.to ?? fallbackRange.to) };
  const openRecords = (kind: AnalyticsRecordKind, title: string, status?: string, extra?: AnalyticsQuery) =>
    setSelection({ scope, kind, title, status, query: { ...current.query, ...extra } });
  const choosePeriod = (period: Exclude<ReportingPeriod, 'custom'>) => setFilters({ scope, period, query: { ...current.query, ...reportingRange(period) } });
  const editFilters = () => {
    setDraft({ ...reportingRangeDraft(range), source: current.query.source ?? '', stage: current.query.stage ?? '', agentId: current.query.agentId ?? '' });
    setAgentSearch('');
    setFilterScope(scope);
  };
  const draftRange = parseReportingRange(draft);
  const filterCount = [current.query.source, current.query.stage, current.query.agentId, current.period === 'custom' ? 'date' : ''].filter(Boolean).length;
  const mins = (m: number | null) =>
    m == null ? '—' : m < 60 ? `${m} ${t('min')}` : m < 1440 ? `${Math.round(m / 60)} ${t('hours')}` : `${Math.round(m / 1440)} ${t('days')}`;
  const sources = d?.bySource ?? [];
  const stages = d?.byStage ?? [];
  const dailyMax = Math.max(1, ...(d?.daily.map((row) => row.count) ?? []));
  const chartScope = JSON.stringify([scope, current.query]);
  const activeFilters = [
    current.query.source ? t(LEAD_SOURCE_LABELS[current.query.source]) : '',
    current.query.stage ? t(LEAD_STAGE_LABELS[current.query.stage]) : '',
    current.query.agentId ? (d?.agentOptions.find((a) => a.id === current.query.agentId)?.name ?? '') : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <BrokerScreen
      title="Analytics"
      back
      compactHeader
      toolbar={
        !!user && ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'SUPER_ADMIN'].includes(user.role) && hasDelegatedAccess(user, 'reports', 'view') ? (
          <IconBtn accessibilityLabel="Reports & GST" onPress={() => router.push('/reports')}>
            <FileBarChart2 size={20} color={c.brand} />
          </IconBtn>
        ) : undefined
      }
    >
      <ScrollView
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} tintColor={c.brand} />}
        contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 96 }}
      >
        <Row gap={8}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Segmented
              value={current.period}
              onChange={(value) => choosePeriod(value as '7' | '30' | '90')}
              options={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
                { value: '90', label: '90 days' },
              ]}
            />
          </View>
          <IconBtn
            accessibilityLabel={filterCount ? `${t('Filters')} · ${filterCount}` : 'Filters'}
            onPress={editFilters}
            style={{ backgroundColor: filterCount ? c.brandSoft : c.surface }}
          >
            <SlidersHorizontal size={19} color={c.brand} />
          </IconBtn>
        </Row>
        <View style={{ gap: 3 }}>
          <Txt translate={false} v="caption" color="muted">
            {displayCalendarDate(range.from)} – {displayCalendarDate(range.to)} · IST
          </Txt>
          {!!activeFilters && (
            <Txt translate={false} v="caption" color="brand">
              {activeFilters}
            </Txt>
          )}
        </View>
        {q.isError ? (
          <ErrorView error={q.error} onRetry={() => q.refetch()} />
        ) : !d ? (
          <Loader />
        ) : (
          <>
            <Txt v="caption" color="muted">
              {d.scope === 'OWN' ? 'Your assigned records' : 'Firm records'}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {d.permissions.leads && (
                <>
                  <ReportMetric label="Leads" value={d.totals.leads} icon={<Inbox size={15} color={c.brand} />} onPress={() => openRecords('leads', 'Leads')} />
                  <ReportMetric
                    label="Won"
                    value={d.totals.won}
                    hint={`${d.totals.conversionRate}% ${t('conversion')}`}
                    icon={<Trophy size={15} color={c.success} />}
                    onPress={() => openRecords('leads', 'Won', undefined, { stage: 'WON' })}
                  />
                  <ReportMetric
                    label="Median response"
                    value={mins(d.totals.medianFirstResponseMin)}
                    hint={`${t('Average')}: ${mins(d.totals.avgFirstResponseMin)}`}
                    icon={<Clock size={15} color={c.warning} />}
                  />
                </>
              )}
              {d.permissions.deals && (
                <ReportMetric
                  label="Commission"
                  value={formatMoneyINR(d.deals.commission)}
                  hint={`${d.deals.count} ${t('Deals')}`}
                  icon={<BadgeIndianRupee size={15} color={c.info} />}
                  onPress={() => openRecords('deals', 'Closed deals')}
                />
              )}
            </View>
            {d.permissions.leads && (
              <>
                <ReportSection title="Assignments" hint="Leads created in the selected period">
                  <Row gap={8}>
                    {[
                      ['Assigned', d.totals.assigned, 'ASSIGNED'],
                      ['Unassigned', d.totals.unassigned, 'UNASSIGNED'],
                    ].map(([label, value, status]) => (
                      <Button
                        key={label}
                        title={`${t(String(label))} · ${value}`}
                        translate={false}
                        size="sm"
                        variant="ghost"
                        style={{ flex: 1, minWidth: 0 }}
                        onPress={() => openRecords('leads', String(label), String(status))}
                      />
                    ))}
                  </Row>
                </ReportSection>
                <ReportSection title="Daily leads" hint="India calendar days">
                  {d.daily.length ? (
                    <ScrollView
                      ref={dailyScroll}
                      horizontal
                      showsHorizontalScrollIndicator
                      onContentSizeChange={() => {
                        if (positionedDaily.current !== chartScope) {
                          positionedDaily.current = chartScope;
                          dailyScroll.current?.scrollToEnd({ animated: false });
                        }
                      }}
                      contentContainerStyle={{ gap: 4, paddingVertical: 4 }}
                    >
                      {d.daily.map((item) => (
                        <Pressable
                          key={item.day}
                          accessibilityRole="button"
                          accessibilityLabel={`${formatUiDate(item.day)}: ${item.count} ${t('Leads')}`}
                          onPress={() => openRecords('leads', 'Daily leads', undefined, { from: item.day.slice(0, 10), to: item.day.slice(0, 10) })}
                          style={{ width: 48, minHeight: 112, alignItems: 'center', justifyContent: 'flex-end', gap: 5 }}
                        >
                          <Txt translate={false} v="caption">
                            {item.count}
                          </Txt>
                          <View style={{ height: 60, justifyContent: 'flex-end', width: 19, borderRadius: 5, backgroundColor: c.surface2 }}>
                            <View
                              style={{
                                width: 19,
                                height: Math.max(2, (item.count / dailyMax) * 60),
                                borderRadius: 5,
                                backgroundColor: c.brand,
                              }}
                            />
                          </View>
                          <Txt translate={false} v="caption" color="muted">
                            {displayCalendarDate(item.day.slice(0, 10)).slice(0, 5)}
                          </Txt>
                        </Pressable>
                      ))}
                    </ScrollView>
                  ) : (
                    <Txt v="caption" color="muted">
                      No records in this period
                    </Txt>
                  )}
                </ReportSection>
                <ReportSection title="Sources" hint="Leads · won · conversion">
                  {sources.length ? (
                    sources.map((item) => (
                      <ReportBar
                        key={item.source}
                        label={LEAD_SOURCE_LABELS[item.source as LeadSource] ?? item.source}
                        value={item.total}
                        max={Math.max(1, ...sources.map((row) => row.total))}
                        color={LEAD_SOURCE_COLORS[item.source as LeadSource] ?? c.brand}
                        detail={`${item.won} ${t('Won')} · ${item.conversion}%`}
                        onPress={() =>
                          openRecords('leads', LEAD_SOURCE_LABELS[item.source as LeadSource] ?? item.source, undefined, { source: item.source as LeadSource })
                        }
                      />
                    ))
                  ) : (
                    <Txt v="caption" color="muted">
                      No records in this period
                    </Txt>
                  )}
                </ReportSection>
                <ReportSection title="Funnel" hint="Current stage of leads created in the period">
                  {LEAD_STAGES.map((stage) => (
                    <ReportBar
                      key={stage}
                      label={LEAD_STAGE_LABELS[stage]}
                      value={stages.find((row) => row.stage === stage)?.count ?? 0}
                      max={Math.max(1, ...stages.map((row) => row.count))}
                      color={LEAD_STAGE_COLORS[stage]}
                      onPress={() => openRecords('leads', LEAD_STAGE_LABELS[stage], undefined, { stage })}
                    />
                  ))}
                </ReportSection>
                <ReportSection title="Visits & follow-ups" hint="Scheduled and due dates in the period">
                  <Row gap={8}>
                    <Button
                      title={`${t('Visits')} · ${totalOf(d.visits)}`}
                      translate={false}
                      size="sm"
                      variant="ghost"
                      icon={<CalendarCheck size={16} color={c.brand} />}
                      style={{ flex: 1, minWidth: 0 }}
                      onPress={() => openRecords('visits', 'Visits')}
                    />
                    <Button
                      title={`${t('Follow-ups')} · ${totalOf(d.followUps)}`}
                      translate={false}
                      size="sm"
                      variant="ghost"
                      icon={<Clock size={16} color={c.brand} />}
                      style={{ flex: 1, minWidth: 0 }}
                      onPress={() => openRecords('followUps', 'Follow-ups')}
                    />
                  </Row>
                  {d.visits.map((item) => (
                    <ReportBar
                      key={`visit-${item.status}`}
                      label={VISIT_STATUS_LABELS[item.status as VisitStatus] ?? item.status}
                      value={item.count}
                      max={Math.max(1, totalOf(d.visits))}
                      color={c.info}
                      onPress={() => openRecords('visits', 'Visits', item.status)}
                    />
                  ))}
                  {d.followUps.map((item) => (
                    <ReportBar
                      key={`follow-${item.status}`}
                      label={`${t('Follow-ups')} · ${t(STATUS[item.status] ?? item.status)}`}
                      rawLabel
                      value={item.count}
                      max={Math.max(1, totalOf(d.followUps))}
                      color={c.warning}
                      onPress={() => openRecords('followUps', 'Follow-ups', item.status)}
                    />
                  ))}
                </ReportSection>
              </>
            )}
            {d.permissions.deals && (
              <ReportSection title="Collections & outstanding" hint="Invoices created in the period; verified receipts as of now">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <ReportMetric
                    label="Received"
                    value={formatMoneyINR(d.invoices.received)}
                    tone={c.success}
                    onPress={() => openRecords('invoices', 'Invoices')}
                  />
                  <ReportMetric
                    label="Outstanding"
                    value={formatMoneyINR(d.invoices.outstanding)}
                    tone={c.warning}
                    onPress={() => openRecords('invoices', 'Invoices')}
                  />
                </View>
                <Row wrap justify="space-between">
                  <Txt v="caption" color="muted">
                    {t('Invoiced')}: {formatMoneyINR(d.invoices.total)}
                  </Txt>
                  <Txt v="caption" color="muted">
                    {t('Overdue')}: {formatMoneyINR(d.invoices.overdue)}
                  </Txt>
                </Row>
                <Row wrap justify="space-between">
                  <Txt v="caption" color="muted">
                    {t('Commission received')}: {formatMoneyINR(d.deals.received)}
                  </Txt>
                  <Txt v="caption" color="muted">
                    {t('Commission pending')}: {formatMoneyINR(d.deals.pending)}
                  </Txt>
                </Row>
              </ReportSection>
            )}
            {d.permissions.inventory && (
              <ReportSection title="Inventory" hint="Current snapshot · period, source and stage filters do not apply">
                {d.inventory.length ? (
                  d.inventory.map((item) => (
                    <ReportBar
                      key={item.status}
                      label={STATUS[item.status] ?? item.status}
                      value={item.count}
                      max={Math.max(1, totalOf(d.inventory))}
                      color={c.brand}
                      onPress={() => openRecords('inventory', 'Inventory', item.status)}
                    />
                  ))
                ) : (
                  <Txt v="caption" color="muted">
                    No records
                  </Txt>
                )}
              </ReportSection>
            )}
            {d.permissions.team && d.agents.length > 0 && (
              <ReportSection title="Agent performance" hint="Lead conversion uses the same creation period">
                {d.agents.map((agent) => (
                  <ReportBar
                    key={agent.id}
                    label={agent.name}
                    rawLabel
                    value={agent.leads}
                    max={Math.max(1, ...d.agents.map((row) => row.leads))}
                    color={c.brand}
                    detail={`${agent.won} ${t('Won')} · ${agent.leads ? Math.round((agent.won / agent.leads) * 100) : 0}% · ${agent.activities} ${t('Activities')}`}
                    onPress={() => openRecords('leads', agent.name, undefined, { agentId: agent.id })}
                  />
                ))}
              </ReportSection>
            )}
            {d.permissions.inventory && (
              <ReportSection title="Top listings" hint="Lifetime listing counters">
                {d.topListings.length ? (
                  d.topListings.map((listing, index) => (
                    <Pressable
                      key={listing.id}
                      accessibilityRole={listing.slug ? 'button' : 'text'}
                      disabled={!listing.slug}
                      onPress={() => listing.slug && router.push(`/property/${encodeURIComponent(listing.slug)}` as never)}
                      style={{ minHeight: 48, gap: 3, paddingVertical: 7, borderTopWidth: index ? 1 : 0, borderColor: c.line }}
                    >
                      <Row>
                        <Txt translate={false} v="bodyStrong" style={{ flex: 1, minWidth: 0 }}>
                          {listing.title}
                        </Txt>
                        {listing.slug ? (
                          <ChevronRight size={16} color={c.muted} />
                        ) : (
                          <Txt v="caption" color="muted">
                            Access restricted
                          </Txt>
                        )}
                      </Row>
                      <Txt translate={false} v="caption" color="muted">
                        {listing.views} {t('Views')} · {listing.enquiryCount} {t('Enquiries')} · {listing.shortlistCount} {t('Saved')}
                      </Txt>
                    </Pressable>
                  ))
                ) : (
                  <Txt v="caption" color="muted">
                    No listings yet
                  </Txt>
                )}
              </ReportSection>
            )}
          </>
        )}
      </ScrollView>
      <Sheet
        open={filterScope === scope}
        onClose={() => setFilterScope(null)}
        title="Filters"
        footer={
          <Row>
            <Button
              title="Reset"
              variant="ghost"
              size="sm"
              onPress={() => {
                setDraft({ ...reportingRangeDraft(reportingRange('30')), source: '', stage: '', agentId: '' });
              }}
            />
            <Button
              title="Apply"
              size="sm"
              disabled={!draftRange}
              style={{ flex: 1 }}
              onPress={() => {
                if (draftRange) {
                  setFilters({
                    scope,
                    period:
                      (['7', '30', '90', '365'] as const).find((period) => {
                        const preset = reportingRange(period);
                        return preset.from === draftRange.from && preset.to === draftRange.to;
                      }) ?? 'custom',
                    query: {
                      ...draftRange,
                      ...(draft.source ? { source: draft.source as LeadSource } : {}),
                      ...(draft.stage ? { stage: draft.stage as LeadStage } : {}),
                      ...(draft.agentId ? { agentId: draft.agentId } : {}),
                    },
                  });
                  setFilterScope(null);
                }
              }}
            />
          </Row>
        }
      >
        <Row wrap>
          {(['7', '30', '90', '365'] as const).map((period) => (
            <Chip
              key={period}
              label={period === '365' ? '1 year' : `${period} days`}
              onPress={() => setDraft((previous) => ({ ...previous, ...reportingRangeDraft(reportingRange(period)) }))}
            />
          ))}
        </Row>
        <Row align="flex-start">
          <Input
            label="From"
            accessibilityLabel={t('From')}
            value={draft.from}
            onChangeText={(from) => setDraft((old) => ({ ...old, from }))}
            placeholder="DD/MM/YYYY"
            containerStyle={{ flex: 1 }}
          />
          <Input
            label="To"
            accessibilityLabel={t('To')}
            value={draft.to}
            onChangeText={(to) => setDraft((old) => ({ ...old, to }))}
            placeholder="DD/MM/YYYY"
            containerStyle={{ flex: 1 }}
          />
        </Row>
        {!draftRange && (
          <Txt v="caption" color="danger">
            Choose valid dates in order, up to 3 years.
          </Txt>
        )}
        {d?.permissions.leads && (
          <>
            <Txt v="bodyStrong">Source</Txt>
            <Row wrap>
              <Chip label="All" active={!draft.source} onPress={() => setDraft((old) => ({ ...old, source: '' }))} />
              {LEAD_SOURCES.map((source) => (
                <Chip
                  key={source}
                  label={LEAD_SOURCE_LABELS[source]}
                  active={draft.source === source}
                  onPress={() => setDraft((old) => ({ ...old, source }))}
                />
              ))}
            </Row>
            <Txt v="bodyStrong">Stage</Txt>
            <Row wrap>
              <Chip label="All" active={!draft.stage} onPress={() => setDraft((old) => ({ ...old, stage: '' }))} />
              {LEAD_STAGES.map((stage) => (
                <Chip key={stage} label={LEAD_STAGE_LABELS[stage]} active={draft.stage === stage} onPress={() => setDraft((old) => ({ ...old, stage }))} />
              ))}
            </Row>
          </>
        )}
        {!!d?.agentOptions.length && (
          <>
            <Txt v="bodyStrong">Agent</Txt>
            <Input placeholder="Search team" accessibilityLabel={t('Search team')} value={agentSearch} onChangeText={setAgentSearch} />
            <Chip label="All agents" active={!draft.agentId} onPress={() => setDraft((old) => ({ ...old, agentId: '' }))} />
            <Row wrap>
              {d.agentOptions
                .filter((agent) => agent.name.toLocaleLowerCase().includes(agentSearch.toLocaleLowerCase()))
                .map((agent) => (
                  <Chip
                    translate={false}
                    key={agent.id}
                    label={agent.name}
                    active={draft.agentId === agent.id}
                    onPress={() => setDraft((old) => ({ ...old, agentId: agent.id }))}
                  />
                ))}
            </Row>
          </>
        )}
      </Sheet>
      <Sheet open={!!selected} onClose={() => setSelection(null)} title={selected?.title}>
        {records.isError ? (
          <ErrorView error={records.error} onRetry={() => records.refetch()} />
        ) : records.isLoading ? (
          <Loader />
        ) : (
          <>
            <Txt v="caption" color="muted">
              {t('Records')}: {records.data?.pages[0]?.total ?? 0}
            </Txt>
            {records.data?.pages
              .flatMap((page) => page.items)
              .map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole={safeDestination(item.mobileHref) ? 'button' : undefined}
                  disabled={!safeDestination(item.mobileHref)}
                  onPress={() => {
                    setSelection(null);
                    router.push(item.mobileHref as never);
                  }}
                  style={{ paddingVertical: 10, gap: 4, borderBottomWidth: 1, borderColor: c.line }}
                >
                  <Row>
                    <Txt translate={false} v="bodyStrong" style={{ flex: 1, minWidth: 0 }}>
                      {item.title}
                    </Txt>
                    {safeDestination(item.mobileHref) && <ChevronRight size={16} color={c.brand} />}
                  </Row>
                  <Row wrap justify="space-between">
                    <Txt v="caption" color="muted">
                      {STATUS[item.status] ?? LEAD_STAGE_LABELS[item.status as LeadStage] ?? VISIT_STATUS_LABELS[item.status as VisitStatus] ?? item.status}
                    </Txt>
                    <Txt translate={false} v="caption" color="muted">
                      {formatUiDate(item.date)}
                      {item.amount == null ? '' : ` · ${formatMoneyINR(item.amount)}`}
                    </Txt>
                  </Row>
                </Pressable>
              ))}
            {records.data?.pages[0]?.total === 0 && (
              <Txt v="caption" color="muted">
                No records in this period
              </Txt>
            )}
            {records.hasNextPage && (
              <Button title="Load more" size="sm" variant="secondary" loading={records.isFetchingNextPage} onPress={() => records.fetchNextPage()} />
            )}
          </>
        )}
      </Sheet>
    </BrokerScreen>
  );
}
