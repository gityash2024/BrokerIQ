'use client';
import { formatUiDateTime } from '@brokeriq/shared';
import { displayCalendarDate } from '@brokeriq/shared';
import { DateInput } from '@/components/ui/date-input';

import { useRouteState } from '@/lib/navigation';
import { InlineLoader } from '@/components/ui/request-loader';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Label, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowUpRight, CalendarDays, RefreshCw, ShieldCheck, Activity, Building2, Users, Inbox, ClipboardList, Clock3 } from 'lucide-react';
import { workspaceHrefAllowed, type DashboardData, type DashboardChart, dashboardQuerySchema } from '@brokeriq/shared';
import { useConfig } from '@/lib/config';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ApiErrorState } from '@/components/ui/api-error';
import { Button } from '@/components/ui/button';
function Link({ href, children, ...props }: { href: string; children: React.ReactNode; className?: string; title?: string }) {
  const { user } = useAuth();
  const { modules } = useConfig();
  return workspaceHrefAllowed(modules, user?.role ?? 'PUBLIC', href) ? (
    <NextLink href={href} {...props}>
      {children}
    </NextLink>
  ) : (
    <div {...props}>{children}</div>
  );
}
const COLORS = ['#4f46e5', '#0369a1', '#c27817', '#b95368', '#6269ad', '#458768', '#667b80'];
function MetricIcon({ name }: { name: string }) {
  const Icon = /visit|schedule/i.test(name)
    ? CalendarDays
    : /follow|overdue/i.test(name)
      ? Clock3
      : /lead|user|member|agent/i.test(name)
        ? Users
        : /message|chat|enquir/i.test(name)
          ? Inbox
          : /source|review|requirement/i.test(name)
            ? ClipboardList
            : Building2;
  return <Icon className="size-4" aria-hidden="true" />;
}
function Chart({ chart }: { chart: DashboardChart }) {
  const router = useRouter();
  const { modules } = useConfig();
  const { user } = useAuth();
  const nonzero = chart.points.some((p) => p.value > 0);
  const open = (point: any) => {
    const href = point?.payload?.href ?? point?.href;
    if (typeof href === 'string' && workspaceHrefAllowed(modules, user?.role ?? 'PUBLIC', href)) router.push(href);
  };
  return (
    <section className="dashboard-chart card min-w-0 overflow-hidden p-4">
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 className="font-display text-sm font-semibold">{chart.title}</h2>
        <span className="rounded-md bg-surface-2 px-2 py-1 text-[9px] font-semibold tracking-wide text-muted uppercase">
          {chart.scope === 'current' ? 'Current snapshot' : 'Selected period'}
        </span>
      </div>
      {nonzero ? (
        <div className="h-56 w-full" role="img" aria-label={`${chart.title}. ${chart.points.map((p) => `${p.label}: ${p.value}`).join(', ')}`}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            {chart.kind === 'line' ? (
              <AreaChart data={chart.points} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis
                  dataKey="label"
                  tickFormatter={(v) => String(v).slice(5)}
                  tick={{ fontSize: 10, fill: 'var(--muted)' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--muted)' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12 }} />
                <Area
                  dataKey="value"
                  name="Records"
                  stroke={COLORS[0]}
                  fill={COLORS[0]}
                  fillOpacity={0.1}
                  strokeWidth={2.5}
                  isAnimationActive={false}
                  activeDot={{ onClick: (_: any, point: any) => open(point) }}
                />
              </AreaChart>
            ) : chart.kind === 'donut' ? (
              <PieChart>
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12 }} />
                <Pie
                  data={chart.points}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={62}
                  outerRadius={88}
                  paddingAngle={3}
                  onClick={open}
                  isAnimationActive={false}
                >
                  {chart.points.map((p, i) => (
                    <Cell key={p.key} fill={COLORS[i % COLORS.length]} />
                  ))}
                  <Label
                    value={chart.points.reduce((sum, p) => sum + p.value, 0).toLocaleString('en-IN')}
                    position="center"
                    fill="var(--fg)"
                    style={{ fontWeight: 750, fontSize: 24 }}
                  />
                </Pie>
              </PieChart>
            ) : (
              <BarChart data={chart.points} margin={{ top: 8, right: 8, left: -22, bottom: 20 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 9, fill: 'var(--muted)' }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  tickFormatter={(v) => (String(v).length > 14 ? String(v).slice(0, 12) + '…' : String(v))}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--muted)' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="value" name="Records" radius={[5, 5, 0, 0]} maxBarSize={42} onClick={open} isAnimationActive={false}>
                  {chart.points.map((p, i) => (
                    <Cell key={p.key} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="grid h-36 place-items-center rounded-lg bg-surface-2/60 px-4 text-center">
          <div>
            <Activity className="mx-auto mb-3 size-6 text-subtle" />
            <p className="text-sm font-medium">No activity recorded</p>
            <p className="mt-1 text-xs text-muted">Real activity will appear here as it happens.</p>
          </div>
        </div>
      )}
      {chart.kind === 'donut' && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          {chart.points.map((p, i) => (
            <Link key={p.key} href={p.href} className="flex min-h-8 items-center gap-2 text-[10px] text-muted">
              <span className="size-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
              {p.label}
              <b className="text-fg">{p.value.toLocaleString('en-IN')}</b>
            </Link>
          ))}
        </div>
      )}
      <details className="mt-4 border-t border-line pt-3">
        <summary className="cursor-pointer text-xs font-semibold text-brand-600">View data & open records</summary>
        <div className="mt-3 max-h-48 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted">
                <th className="py-2 text-left">{chart.kind === 'line' ? 'Date' : 'Category'}</th>
                <th className="text-right">Records</th>
              </tr>
            </thead>
            <tbody>
              {chart.points.map((p) => (
                <tr key={p.key} className="border-t border-line">
                  <td className="py-2">
                    <Link className="text-brand-600 hover:underline" href={p.href}>
                      {p.label} ↗
                    </Link>
                  </td>
                  <td className="text-right tabular-nums">{p.value.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
export function EnterpriseDashboard({ role, overview, children }: { role: DashboardData['role']; overview?: React.ReactNode; children?: React.ReactNode }) {
  const { user } = useAuth();
  const { modules } = useConfig();
  const [range, setRange] = useRouteState('dashboard.range', '30');
  const [dates, setDates] = useRouteState('dashboard.dates', { from: '', to: '' });
  const [custom, setCustom] = useRouteState<{ from: string; to: string } | null>('dashboard.custom', null);
  const [validation, setValidation] = useState('');
  const query = custom ? new URLSearchParams(custom) : new URLSearchParams({ days: range === 'custom' ? '30' : range });
  const url = role === 'admin' ? '/admin/dashboard/metrics' : role === 'broker' ? '/broker/dashboard/metrics' : '/me/dashboard';
  const q = useQuery({
    queryKey: ['enterprise-dashboard', role, user?.id, query.toString()],
    queryFn: () => api<DashboardData>(url + '?' + query),
    refetchInterval: 60000,
  });
  const d = q.data;
  return (
    <div className="dashboard-workspace space-y-4">
      <header className="dashboard-heading flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            {role === 'admin' ? 'Platform overview' : role === 'broker' ? 'Today' : 'My overview'}
          </h1>
          <p className="mt-1 max-w-lg text-sm text-muted">
            {role === 'admin'
              ? 'People, properties and the work that needs your attention.'
              : role === 'broker'
                ? user?.role === 'BROKER_AGENT'
                  ? 'Your assigned leads, follow-ups and performance targets.'
                  : 'Your inventory, relationships and next actions, connected.'
                : 'Your favourites, conversations and next visit, together.'}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" size="sm" onClick={() => q.refetch()} aria-label="Refresh dashboard">
            {q.isFetching ? <InlineLoader className="size-4" /> : <RefreshCw className="size-4" />}
          </Button>
          <Button
            size="sm"
            href={
              role === 'admin'
                ? '/admin/moderation'
                : role === 'broker'
                  ? user?.role === 'BROKER_AGENT'
                    ? '/broker/leads'
                    : '/broker/inventory'
                  : '/user/search'
            }
          >
            {role === 'admin' ? 'Review listings' : role === 'broker' ? (user?.role === 'BROKER_AGENT' ? 'Open leads' : 'Open inventory') : 'Explore rentals'}
            <ArrowUpRight className="size-4" />
          </Button>
        </div>
      </header>
      {role === 'admin' && (
        <nav aria-label="Admin quick actions" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {[
            { href: '/admin/moderation', label: 'Review listings', icon: ShieldCheck },
            { href: '/admin/team', label: 'Team', icon: Users },
            { href: '/admin/team/time-logging', label: 'Time logging', icon: Clock3 },
            { href: '/admin/modules', label: 'Modules', icon: Building2 },
            { href: '/admin/settings/integrations', label: 'Connections', icon: Activity },
          ]
            .filter((item) => workspaceHrefAllowed(modules, user?.role ?? 'PUBLIC', item.href))
            .map((item) => (
              <NextLink
                key={item.href}
                href={item.href}
                className="group flex min-h-14 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-fg shadow-[var(--shadow-card)] transition-colors hover:border-brand-200 hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:hover:bg-brand-500/10"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-100/70 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                  <item.icon className="size-4" aria-hidden="true" />
                </span>
                <span>{item.label}</span>
                <ArrowUpRight
                  className="ml-auto size-4 shrink-0 text-subtle transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </NextLink>
            ))}
        </nav>
      )}
      <div className="dashboard-report-controls">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="size-4 text-brand-600" />
          <label className="sr-only" htmlFor="report-period">
            Reporting period
          </label>
          <select
            id="report-period"
            value={range}
            onChange={(e) => {
              setRange(e.target.value);
              if (e.target.value !== 'custom') setCustom(null);
            }}
            className="min-h-11 rounded-xl border border-line bg-surface px-3 text-xs font-semibold"
          >
            {['7', '30', '90'].map((v) => (
              <option key={v} value={v}>
                Last {v} days
              </option>
            ))}
            <option value="custom">Custom dates</option>
          </select>
          {range === 'custom' && (
            <>
              <DateInput
                aria-label="From date"
                type="date"
                value={dates.from}
                onChange={(e) => setDates({ ...dates, from: e.target.value })}
                className="min-h-11 rounded-xl border border-line bg-surface px-3 text-xs"
              />
              <DateInput
                aria-label="To date"
                type="date"
                value={dates.to}
                onChange={(e) => setDates({ ...dates, to: e.target.value })}
                className="min-h-11 rounded-xl border border-line bg-surface px-3 text-xs"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const parsed = dashboardQuerySchema.safeParse(dates);
                  if (!parsed.success) {
                    setValidation(parsed.error.issues[0].message);
                    return;
                  }
                  setValidation('');
                  setCustom(dates);
                }}
              >
                Apply
              </Button>
            </>
          )}
        </div>
        <p className="text-[10px] text-muted">
          {d ? `${displayCalendarDate(d.period.from)} — ${displayCalendarDate(d.period.to)} · IST` : 'Loading reporting period…'}
        </p>
      </div>
      {validation && (
        <p role="alert" className="text-sm text-rose-600">
          {validation}
        </p>
      )}
      {q.error && <ApiErrorState error={q.error} onRetry={() => q.refetch()} />}
      {!d && overview && <div className="dashboard-overview grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">{overview}</div>}
      {!d && !q.error ? (
        <div className="dashboard-metrics grid grid-cols-2 md:grid-cols-4">{<LoadingArtwork variant="metrics" className="col-span-full h-52 md:h-28" />}</div>
      ) : (
        d && (
          <>
            <div className="dashboard-metrics grid grid-cols-2 md:grid-cols-4">
              {d.metrics.map((m) => (
                <Link key={m.key} href={m.href} title={m.definition} className="dashboard-metric group relative">
                  <div className="flex items-start justify-between gap-2">
                    <span className="dashboard-metric-icon">
                      <MetricIcon name={m.key + ' ' + m.label} />
                    </span>
                    <p className="metric-label">{m.label}</p>
                    <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-subtle transition-transform group-hover:-translate-y-0.5" />
                  </div>
                  <p className="metric-value">{m.value === null ? '—' : m.value.toLocaleString('en-IN')}</p>
                  <p className="metric-definition mt-1 text-xs leading-4 text-muted">{m.definition}</p>
                </Link>
              ))}
            </div>
            {overview && <div className="dashboard-overview grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">{overview}</div>}
            <div className="dashboard-charts grid gap-4 lg:grid-cols-2">
              {d.charts.map((c) => (
                <Chart key={c.key} chart={c} />
              ))}
            </div>
            {!!d.integrations?.length && (
              <section className="card p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
                    <ShieldCheck className="size-4 text-brand-600" />
                    Connection readiness
                  </h2>
                  <Link href="/admin/settings/integrations" className="text-xs font-semibold text-brand-600">
                    Manage →
                  </Link>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {d.integrations.map((i) => (
                    <div key={i.key} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3 text-xs">
                      <span className="font-medium">{i.name}</span>
                      <span className={i.configured && i.tested ? 'text-emerald-600' : 'text-amber-700 dark:text-amber-300'}>
                        {!i.configured ? 'Setup needed' : i.tested ? 'Test passed' : 'Test needed'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <p className="text-[10px] text-muted">
              Updated {formatUiDateTime(new Date(d.generatedAt), { timeZone: 'Asia/Kolkata' })} IST · Current snapshots and period activity are labelled
              separately.
            </p>
          </>
        )
      )}
      {children}
    </div>
  );
}
