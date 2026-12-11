'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  FileSpreadsheet,
  Inbox,
  Layers,
  ListFilter,
  MessageSquare,
  RefreshCw,
  Target,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import {
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  LEAD_STAGE_LABELS,
  LEAD_STAGES,
  VISIT_STATUS_LABELS,
  formatMoneyINR,
  hasDelegatedAccess,
  formatUiDate,
  type AnalyticsQuery,
  type AnalyticsSummary,
  type AnalyticsRecords,
  type AnalyticsRecordKind,
  type LeadSource,
} from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { cn, qs } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/tabs';
import { ApiErrorState } from '@/components/ui/api-error';
import { LoadingArtwork } from '@/components/ui/request-loader';

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const period = (days: number) => ({ from: new Date(Date.parse(`${today()}T00:00:00Z`) - (days - 1) * 86400_000).toISOString().slice(0, 10), to: today() });
const labels: Record<AnalyticsRecordKind, string> = {
  leads: 'Leads',
  visits: 'Visits',
  followUps: 'Follow-ups',
  deals: 'Deals',
  inventory: 'Inventory',
  invoices: 'Invoices',
};
const STATUS: Record<string, string> = {
  PENDING: 'Pending',
  DONE: 'Done',
  MISSED: 'Missed',
  ACTIVE: 'Active',
  ARCHIVED: 'Archived',
  DRAFT: 'Draft',
  SOLD: 'Sold',
  RENTED: 'Rented',
  UNKNOWN: 'Unknown',
  AVAILABLE: 'Available',
  NO_ANSWER: 'No answer',
  UNAVAILABLE: 'Unavailable',
  INACTIVE: 'Inactive',
  SENT: 'Sent',
  PAID: 'Paid',
  OPEN: 'Open',
  CLOSED: 'Closed',
};
const statusLabel = (v: string) =>
  (LEAD_STAGE_LABELS as Record<string, string>)[v] ?? (VISIT_STATUS_LABELS as Record<string, string>)[v] ?? STATUS[v] ?? v.replaceAll('_', ' ');

function ListingLink({ slug, children, className }: { slug: string; children: React.ReactNode; className: string }) {
  const { t } = useI18n();
  return slug ? (
    <Link href={`/property/${encodeURIComponent(slug)}`} target="_blank" className={className}>
      {children}
    </Link>
  ) : (
    <div className={className} aria-label={t('Access restricted')}>
      {children}
      <span className="text-xs text-muted">{t('Access restricted')}</span>
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
  icon,
  onClick,
  tone = 'brand',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ReactNode;
  onClick?: () => void;
  tone?: string;
}) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className="card group min-w-0 p-4 text-start disabled:cursor-default enabled:hover:border-brand-300 enabled:focus-visible:ring-2 enabled:focus-visible:ring-brand-500"
    >
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span
          className={cn(
            'rounded-lg p-1.5',
            tone === 'success'
              ? 'bg-emerald-500/10 text-emerald-600'
              : tone === 'warning'
                ? 'bg-amber-500/10 text-amber-600'
                : 'bg-brand-500/10 text-brand-600',
          )}
        >
          {icon}
        </span>
      </span>
      <span className="mt-2 block break-words text-xl font-bold sm:text-2xl tracking-tight tabular-nums">{value}</span>
      {hint && <span className="mt-1 block text-xs leading-5 text-muted">{hint}</span>}
    </button>
  );
}

export default function AnalyticsPage() {
  const { user, ready } = useAuth();
  const { t, lang } = useI18n();
  const scope = JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions]);
  const [days, setDays] = useState('30');
  const [filterOpen, setFilterOpen] = useState(false);
  const [custom, setCustom] = useState(period(30));
  const [filters, setFilters] = useState<Pick<AnalyticsQuery, 'source' | 'stage' | 'agentId'>>({});
  const dates = days === 'custom' ? custom : period(Number(days));
  const query = { ...dates, ...filters };
  const valid = !!dates.from && !!dates.to && dates.from <= dates.to;
  const q = useQuery({
    queryKey: ['analytics', scope, query],
    queryFn: () => api<AnalyticsSummary>(`/broker/analytics${qs(query)}`),
    enabled: ready && !!user && valid,
  });
  const d = q.data;
  const canFinancialReports = !!user && ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'SUPER_ADMIN'].includes(user.role) && hasDelegatedAccess(user, 'reports', 'view');
  const [record, setRecord] = useState<{ kind: AnalyticsRecordKind; status?: string; source?: string; agentId?: string; page: number; scope: string } | null>(
    null,
  );
  const activeRecord = record?.scope === scope ? record : null;
  const records = useQuery({
    queryKey: ['analytics-records', scope, query, activeRecord],
    queryFn: () => api<AnalyticsRecords>(`/broker/analytics/records${qs({ ...query, ...activeRecord, scope: undefined })}`),
    enabled: !!activeRecord && valid,
  });
  const open = (kind: AnalyticsRecordKind, extra: { status?: string; source?: string; agentId?: string } = {}) => setRecord({ kind, ...extra, page: 1, scope });
  const mins = (m: number | null) => (m == null ? '—' : `${m.toLocaleString(lang ?? 'en-IN')} ${t('min')}`);
  const count = (rows: { count: number }[]) => rows.reduce((n, row) => n + row.count, 0);
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const update = (key: keyof typeof filters, value: string) => setFilters((p) => ({ ...p, [key]: value || undefined }));

  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'}>
      <PageHeader
        title={t('Analytics & reports')}
        subtitle={t('Performance, collections and the records behind every total.')}
        actions={
          <div className="flex items-center gap-2">
            {canFinancialReports && (
              <Link href="/broker/reports" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold">
                <FileSpreadsheet className="size-4" />
                {t('Reports')}
              </Link>
            )}
            <Button variant="ghost" size="sm" aria-label={t('Refresh')} onClick={() => q.refetch()} disabled={q.isFetching}>
              <RefreshCw className={cn('size-4', q.isFetching && 'animate-spin')} />
            </Button>
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          size="sm"
          value={days}
          onChange={setDays}
          options={[
            { value: '7', label: t('7 days') },
            { value: '30', label: t('30 days') },
            { value: '90', label: t('90 days') },
            { value: '365', label: t('1 year') },
            { value: 'custom', label: t('Custom') },
          ]}
        />
        <Button variant="secondary" size="sm" onClick={() => setFilterOpen(!filterOpen)} aria-expanded={filterOpen}>
          <ListFilter className="size-4" />
          {t('Filters')}
          {activeFilters > 0 && <span className="rounded-full bg-brand-500/10 px-1.5 text-brand-600">{activeFilters}</span>}
        </Button>
      </div>
      {(filterOpen || days === 'custom') && (
        <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
          {days === 'custom' && (
            <>
              <Field label={t('From')}>
                <Input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              </Field>
              <Field label={t('To')}>
                <Input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
              </Field>
            </>
          )}
          {filterOpen && (
            <>
              <Field label={t('Source')}>
                <Select value={filters.source ?? ''} onChange={(e) => update('source', e.target.value)}>
                  <option value="">{t('All sources')}</option>
                  {LEAD_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {t(LEAD_SOURCE_LABELS[s])}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('Stage')}>
                <Select value={filters.stage ?? ''} onChange={(e) => update('stage', e.target.value)}>
                  <option value="">{t('All stages')}</option>
                  {LEAD_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {t(LEAD_STAGE_LABELS[s])}
                    </option>
                  ))}
                </Select>
              </Field>
              {!!d?.agentOptions.length && (
                <Field label={t('Agent')}>
                  <Select value={filters.agentId ?? ''} onChange={(e) => update('agentId', e.target.value)}>
                    <option value="">{t('All agents')}</option>
                    {d.agentOptions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {activeFilters > 0 && (
                <Button variant="ghost" size="sm" className="self-end" onClick={() => setFilters({})}>
                  {t('Clear filters')}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {!valid ? (
        <p role="alert" className="card p-4 text-sm text-rose-600">
          {t('Select a valid date range.')}
        </p>
      ) : q.isError ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <LoadingArtwork key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className="rounded-full bg-brand-500/10 px-2.5 py-1 font-semibold text-brand-600">
              {t(d.scope === 'OWN' ? 'My records' : 'Firm overview')}
            </span>
            <span>
              {formatUiDate(d.range.from)} – {formatUiDate(d.range.to)}
            </span>
            <span>{t('IST · Tap totals to view records')}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {d.permissions.leads && (
              <>
                <Metric
                  label={t('Leads')}
                  value={d.totals.leads}
                  hint={`${t('Assigned')}: ${d.totals.assigned} · ${t('Unassigned')}: ${d.totals.unassigned}`}
                  icon={<Inbox className="size-4" />}
                  onClick={() => open('leads')}
                />
                <Metric
                  label={t('Won')}
                  value={`${d.totals.won} · ${d.totals.conversionRate}%`}
                  hint={t('Conversion of leads created in this period')}
                  icon={<Trophy className="size-4" />}
                  tone="success"
                  onClick={() => open('leads', { status: 'WON' })}
                />
                <Metric
                  label={t('First response (median)')}
                  value={mins(d.totals.medianFirstResponseMin)}
                  hint={`${t('Average')}: ${mins(d.totals.avgFirstResponseMin)} · ${t('Responded')}: ${d.totals.responses}`}
                  icon={<Clock3 className="size-4" />}
                />
              </>
            )}
            {d.permissions.deals && (
              <Metric
                label={t('Commission (closed)')}
                value={formatMoneyINR(d.deals.commission)}
                hint={`${d.deals.count} ${t('deals')} · ${formatMoneyINR(d.deals.value)}`}
                icon={<Wallet className="size-4" />}
                onClick={() => open('deals')}
              />
            )}
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            {d.permissions.leads && (
              <>
                <section className="card min-w-0 self-start p-4 xl:col-span-2">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 font-semibold">
                      <BarChart3 className="size-4 text-brand-600" />
                      {t('Daily leads')}
                    </h2>
                    <button type="button" className="min-h-11 text-xs font-semibold text-brand-600" onClick={() => open('leads')}>
                      {t('View records')} <ArrowRight className="inline size-3.5" />
                    </button>
                  </div>
                  <div className="h-64">
                    {d.daily.some((x) => x.count) ? (
                      <ResponsiveContainer>
                        <AreaChart data={d.daily}>
                          <defs>
                            <linearGradient id="analytics-leads" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#7c3aed" stopOpacity={0.3} />
                              <stop offset="100%" stopColor="#7c3aed" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-line)" />
                          <XAxis
                            dataKey="day"
                            tickFormatter={(v) => formatUiDate(v, { day: 'numeric', month: 'short' })}
                            tick={{ fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            minTickGap={30}
                          />
                          <YAxis allowDecimals={false} width={30} axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
                          <Tooltip
                            labelFormatter={(v) => formatUiDate(String(v))}
                            contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-line)', borderRadius: 12 }}
                          />
                          <Area type="monotone" dataKey="count" name={t('Leads')} stroke="#7c3aed" strokeWidth={2.5} fill="url(#analytics-leads)" />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="grid h-full place-content-center text-center text-sm text-muted">
                        <Inbox className="mx-auto mb-2 size-6" />
                        {t('No records in this period')}
                      </div>
                    )}
                  </div>
                </section>
                <section className="card p-4">
                  <h2 className="mb-3 flex items-center gap-2 font-semibold">
                    <Target className="size-4 text-brand-600" />
                    {t('Funnel')}
                  </h2>
                  <p className="mb-2 text-xs text-muted">{t('Current stage of leads created in this period')}</p>
                  <div className="grid grid-cols-2 gap-1">
                    {LEAD_STAGES.map((s) => {
                      const n = d.byStage.find((x) => x.stage === s)?.count ?? 0;
                      return (
                        <button
                          type="button"
                          onClick={() => open('leads', { status: s })}
                          key={s}
                          className="relative flex min-h-11 min-w-0 items-center justify-between gap-2 overflow-hidden rounded-lg bg-surface-2/50 px-2.5 py-2 text-start hover:bg-surface-2"
                        >
                          <span className="min-w-0 text-xs">{t(LEAD_STAGE_LABELS[s])}</span>
                          <span className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-surface-2">
                            <span className="block h-full rounded-full bg-brand-500" style={{ width: `${(n / Math.max(1, d.totals.leads)) * 100}%` }} />
                          </span>
                          <span className="w-7 text-end text-xs font-semibold tabular-nums">{n}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
          {d.permissions.leads && (
            <div className="grid gap-4 xl:grid-cols-3">
              <section className="card min-w-0 self-start p-4 xl:col-span-2">
                <h2 className="mb-3 font-semibold">{t('Source performance')}</h2>
                <div className="grid grid-cols-[minmax(0,1fr)_4rem_4rem_4rem] gap-2 border-b border-line pb-2 text-xs text-muted">
                  <span>{t('Source')}</span>
                  <span className="text-end">{t('Leads')}</span>
                  <span className="text-end">{t('Won')}</span>
                  <span className="text-end">%</span>
                </div>
                {d.bySource.map((s) => (
                  <button
                    type="button"
                    key={s.source}
                    onClick={() => open('leads', { source: s.source })}
                    className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_4rem_4rem_4rem] items-center gap-2 border-b border-line/60 text-start text-sm last:border-0 hover:bg-surface-2"
                  >
                    <span className="truncate font-medium">{t(LEAD_SOURCE_LABELS[s.source as LeadSource] ?? s.source)}</span>
                    <span className="text-end tabular-nums">{s.total}</span>
                    <span className="text-end font-semibold tabular-nums text-emerald-600">{s.won}</span>
                    <span className="text-end tabular-nums text-muted">{s.conversion}%</span>
                  </button>
                ))}
                {!d.bySource.length && <p className="py-8 text-center text-sm text-muted">{t('No records in this period')}</p>}
              </section>
              <section className="card p-4">
                <h2 className="mb-3 flex items-center gap-2 font-semibold">
                  <CalendarCheck className="size-4 text-brand-600" />
                  {t('Visits & follow-ups')}
                </h2>
                <div className="flex gap-5 border-b border-line pb-3">
                  <button type="button" onClick={() => open('visits')} className="min-h-11 text-start">
                    <b className="block text-xl">{count(d.visits)}</b>
                    <span className="text-xs text-muted">{t('Visits')}</span>
                  </button>
                  <button type="button" onClick={() => open('followUps')} className="min-h-11 text-start">
                    <b className="block text-xl">{count(d.followUps)}</b>
                    <span className="text-xs text-muted">{t('Follow-ups')}</span>
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-4">
                  <div>
                    {d.visits.map((v) => (
                      <button
                        type="button"
                        key={v.status}
                        onClick={() => open('visits', { status: v.status })}
                        className="flex min-h-11 w-full items-center justify-between gap-3 text-sm"
                      >
                        <span>{t(statusLabel(v.status))}</span>
                        <b>{v.count}</b>
                      </button>
                    ))}
                  </div>
                  <div>
                    {d.followUps.map((v) => (
                      <button
                        type="button"
                        key={v.status}
                        onClick={() => open('followUps', { status: v.status })}
                        className="flex min-h-11 w-full items-center justify-between gap-3 text-xs text-muted"
                      >
                        <span>
                          {t('Follow-ups')} · {t(statusLabel(v.status))}
                        </span>
                        <b>{v.count}</b>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            {d.permissions.deals && (
              <section className="card p-4">
                <h2 className="mb-4 flex items-center gap-2 font-semibold">
                  <Wallet className="size-4 text-brand-600" />
                  {t('Collections & outstanding')}
                </h2>
                <p className="mb-4 text-xs leading-5 text-muted">{t('Issued invoices created in this period. Verified payments and balances as of now.')}</p>
                <div className="grid grid-cols-2 gap-4">
                  <button type="button" onClick={() => open('invoices')} className="min-h-11 text-start">
                    <span className="block text-xs text-muted">{t('Invoiced')}</span>
                    <b className="mt-1 block text-lg">{formatMoneyINR(d.invoices.total)}</b>
                  </button>
                  <button type="button" onClick={() => open('invoices')} className="min-h-11 text-start">
                    <span className="block text-xs text-muted">{t('Verified receipts')}</span>
                    <b className="mt-1 block text-lg text-emerald-600">{formatMoneyINR(d.invoices.received)}</b>
                  </button>
                  <button type="button" onClick={() => open('invoices')} className="min-h-11 text-start">
                    <span className="block text-xs text-muted">{t('Outstanding')}</span>
                    <b className="mt-1 block text-lg text-amber-600">{formatMoneyINR(d.invoices.outstanding)}</b>
                  </button>
                  <div>
                    <span className="block text-xs text-muted">{t('Overdue balance')}</span>
                    <b className="mt-1 block text-lg">{formatMoneyINR(d.invoices.overdue)}</b>
                  </div>
                </div>
                <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
                  {t('Deal commission pending')}: <b>{formatMoneyINR(d.deals.pending)}</b>
                </p>
              </section>
            )}
            {d.permissions.inventory && (
              <section className="card p-4">
                <h2 className="mb-1 flex items-center gap-2 font-semibold">
                  <Layers className="size-4 text-brand-600" />
                  {t('Inventory overview')}
                </h2>
                <p className="mb-3 text-xs text-muted">{t('Current visible inventory · date and lead filters do not apply')}</p>
                {d.inventory.map((s) => (
                  <button
                    type="button"
                    key={s.status}
                    onClick={() => open('inventory', { status: s.status })}
                    className="flex min-h-11 w-full items-center justify-between border-b border-line/60 text-sm last:border-0"
                  >
                    <span>{t(statusLabel(s.status))}</span>
                    <b className="tabular-nums">{s.count}</b>
                  </button>
                ))}
                {!d.inventory.length && <p className="py-6 text-sm text-muted">{t('No inventory yet')}</p>}
              </section>
            )}
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {d.permissions.team && (
              <section className="card min-w-0 overflow-hidden">
                <h2 className="flex items-center gap-2 p-4 font-semibold">
                  <Users className="size-4 text-brand-600" />
                  {t('Agent performance')}
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[32rem] text-sm [&_th]:whitespace-nowrap">
                    <thead className="bg-surface-2 text-start text-xs text-muted">
                      <tr>
                        <th className="p-3 text-start">{t('Agent')}</th>
                        <th className="p-3">{t('Leads')}</th>
                        <th className="p-3">{t('Won')}</th>
                        <th className="p-3">%</th>
                        <th className="p-3">{t('Activities')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.agents.map((a) => (
                        <tr key={a.id} className="border-t border-line">
                          <td className="max-w-52 p-3">
                            <button
                              type="button"
                              onClick={() => open('leads', { agentId: a.id })}
                              className="min-h-11 break-words text-start font-medium text-brand-600"
                              data-no-i18n
                            >
                              {a.name}
                            </button>
                          </td>
                          <td className="p-3 text-center whitespace-nowrap">{a.leads}</td>
                          <td className="p-3 text-center whitespace-nowrap">{a.won}</td>
                          <td className="p-3 text-center whitespace-nowrap">{a.leads ? Math.round((a.won / a.leads) * 1000) / 10 : 0}%</td>
                          <td className="p-3 text-center whitespace-nowrap">{a.activities}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!d.agents.length && <p className="p-4 text-sm text-muted">{t('No records in this period')}</p>}
              </section>
            )}
            {d.permissions.inventory && (
              <section className="card min-w-0 p-4">
                <h2 className="mb-1 font-semibold">{t('Top listings')}</h2>
                <p className="mb-3 text-xs text-muted">{t('Lifetime views and enquiries')}</p>
                {d.topListings.map((l, i) => (
                  <ListingLink key={l.id} slug={l.slug} className="flex min-h-12 items-center gap-3 border-b border-line/60 py-2 text-sm last:border-0">
                    <span className="w-4 shrink-0 text-xs text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium" data-no-i18n>
                      {l.title}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-muted">
                      <Eye className="size-3.5" />
                      {l.views}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-brand-600">
                      <MessageSquare className="size-3.5" />
                      {l.enquiryCount}
                    </span>
                  </ListingLink>
                ))}
                {!d.topListings.length && <p className="py-6 text-sm text-muted">{t('No listings yet')}</p>}
              </section>
            )}
          </div>
          <p className="flex items-start gap-2 text-xs leading-5 text-muted">
            <CheckCheck className="mt-0.5 size-4 shrink-0" />
            {t('Only records permitted for your role and workspace are included.')}
          </p>
        </div>
      )}
      <Dialog
        open={!!activeRecord}
        onOpenChange={(v) => !v && setRecord(null)}
        title={t(activeRecord ? labels[activeRecord.kind] : 'Records')}
        description={t('Records matching the selected filters and your current access.')}
        size="lg"
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
      >
        {records.isError ? (
          <ApiErrorState error={records.error} onRetry={() => records.refetch()} />
        ) : !records.data ? (
          <LoadingArtwork className="h-60" />
        ) : (
          <>
            <p className="mb-3 text-xs text-muted">
              {t('Records')}: {records.data.total}
            </p>
            <div className="divide-y divide-line">
              {records.data.items.map((r) => (
                <Link key={r.id} href={r.webHref} className="flex min-h-16 items-center gap-3 py-3" onClick={() => setRecord(null)}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold" data-no-i18n>
                      {r.title}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {t(statusLabel(r.status))} · {formatUiDate(r.date)}
                      {r.amount != null ? ` · ${formatMoneyINR(r.amount)}` : ''}
                    </p>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-brand-600" />
                </Link>
              ))}
              {!records.data.items.length && <p className="py-10 text-center text-sm text-muted">{t('No records in this period')}</p>}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
              <Button
                variant="ghost"
                size="sm"
                disabled={!activeRecord || activeRecord.page === 1}
                onClick={() => setRecord((r) => (r ? { ...r, page: r.page - 1 } : null))}
              >
                <ChevronLeft className="size-4" />
                {t('Previous')}
              </Button>
              <span className="text-xs tabular-nums text-muted">
                {records.data.page} / {Math.max(1, records.data.totalPages)}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={!activeRecord || activeRecord.page >= records.data.totalPages}
                onClick={() => setRecord((r) => (r ? { ...r, page: r.page + 1 } : null))}
              >
                {t('Next')}
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
