import { useEffect, useRef, useState } from 'react';
import { Linking, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, CalendarDays, FileDown, FileSpreadsheet, IndianRupee, Receipt, SlidersHorizontal, Users } from 'lucide-react-native';
import {
  displayCalendarDate,
  formatMoneyINR,
  formatUiDate,
  hasDelegatedAccess,
  REPORT_OPERATIONAL_EXPORTS,
  type OperationalReportKind,
} from '@brokeriq/shared';
import { API_URL, AccountScopeChangedError, accountScope, api, assertAccountContext, captureAccountContext, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { useLang } from '@/lib/lang';
import { useTheme } from '@/lib/theme';
import { parseReportingRange, reportingRange, reportingRangeDraft, type ReportingPeriod } from '@/lib/reporting-range';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { ReportMetric, ReportSection } from '@/components/analytics-ui';
import { BrokerScreen } from '@/launch/screen';
import { Button, Chip, ErrorView, IconBtn, Input, Loader, Row, Sheet, Txt } from '@/ui';

const EXPORTS = [
  { key: 'pdf', format: 'pdf', label: 'Business PDF' },
  { key: 'deals', format: 'csv', type: 'deals', label: 'Deals CSV' },
  { key: 'invoices', format: 'csv', type: 'invoices', label: 'Invoices CSV' },
  { key: 'gst', format: 'csv', type: 'gst', label: 'GST CSV' },
  { key: 'agents', format: 'csv', type: 'agents', label: 'Agents CSV' },
  ...(Object.keys(REPORT_OPERATIONAL_EXPORTS) as OperationalReportKind[]).flatMap((type) =>
    (['csv', 'pdf'] as const).map((format) => ({
      key: type + '-' + format,
      format,
      type,
      label: REPORT_OPERATIONAL_EXPORTS[type].label + ' ' + format.toUpperCase(),
      permission: REPORT_OPERATIONAL_EXPORTS[type].permission,
    })),
  ),
] as const;
type Month = {
  month: string;
  deals: number;
  dealValue: number;
  commission: number;
  received: number;
  invoiced: number;
  gst: number;
  invoiceReceived: number;
  invoiceOutstanding: number;
};
type ReportsSummary = {
  from: string;
  to: string;
  totals: {
    leads: number;
    visits: number;
    deals: number;
    dealValue: number;
    commission: number;
    received: number;
    pending: number;
    invoiced: number;
    invoicesPaid: number;
    gst: number;
    invoiceReceived: number;
    invoiceOutstanding: number;
  };
  months: Month[];
  agents: { agent: string; deals: number; commission: number }[];
};

/** Date-filtered financial reports keep the existing commission and invoice balances distinct. */
export default function Reports() {
  const { c } = useTheme();
  const t = useT();
  const lang = useLang((state) => state.lang) ?? 'en';
  const { user, ready } = useAuth();
  const scope = accountScope(user ?? undefined);
  const owner = captureAccountContext();
  const [range, setRange] = useState(() => reportingRange('FY'));
  const [draft, setDraft] = useState(() => reportingRangeDraft(range));
  const [filterScope, setFilterScope] = useState<string | null>(null);
  const [exportScope, setExportScope] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const canView = !!user && (user.role === 'BROKER_ADMIN' || user.role === 'SUB_BROKER_ADMIN') && hasDelegatedAccess(user, 'reports', 'view');
  const canExport = canView && hasDelegatedAccess(user, 'reports', 'view', 'export');
  const canExportDetails = ['deals', 'leads', 'inventory'].every((module) => hasDelegatedAccess(user, module, 'view'));
  const exports = canExport
    ? EXPORTS.filter((item) =>
        'permission' in item ? hasDelegatedAccess(user, item.permission, 'view') : canExportDetails || item.key === 'gst' || item.key === 'agents',
      )
    : [];
  const q = useQuery({
    queryKey: ['broker-reports', scope, range],
    queryFn: () => api<ReportsSummary>(`/broker/reports${qs(range)}`, { ownerContext: owner }),
    enabled: ready && canView,
  });
  const summary = q.data;
  const totals = summary?.totals;
  const draftRange = parseReportingRange(draft);
  useEffect(() => {
    setFilterScope(null);
    setExportScope(null);
    setBusy(null);
    busyRef.current = false;
  }, [scope]);
  const download = async (item: (typeof EXPORTS)[number]) => {
    if (busyRef.current || !summary || !exports.some((allowed) => allowed.key === item.key)) return;
    const owner = captureAccountContext();
    busyRef.current = true;
    setBusy(item.key);
    try {
      const result = await api<{ url: string }>('/broker/reports/download-link', {
        method: 'POST',
        body: { format: item.format, ...('type' in item ? { type: item.type } : {}), from: summary.from, to: summary.to, lang },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      const url = new URL(result.url);
      if (
        url.origin !== new URL(API_URL).origin ||
        !/^\/api\/public\/reports\/download\/[^/?#]+$/.test(url.pathname) ||
        !['https:', 'http:'].includes(url.protocol)
      )
        throw new Error('Report link is invalid. Refresh and try again.');
      await Linking.openURL(result.url);
      assertAccountContext(owner);
      setExportScope(null);
    } catch (error) {
      try {
        assertAccountContext(owner);
        if (!(error instanceof AccountScopeChangedError)) showError(error);
      } catch {
        /* The originating account is no longer active. */
      }
    } finally {
      try {
        assertAccountContext(owner);
        busyRef.current = false;
        setBusy(null);
      } catch {
        // The new account owns its own state; a late download must not change it.
      }
    }
  };
  const dateLabel = `${displayCalendarDate(range.from)} – ${displayCalendarDate(range.to)} · IST`;
  return (
    <BrokerScreen
      title="Reports & GST"
      back
      compactHeader
      toolbar={
        <IconBtn accessibilityLabel="Analytics" onPress={() => router.push('/analytics')}>
          <BarChart3 size={20} color={c.brand} />
        </IconBtn>
      }
    >
      <ScrollView
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} tintColor={c.brand} />}
        contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 96 }}
      >
        <Row gap={8}>
          <Button
            title="Dates"
            size="sm"
            variant="secondary"
            icon={<CalendarDays size={16} color={c.brand} />}
            style={{ flex: 1 }}
            onPress={() => {
              setDraft(reportingRangeDraft(range));
              setFilterScope(scope);
            }}
          />
          <Button
            title="Export"
            size="sm"
            variant="primary"
            icon={<FileDown size={16} color={c.onPrimary} />}
            style={{ flex: 1 }}
            disabled={!summary || q.isError || !exports.length}
            onPress={() => setExportScope(scope)}
          />
        </Row>
        <Txt translate={false} v="caption" color="muted">
          {dateLabel}
        </Txt>
        {!canView ? (
          <Txt v="small" color="muted">
            Ask your Broker Admin for permission to view financial reports.
          </Txt>
        ) : q.isError ? (
          <ErrorView error={q.error} onRetry={() => q.refetch()} />
        ) : !totals || !summary ? (
          <Loader />
        ) : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <ReportMetric
                label="Closed deals"
                value={totals.deals}
                icon={<Users size={15} color={c.brand} />}
                hint={`${totals.leads} ${t('Leads')} · ${totals.visits} ${t('Visits')}`}
              />
              <ReportMetric
                label="Commission"
                value={formatMoneyINR(totals.commission)}
                icon={<IndianRupee size={15} color={c.success} />}
                hint={`${t('Received')}: ${formatMoneyINR(totals.received)}`}
              />
              <ReportMetric label="Commission pending" value={formatMoneyINR(totals.pending)} tone={c.warning} />
              <ReportMetric
                label="Invoiced"
                value={formatMoneyINR(totals.invoiced)}
                icon={<Receipt size={15} color={c.info} />}
                hint={`${t('GST')}: ${formatMoneyINR(totals.gst)}`}
              />
            </View>
            <ReportSection title="Invoice balances" hint="Invoices created in the selected period; current verified balances">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <ReportMetric label="Received" value={formatMoneyINR(totals.invoiceReceived)} tone={c.success} />
                <ReportMetric label="Outstanding" value={formatMoneyINR(totals.invoiceOutstanding)} tone={c.warning} />
              </View>
              <Txt v="caption" color="muted">
                Pending payment proofs are excluded.
              </Txt>
            </ReportSection>
            <ReportSection title="Monthly report" hint="Deals by closing date · invoices by creation date">
              {summary.months.length ? (
                summary.months.map((month, index) => (
                  <View key={month.month} style={{ paddingTop: index ? 10 : 2, paddingBottom: 2, borderTopWidth: index ? 1 : 0, borderColor: c.line, gap: 7 }}>
                    <Row justify="space-between" align="flex-start">
                      <Txt translate={false} v="bodyStrong" style={{ flex: 1 }}>
                        {formatUiDate(`${month.month}-01T12:00:00.000Z`, { month: 'short', year: 'numeric' })}
                      </Txt>
                      <Txt translate={false} v="bodyStrong">
                        {formatMoneyINR(month.commission)}
                      </Txt>
                    </Row>
                    <Row wrap gap={6}>
                      <Txt v="caption" color="muted">
                        {month.deals} {t('Deals')}
                      </Txt>
                      <Txt v="caption" color="muted">
                        · {t('Deal value')}: {formatMoneyINR(month.dealValue)}
                      </Txt>
                    </Row>
                    <Row wrap justify="space-between">
                      <Txt v="caption" color="muted">
                        {t('Commission received')}: {formatMoneyINR(month.received)}
                      </Txt>
                      <Txt v="caption" color="muted">
                        {t('Invoiced')}: {formatMoneyINR(month.invoiced)}
                      </Txt>
                    </Row>
                    <Row wrap justify="space-between">
                      <Txt v="caption" color="muted">
                        {t('Invoice received')}: {formatMoneyINR(month.invoiceReceived)}
                      </Txt>
                      <Txt v="caption" color="muted">
                        {t('GST')}: {formatMoneyINR(month.gst)}
                      </Txt>
                    </Row>
                  </View>
                ))
              ) : (
                <Txt v="caption" color="muted">
                  No closed deals or invoices in this period
                </Txt>
              )}
            </ReportSection>
            {summary.agents.length > 0 && (
              <ReportSection title="Agent performance">
                {summary.agents.map((agent, index) => (
                  <View key={`${agent.agent}-${index}`} style={{ paddingVertical: 7, gap: 3, borderTopWidth: index ? 1 : 0, borderColor: c.line }}>
                    <Txt translate={false} v="bodyStrong">
                      {agent.agent}
                    </Txt>
                    <Row wrap justify="space-between">
                      <Txt v="caption" color="muted">
                        {agent.deals} {t('Deals')}
                      </Txt>
                      <Txt translate={false} v="caption">
                        {formatMoneyINR(agent.commission)}
                      </Txt>
                    </Row>
                  </View>
                ))}
              </ReportSection>
            )}
            <Txt v="caption" color="muted">
              Figures come from BrokerIQ records. Reconcile with your accountant before filing.
            </Txt>
          </>
        )}
      </ScrollView>
      <Sheet
        open={filterScope === scope}
        onClose={() => setFilterScope(null)}
        title="Report dates"
        icon={<SlidersHorizontal size={18} color={c.brand} />}
        footer={
          <Button
            title="Apply"
            size="sm"
            disabled={!draftRange}
            onPress={() => {
              if (draftRange) {
                setRange(draftRange);
                setFilterScope(null);
              }
            }}
          />
        }
      >
        <Row wrap>
          {(
            [
              ['FY', 'Financial year'],
              ['30', '30 days'],
              ['90', '90 days'],
              ['365', '1 year'],
            ] as const
          ).map(([period, label]) => (
            <Chip key={period} label={label} onPress={() => setDraft(reportingRangeDraft(reportingRange(period as Exclude<ReportingPeriod, 'custom'>)))} />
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
        <Txt v="caption" color={draftRange ? 'muted' : 'danger'}>
          {draftRange ? 'Both dates are inclusive in India time.' : 'Choose valid dates in order, up to 3 years.'}
        </Txt>
      </Sheet>
      <Sheet
        open={exportScope === scope}
        onClose={() => !busy && setExportScope(null)}
        title="Export report"
        icon={<FileSpreadsheet size={18} color={c.brand} />}
      >
        <Txt translate={false} v="caption" color="muted">
          {dateLabel}
        </Txt>
        <Txt v="caption" color="muted">
          CSV for Excel/Tally · PDF for your accountant
        </Txt>
        <Row wrap>
          {exports.map((item) => (
            <Button
              key={item.key}
              title={item.label}
              size="sm"
              variant="secondary"
              icon={<FileDown size={15} color={c.brand} />}
              loading={busy === item.key}
              disabled={!!busy}
              onPress={() => download(item)}
            />
          ))}
        </Row>
      </Sheet>
    </BrokerScreen>
  );
}
