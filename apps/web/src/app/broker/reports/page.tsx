'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Download, FileSpreadsheet, IndianRupee, Receipt, RefreshCw, Users } from 'lucide-react';
import { formatMoneyINR, formatUiDate, hasDelegatedAccess, REPORT_OPERATIONAL_EXPORTS, type OperationalReportKind } from '@brokeriq/shared';
import { api, apiBlob, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { qs } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { SortableTh, useSortableTable } from '@/components/ui/sortable-header';

type Monthly = {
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
type Report = {
  from: string;
  to: string;
  totals: Omit<Monthly, 'month'> & { leads: number; visits: number; pending: number; invoicesPaid: number };
  months: Monthly[];
  agents: { id: string | null; agent: string; deals: number; commission: number }[];
};
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const fyStart = () => {
  const [y, m] = istToday().split('-').map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
};
const exports = [
  { key: 'pdf', label: 'Business PDF', format: 'pdf' },
  { key: 'deals', label: 'Deals CSV', format: 'csv', type: 'deals' },
  { key: 'invoices', label: 'Invoices CSV', format: 'csv', type: 'invoices' },
  { key: 'gst', label: 'GST CSV', format: 'csv', type: 'gst' },
  { key: 'agents', label: 'Agents CSV', format: 'csv', type: 'agents' },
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
const columns = [
  { key: 'month', label: 'Month' },
  { key: 'deals', label: 'Deals' },
  { key: 'dealValue', label: 'Deal value' },
  { key: 'commission', label: 'Commission' },
  { key: 'received', label: 'Commission received' },
  { key: 'invoiced', label: 'Invoiced' },
  { key: 'invoiceReceived', label: 'Verified receipts' },
  { key: 'invoiceOutstanding', label: 'Outstanding' },
  { key: 'gst', label: 'GST' },
] as const;

function Stat({ label, value, hint, icon, tone }: { label: string; value: string | number; hint?: string; icon: React.ReactNode; tone?: string }) {
  return (
    <div className="card min-w-0 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">{label}</p>
        <span className={tone === 'warning' ? 'text-amber-600' : 'text-brand-600'}>{icon}</span>
      </div>
      <p className="mt-2 break-words text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-xs leading-5 text-muted">{hint}</p>}
    </div>
  );
}

export default function ReportsPage() {
  const { user, ready } = useAuth();
  const { t, lang } = useI18n();
  const scope = JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions]);
  const [from, setFrom] = useState(fyStart);
  const [to, setTo] = useState(istToday);
  const [exportKind, setExportKind] = useState<string>('pdf');
  const [busy, setBusy] = useState(false);
  const valid = !!from && !!to && from <= to;
  const query = qs({ from, to });
  const q = useQuery({
    queryKey: ['broker-reports', scope, from, to],
    queryFn: () => api<Report>(`/broker/reports${query}`),
    enabled: ready && !!user && valid,
  });
  const canExport = !!user && hasDelegatedAccess(user, 'reports', 'view', 'export');
  const canDetails = !!user && ['deals', 'leads', 'inventory'].every((module) => hasDelegatedAccess(user, module, 'view'));
  const availableExports = exports.filter((item) =>
    'permission' in item ? hasDelegatedAccess(user, item.permission, 'view') : canDetails || ['gst', 'agents'].includes(item.key),
  );
  const selectedExport = availableExports.some((x) => x.key === exportKind) ? exportKind : (availableExports[0]?.key ?? 'gst');
  const { sortColumn, sortDirection, handleSort } = useSortableTable<keyof Monthly>();
  const sortedMonths = useMemo(() => {
    const list = [...(q.data?.months ?? [])];
    if (!sortColumn || !sortDirection) return list;
    return list.sort((a, b) => {
      const diff = sortColumn === 'month' ? a.month.localeCompare(b.month) : Number(a[sortColumn]) - Number(b[sortColumn]);
      return sortDirection === 'asc' ? diff : -diff;
    });
  }, [q.data?.months, sortColumn, sortDirection]);
  const download = async () => {
    const owner = captureAccountContext();
    const selected = availableExports.find((item) => item.key === selectedExport);
    if (!selected) return;
    setBusy(true);
    try {
      const type = 'type' in selected ? selected.type : undefined;
      const path = `/broker/reports/export.${selected.format}${qs({ from, to, type, lang: lang ?? 'en' })}`;
      const blob = await apiBlob(path);
      assertAccountContext(owner);
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), {
        href: url,
        download: `${type ?? 'business-report'}_${from}_to_${to}.${selected.format}`,
      });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      try {
        assertAccountContext(owner);
        toast.error(errorMessage(e));
      } catch {
        /* Account changed; the new workspace owns feedback. */
      }
    } finally {
      setBusy(false);
    }
  };
  const summary = q.data?.totals;
  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'}>
      <PageHeader
        title={t('Reports & GST')}
        subtitle={t('Deals, invoices and verified balances from your records.')}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={q.isFetching || !valid} aria-label={t('Refresh')} onClick={() => q.refetch()}>
              <RefreshCw className="size-4" />
            </Button>
            <Link href="/broker/analytics" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold">
              <ArrowLeft className="size-4" />
              {t('Analytics')}
            </Link>
          </div>
        }
      />
      <div className="card mb-4 grid grid-cols-2 items-end gap-3 p-4 sm:flex sm:flex-wrap">
        <Field label={t('From')} className="min-w-0 flex-1 sm:min-w-36">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t('To')} className="min-w-0 flex-1 sm:min-w-36">
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
        {canExport && (
          <>
            <Field label={t('Export')} className="min-w-0 flex-1 sm:min-w-40">
              <Select value={selectedExport} onChange={(e) => setExportKind(e.target.value)}>
                {availableExports.map((x) => (
                  <option key={x.key} value={x.key}>
                    {t(x.label)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button className="justify-self-end" size="sm" variant="secondary" loading={busy} disabled={busy || !q.data || !valid} onClick={download}>
              <Download className="size-4" />
              {t('Download')}
            </Button>
          </>
        )}
      </div>
      {!valid ? (
        <p role="alert" className="card p-4 text-sm text-rose-600">
          {t('Select a valid date range.')}
        </p>
      ) : q.isError ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !summary ? (
        <LoadingArtwork className="h-64" />
      ) : (
        <div className="space-y-4">
          <p className="text-xs leading-5 text-muted">
            {t('IST · Deals by close date, invoices by creation date. Balances reflect verified payments as of now.')}
          </p>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat
              label={t('Deals closed')}
              value={summary.deals}
              icon={<Users className="size-4" />}
              hint={`${summary.leads} ${t('leads')} · ${summary.visits} ${t('visits')}`}
            />
            <Stat
              label={t('Commission')}
              value={formatMoneyINR(summary.commission)}
              icon={<IndianRupee className="size-4" />}
              hint={`${t('Commission received')}: ${formatMoneyINR(summary.received)}`}
            />
            <Stat label={t('Deal commission pending')} value={formatMoneyINR(summary.pending)} icon={<IndianRupee className="size-4" />} tone="warning" />
            <Stat
              label={t('Invoiced')}
              value={formatMoneyINR(summary.invoiced)}
              icon={<Receipt className="size-4" />}
              hint={`${t('GST')}: ${formatMoneyINR(summary.gst)}`}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="card flex items-center gap-3 p-4">
              <span className="rounded-xl bg-emerald-500/10 p-2 text-emerald-600">
                <Receipt className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted">{t('Verified receipts')}</p>
                <b className="mt-1 block break-words text-xl tabular-nums">{formatMoneyINR(summary.invoiceReceived)}</b>
              </div>
            </div>
            <div className="card flex items-center gap-3 p-4">
              <span className="rounded-xl bg-amber-500/10 p-2 text-amber-600">
                <FileSpreadsheet className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted">{t('Invoice outstanding')}</p>
                <b className="mt-1 block break-words text-xl tabular-nums">{formatMoneyINR(summary.invoiceOutstanding)}</b>
              </div>
            </div>
          </div>
          <section className="card overflow-hidden">
            <h2 className="p-4 font-semibold">{t('Monthly summary')}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-sm [&_th]:whitespace-nowrap [&_th_button_span]:whitespace-nowrap">
                <thead className="border-b border-line bg-surface-2 text-start text-xs text-muted">
                  <tr>
                    {columns.map(({ key, label }) => (
                      <SortableTh key={key} column={key} sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort}>
                        {t(label)}
                      </SortableTh>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedMonths.map((m) => (
                    <tr key={m.month} className="border-t border-line">
                      <td className="px-4 py-3 font-semibold whitespace-nowrap">
                        {formatUiDate(`${m.month}-01T00:00:00+05:30`, { month: 'short', year: 'numeric' })}
                      </td>
                      {columns.slice(1).map(({ key }) => (
                        <td key={key} className="px-4 py-3 tabular-nums whitespace-nowrap">
                          {key === 'deals' ? m.deals : formatMoneyINR(Number(m[key]))}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {!sortedMonths.length && (
                    <tr>
                      <td colSpan={columns.length} className="px-4 py-10 text-center text-muted">
                        {t('No records in this period')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
          {!!q.data?.agents.length && (
            <section className="card p-4">
              <h2 className="mb-2 flex items-center gap-2 font-semibold">
                <Users className="size-4 text-brand-600" />
                {t('Agent performance')}
              </h2>
              <ul className="divide-y divide-line text-sm">
                {q.data.agents.map((a, i) => (
                  <li key={a.id ?? `unassigned-${i}`} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0 break-words font-medium" data-no-i18n>
                      {a.agent}
                    </span>
                    <span className="shrink-0 text-end text-xs text-muted">
                      {a.deals} {t('deals')}
                      <b className="mt-1 block text-sm text-fg">{formatMoneyINR(a.commission)}</b>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-xs leading-5 text-muted">{t('Figures come from BrokerIQ records. Reconcile with your accountant before filing.')}</p>
        </div>
      )}
    </div>
  );
}
