'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, CreditCard, Download, ExternalLink, FileText, Gauge, History, RefreshCw, ShieldCheck, TicketPercent } from 'lucide-react';
import { toast } from 'sonner';
import { formatUiDateTime, billingDaysRemaining } from '@brokeriq/shared';
import { AccountScopeChangedError, ApiError, api, apiBlob, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useFreeMode } from '@/lib/config';
import { payWithRazorpay } from '@/lib/razorpay';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { Badge, Empty, PageLoader } from '@/components/ui/misc';
import { ApiErrorState, IntegrationBanner } from '@/components/ui/api-error';
import { Dialog } from '@/components/ui/dialog';
import { SortableTh, useSortableTable } from '@/components/ui/sortable-header';

type Plan = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  priceMonthly: number;
  priceYearly: number;
  features: string[];
  isPopular?: boolean;
};
type Subscription = {
  plan: Plan;
  status: string;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  trialEndsAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  source?: string;
  grantId?: string;
};
type Grant = { id: string; plan: Plan; startsAt: string; endsAt: string | null; reason: string; revokedAt?: string | null; source?: string };
type Payment = {
  id: string;
  purpose: string;
  provider?: string;
  amount: number;
  currency: string;
  status: string;
  billingCycle?: string;
  paidAt?: string | null;
  createdAt: string;
  invoiceNumber?: string | null;
  meta?: { weeks?: number; entitlementReview?: string; credit?: { remaining: number } } | null;
};
type Overview = {
  serverTime?: string;
  subscription: Subscription | null;
  effectiveSubscription?: Subscription | null;
  manualGrants?: Grant[];
  payments: Payment[];
  limits: { plan: string; status: string; limits: Record<string, number> };
  usage: Record<string, number>;
  gstPercent: number;
  razorpayReady: boolean;
  stripeTestReady?: boolean;
  freeMode?: boolean;
};
const METERS = [
  ['leadsPerMonth', 'Leads this month'],
  ['activeListings', 'Active listings'],
  ['agents', 'Team members'],
  ['aiCredits', 'AI credits this month'],
  ['automations', 'Active automations'],
  ['connectors', 'Portal connectors'],
] as const;
const statusLabel: Record<string, string> = {
  ACTIVE: 'Active',
  TRIALING: 'Trial',
  PAST_DUE: 'Past due',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  PAID: 'Paid',
  CREATED: 'Payment pending',
  FAILED: 'Failed',
  REFUNDED: 'Refunded',
};
const money = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
const date = (v?: string | null) => (v && Number.isFinite(new Date(v).getTime()) ? formatUiDateTime(v) : '—');

export default function BillingPage() {
  const { user, ready } = useAuth();
  const { t, lang } = useI18n();
  const configuredFreeMode = useFreeMode();
  const qc = useQueryClient();
  const scope = JSON.stringify([user?.id, user?.role, user?.organization?.id]);
  const manager = user?.role === 'BROKER_ADMIN';
  const [tab, setTab] = useState<'overview' | 'plans' | 'payments'>('overview');
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [provider, setProvider] = useState<'stripe' | 'razorpay'>('stripe');
  const [coupon, setCoupon] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [integrationError, setIntegrationError] = useState<ApiError | null>(null);
  const [cancelReview, setCancelReview] = useState(false);
  const busyRef = useRef(false);
  const checkoutIntent = useRef({ signature: '', key: '' });
  const q = useQuery({ queryKey: ['billing', scope], queryFn: () => api<Overview>('/broker/billing'), enabled: manager });
  const [, clockTick] = useState(0);
  const observedClock = useMemo(() => ({ server: Date.parse(q.data?.serverTime ?? '') || Date.now(), mono: performance.now() }), [q.data]);
  useEffect(() => {
    const timer = setInterval(() => clockTick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const serverNow = observedClock.server + Math.max(0, performance.now() - observedClock.mono);
  const plans = useQuery({ queryKey: ['plans', scope], queryFn: () => api<Plan[]>('/broker/billing/plans'), enabled: manager });
  const { sortColumn, sortDirection, handleSort } = useSortableTable<'date' | 'purpose' | 'amount' | 'status'>();
  useEffect(() => {
    setTab('overview');
    setCoupon('');
    setBusy(null);
    setCancelReview(false);
    setIntegrationError(null);
    busyRef.current = false;
    checkoutIntent.current = { signature: '', key: '' };
  }, [scope]);
  const refresh = async () => {
    await Promise.all([q.refetch(), plans.refetch()]);
  };
  const paymentRows = useMemo(() => {
    const rows = [...(q.data?.payments ?? [])];
    if (!sortColumn || !sortDirection) return rows;
    return rows.sort((a, b) => {
      const diff =
        sortColumn === 'date'
          ? new Date(a.paidAt ?? a.createdAt).getTime() - new Date(b.paidAt ?? b.createdAt).getTime()
          : sortColumn === 'amount'
            ? a.amount - b.amount
            : String(a[sortColumn]).localeCompare(String(b[sortColumn]));
      return sortDirection === 'asc' ? diff : -diff;
    });
  }, [q.data?.payments, sortColumn, sortDirection]);
  const handleError = (error: unknown) => {
    if (error instanceof AccountScopeChangedError) return;
    if (error instanceof ApiError && error.isNotConfigured) setIntegrationError(error);
    else toast.error(errorMessage(error));
  };
  const buy = async (planCode: string) => {
    if (busyRef.current || !q.data || (q.data.freeMode ?? configuredFreeMode)) return;
    const owner = captureAccountContext();
    busyRef.current = true;
    setBusy(planCode);
    setIntegrationError(null);
    try {
      const options = { planCode, cycle, coupon: coupon.trim() || undefined };
      const signature = JSON.stringify([owner.scope, provider, options]);
      if (checkoutIntent.current.signature !== signature) checkoutIntent.current = { signature, key: crypto.randomUUID() };
      const body = { ...options, idempotencyKey: checkoutIntent.current.key };
      if (provider === 'stripe' && q.data.stripeTestReady) {
        const checkout = await api<{ url: string; paymentId: string }>('/broker/billing/stripe/checkout', { method: 'POST', body, ownerContext: owner });
        assertAccountContext(owner);
        const url = new URL(checkout.url);
        if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Checkout link is invalid. Refresh and try again.');
        window.location.assign(url.href);
      } else {
        const order = await api<Parameters<typeof payWithRazorpay>[0]>('/broker/billing/checkout', { method: 'POST', body, ownerContext: owner });
        assertAccountContext(owner);
        if (await payWithRazorpay(order)) {
          assertAccountContext(owner);
          checkoutIntent.current = { signature: '', key: '' };
          toast.success(t('Payment received. Check the confirmed plan and payment status below.'));
          await refresh();
          await qc.invalidateQueries({ queryKey: ['broker-dashboard'] });
        }
      }
    } catch (error) {
      handleError(error);
    } finally {
      try {
        assertAccountContext(owner);
        busyRef.current = false;
        setBusy(null);
      } catch {
        /* A switched account owns its own state. */
      }
    }
  };
  const invoice = async (payment: Payment) => {
    if (busyRef.current) return;
    const owner = captureAccountContext();
    busyRef.current = true;
    setBusy(payment.id);
    let url: string | undefined;
    try {
      const blob = await apiBlob(`/billing/payments/${payment.id}/invoice?lang=${lang ?? 'en'}`);
      assertAccountContext(owner);
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(payment.invoiceNumber ?? 'invoice').replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
      a.click();
    } catch (error) {
      handleError(error);
    } finally {
      if (url) URL.revokeObjectURL(url);
      try {
        assertAccountContext(owner);
        busyRef.current = false;
        setBusy(null);
      } catch {
        /* Switched account. */
      }
    }
  };
  const cancel = async () => {
    if (busyRef.current || !q.data?.subscription) return;
    const owner = captureAccountContext();
    busyRef.current = true;
    setBusy('cancel');
    try {
      await api('/broker/billing/cancel', { method: 'POST', body: { cancel: !q.data.subscription.cancelAtPeriodEnd }, ownerContext: owner });
      assertAccountContext(owner);
      setCancelReview(false);
      await refresh();
      toast.success(t('Plan end-of-term preference saved.'));
    } catch (error) {
      handleError(error);
    } finally {
      try {
        assertAccountContext(owner);
        busyRef.current = false;
        setBusy(null);
      } catch {
        /* Switched account. */
      }
    }
  };
  if (!ready || (manager && q.isPending)) return <PageLoader />;
  if (!manager)
    return (
      <>
        <PageHeader title={t('Plan & billing')} />
        <Empty icon={<ShieldCheck className="size-6" />} title={t('Only the firm admin can manage billing.')} />
      </>
    );
  if (q.isError)
    return (
      <>
        <PageHeader title={t('Plan & billing')} />
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      </>
    );
  const d = q.data!;
  const freeMode = d.freeMode ?? configuredFreeMode;
  const sub = d.effectiveSubscription ?? d.subscription;
  const underlying = d.subscription;
  const current = sub?.plan?.code ?? d.limits.plan;
  const expiry = sub?.trialEndsAt ?? sub?.currentPeriodEnd;
  const trialRemaining = sub?.status === 'TRIALING' ? billingDaysRemaining(expiry, serverNow) : null;
  const isManual = sub?.source === 'MANUAL_GRANT' || sub?.source === 'ACTIVATION_TRIAL' || sub?.source === 'SIGNUP_TRIAL';
  const checkoutReady = !!d.stripeTestReady || d.razorpayReady;
  const selectedProvider = d.stripeTestReady ? provider : 'razorpay';
  const providerReady = selectedProvider === 'stripe' ? d.stripeTestReady : d.razorpayReady;
  const grants = (d.manualGrants ?? []).filter((g) => !g.revokedAt && (!g.endsAt || new Date(g.endsAt).getTime() > serverNow));
  return (
    <>
      <PageHeader
        title={t('Plan & billing')}
        subtitle={t('Manage access, usage and payment history.')}
        actions={
          <Button size="sm" variant="secondary" onClick={() => void refresh()} loading={q.isRefetching}>
            <RefreshCw className="size-4" />
            {t('Refresh')}
          </Button>
        }
      />
      <div className="mb-4 flex max-w-full gap-1 overflow-x-auto border-b border-line" aria-label={t('Billing sections')}>
        {(
          [
            ['overview', 'Overview', Gauge],
            ['plans', 'Plans', CreditCard],
            ['payments', 'Payments', History],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              'flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
              tab === value ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            <Icon className="size-4" />
            {t(label)}
            {value === 'payments' && d.payments.length > 0 && (
              <span className="rounded-full bg-surface-2 px-1.5 text-xs tabular-nums">{d.payments.length}</span>
            )}
          </button>
        ))}
      </div>
      {integrationError?.body.integration && (
        <div className="mb-3">
          <IntegrationBanner name={integrationError.body.integration.name} message={integrationError.body.message} />
        </div>
      )}
      {freeMode && (
        <p className="mb-4 flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-sm text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
          {t('Free mode is active. Checkout is paused; your plan details and history remain available.')}
        </p>
      )}
      {tab === 'overview' && (
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <section className="card min-w-0 p-4 sm:p-5" aria-label={t('Current plan')}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-muted">{t('Current plan')}</p>
                <h2 className="mt-1 break-words text-2xl font-semibold" data-no-i18n>
                  {sub?.plan?.name ?? current}
                </h2>
              </div>
              <Badge tone={sub?.status === 'EXPIRED' || sub?.status === 'PAST_DUE' ? 'warning' : 'brand'}>
                {t(sub?.source === 'FREE' ? 'Free' : (statusLabel[sub?.status ?? ''] ?? d.limits.status))}
              </Badge>
            </div>
            <dl className="mt-4 divide-y divide-line text-sm">
              <div className="flex flex-wrap justify-between gap-2 py-2.5">
                <dt className="text-muted">{t('Access source')}</dt>
                <dd className="font-medium">
                  {t(
                    sub?.source === 'MANUAL_GRANT'
                      ? 'Admin grant'
                      : sub?.source === 'ACTIVATION_TRIAL'
                        ? 'Business activation trial'
                        : sub?.source === 'FREE'
                          ? 'Free plan'
                          : sub?.status === 'TRIALING'
                            ? 'Business trial'
                            : 'Subscription',
                  )}
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-2.5">
                <dt className="text-muted">{t(sub?.status === 'TRIALING' ? 'Trial ends' : 'Access until')}</dt>
                <dd className="font-medium" data-no-i18n>
                  {expiry ? date(expiry) : t('No end date')}
                </dd>
              </div>
            </dl>
            {trialRemaining !== null && (
              <p className="mt-2 flex items-center gap-2 text-sm font-medium text-brand-700 dark:text-brand-300">
                <CalendarDays className="size-4 shrink-0" />
                {t('{n} days remaining').replace('{n}', String(trialRemaining))}
              </p>
            )}
            {isManual && sub?.source !== 'SIGNUP_TRIAL' && (
              <p className="mt-3 text-xs leading-relaxed text-muted">
                {t('This grant takes priority. On expiry or revocation, the valid underlying plan applies.')}
              </p>
            )}
            {underlying && underlying.plan.priceMonthly > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                {isManual && (
                  <p className="mb-2 text-xs text-muted">
                    {t('Underlying plan')}: <span data-no-i18n>{underlying.plan.name}</span> · {t('Starts')}: {date(underlying.currentPeriodStart)} ·{' '}
                    {t('Ends')}: {date(underlying.currentPeriodEnd)}
                  </p>
                )}
                <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setCancelReview(true)}>
                  {t(underlying.cancelAtPeriodEnd ? 'Keep plan at period end' : 'End plan at period end')}
                </Button>
              </div>
            )}
            <Button size="sm" variant="link" className="mt-3" onClick={() => setTab('plans')}>
              {t('Compare plans')}
              <ExternalLink className="size-3.5" />
            </Button>
          </section>
          <section className="card min-w-0 p-4 sm:p-5" aria-label={t('Usage')}>
            <h2 className="mb-2 text-base font-semibold">{t('Usage')}</h2>
            <div className="divide-y divide-line">
              {METERS.map(([key, label]) => {
                const used = d.usage?.[key] ?? 0,
                  limit = d.limits.limits[key] ?? 0;
                const unlimited = limit >= 100000;
                const pct = unlimited ? 0 : Math.min(100, (used / Math.max(1, limit)) * 100);
                return (
                  <div key={key} className="py-2.5">
                    <div className="mb-1.5 flex flex-wrap justify-between gap-2 text-sm">
                      <span>{t(label)}</span>
                      <span className="font-medium tabular-nums text-muted">
                        {used.toLocaleString()} / {unlimited ? t('Unlimited') : limit.toLocaleString()}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={t(label)}
                      aria-valuemin={0}
                      aria-valuemax={unlimited ? undefined : limit}
                      aria-valuenow={unlimited ? undefined : Math.min(used, Math.max(0, limit))}
                      aria-valuetext={unlimited ? `${used} / ${t('Unlimited')}` : `${used} / ${limit}`}
                      className="h-1.5 overflow-hidden rounded-full bg-surface-2"
                    >
                      <div className={cn('h-full rounded-full', pct >= 90 ? 'bg-amber-600' : 'bg-brand-600')} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">{t('A downgrade keeps existing records. Limits apply to new activity.')}</p>
          </section>
          {grants.length > 0 && (
            <section className="card min-w-0 p-4 xl:col-span-2">
              <h2 className="mb-2 text-base font-semibold">{t('Active & scheduled grants')}</h2>
              <div className="divide-y divide-line">
                {grants.map((g) => (
                  <div key={g.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <p className="break-words font-medium" data-no-i18n>
                        {g.plan.name}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-muted" data-no-i18n>
                        {date(g.startsAt)} → {g.endsAt ? date(g.endsAt) : t('No end date')}
                      </p>
                      {g.reason && (
                        <p className="mt-1 break-words text-xs text-muted" data-no-i18n>
                          {g.reason}
                        </p>
                      )}
                    </div>
                    <Badge tone={new Date(g.startsAt).getTime() > serverNow ? 'neutral' : 'brand'}>
                      {t(new Date(g.startsAt).getTime() > serverNow ? 'Scheduled' : 'Active')}
                    </Badge>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      {tab === 'plans' && (
        <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{t('Compare plans')}</h2>
              <p className="mt-1 text-xs text-muted">{t('Higher plans include the features of the plans below them.')}</p>
            </div>
            <div className="inline-flex rounded-xl border border-line bg-surface p-1">
              {(['MONTHLY', 'YEARLY'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={cycle === v}
                  onClick={() => setCycle(v)}
                  className={cn('min-h-9 rounded-lg px-3 text-sm font-semibold', cycle === v ? 'bg-brand-600 text-white' : 'text-muted')}
                >
                  {t(v === 'YEARLY' ? 'Yearly' : 'Monthly')}
                </button>
              ))}
            </div>
          </div>
          {!freeMode && (
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <label className="min-w-0">
                <span className="mb-1 block text-xs font-medium text-muted">{t('Coupon code')}</span>
                <Input
                  icon={<TicketPercent className="size-4" />}
                  value={coupon}
                  onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                  maxLength={80}
                  className="w-52 max-w-full"
                  placeholder={t('Optional coupon')}
                />
              </label>
              {d.stripeTestReady && d.razorpayReady && (
                <label>
                  <span className="mb-1 block text-xs font-medium text-muted">{t('Checkout')}</span>
                  <Select value={provider} onChange={(e) => setProvider(e.target.value as 'stripe' | 'razorpay')}>
                    <option value="stripe">{t('Stripe test')}</option>
                    <option value="razorpay">Razorpay</option>
                  </Select>
                </label>
              )}
            </div>
          )}
          {!freeMode && (
            <p className="mb-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" />
              {t(
                !checkoutReady
                  ? 'Online checkout is not configured. Contact support for plan access.'
                  : selectedProvider === 'stripe'
                    ? 'Stripe test checkout uses test payments only. Live charging is disabled.'
                    : 'Plan access changes after the server confirms payment. Review the amount at checkout.',
              )}
            </p>
          )}
          {plans.isPending ? (
            <PageLoader />
          ) : plans.isError ? (
            <ApiErrorState error={plans.error} onRetry={() => plans.refetch()} />
          ) : (
            <div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-4">
              {(plans.data ?? []).map((p) => {
                const price = cycle === 'YEARLY' ? p.priceYearly : p.priceMonthly;
                const same = current === p.code;
                const saving = p.priceMonthly > 0 ? Math.max(0, Math.round((1 - p.priceYearly / (p.priceMonthly * 12)) * 100)) : 0;
                return (
                  <section key={p.id} className={cn('card flex min-w-0 flex-col p-4', same && 'border-brand-400')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold" data-no-i18n>
                        {p.name}
                      </h3>
                      {same ? <Badge tone="brand">{t('Current')}</Badge> : p.isPopular ? <Badge tone="brand">{t('Popular')}</Badge> : null}
                    </div>
                    {p.description && <p className="mt-2 break-words text-xs leading-relaxed text-muted">{t(p.description)}</p>}
                    <p className="mt-3 break-words text-2xl font-semibold tabular-nums">
                      {money(price)}
                      <span className="ml-1 text-xs font-normal text-muted">/ {t(cycle === 'YEARLY' ? 'year' : 'month')}</span>
                    </p>
                    <p className="mt-1 min-h-4 text-xs text-muted">
                      {price > 0 ? `${t('GST')}: ${d.gstPercent}%` : t('Free')}
                      {cycle === 'YEARLY' && saving > 0 && (
                        <span className="ml-2 text-emerald-700 dark:text-emerald-300">{t('Save {n}%').replace('{n}', String(saving))}</span>
                      )}
                    </p>
                    <ul className="my-4 flex-1 space-y-2 text-sm">
                      {p.features.map((feature, i) => (
                        <li key={`${i}-${feature}`} className="flex min-w-0 gap-2">
                          <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                          <span className="break-words">{t(feature)}</span>
                        </li>
                      ))}
                    </ul>
                    <Button
                      size="sm"
                      variant={same ? 'secondary' : 'primary'}
                      disabled={price <= 0 || freeMode || !providerReady || !!busy}
                      loading={busy === p.code}
                      onClick={() => void buy(p.code)}
                    >
                      {t(
                        price <= 0
                          ? 'Free'
                          : selectedProvider === 'stripe'
                            ? d.subscription?.plan.code === p.code
                              ? 'Test renewal'
                              : 'Test checkout'
                            : d.subscription?.plan.code === p.code
                              ? 'Renew plan'
                              : 'Choose plan',
                      )}
                    </Button>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
      {tab === 'payments' && (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{t('Payments & invoices')}</h2>
            <p className="text-xs text-muted">{t('Payment status is confirmed by the server.')}</p>
          </div>
          {paymentRows.length ? (
            <>
              <div className="space-y-3 sm:hidden">
                <div className="flex gap-1 overflow-x-auto pb-1" aria-label={t('Sort')}>
                  {(
                    [
                      ['date', 'Date'],
                      ['purpose', 'For'],
                      ['amount', 'Amount'],
                      ['status', 'Status'],
                    ] as const
                  ).map(([column, label]) => (
                    <Button
                      key={column}
                      size="sm"
                      variant={sortColumn === column ? 'secondary' : 'ghost'}
                      className="shrink-0 whitespace-nowrap"
                      aria-pressed={sortColumn === column}
                      onClick={() => handleSort(column)}
                    >
                      {t(label)}
                      {sortColumn === column && <span aria-hidden>{sortDirection === 'asc' ? '↑' : '↓'}</span>}
                    </Button>
                  ))}
                </div>
                {paymentRows.map((p) => (
                  <article key={p.id} className="card min-w-0 space-y-2 p-3">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold">{t(p.purpose === 'BOOST' ? 'Listing boost' : 'Subscription')}</h3>
                        <p className="mt-0.5 text-xs text-muted">
                          {p.purpose === 'BOOST'
                            ? t('{n} weeks').replace('{n}', String(p.meta?.weeks ?? 1))
                            : t(p.billingCycle === 'YEARLY' ? 'Yearly' : 'Monthly')}
                        </p>
                      </div>
                      <p className="text-sm font-semibold whitespace-nowrap tabular-nums" data-no-i18n>
                        {new Intl.NumberFormat('en-IN', { style: 'currency', currency: p.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
                          p.amount / 100,
                        )}
                      </p>
                    </div>
                    <p className="text-xs text-muted" data-no-i18n>
                      {date(p.paidAt ?? p.createdAt)}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={p.status === 'PAID' ? 'success' : p.status === 'FAILED' ? 'danger' : 'neutral'}>
                        {t(statusLabel[p.status] ?? p.status)}
                      </Badge>
                      {p.provider === 'STRIPE_TEST' && <Badge tone="info">{t('Stripe test')}</Badge>}
                      {p.meta?.entitlementReview && <Badge tone="warning">{t('Requires review')}</Badge>}
                    </div>
                    {!!p.meta?.entitlementReview && (
                      <p className="break-words text-xs text-muted">
                        {t('Remaining credit')}:{' '}
                        <span data-no-i18n>
                          {new Intl.NumberFormat('en-IN', { style: 'currency', currency: p.currency }).format((p.meta.credit?.remaining ?? p.amount) / 100)}
                        </span>
                      </p>
                    )}
                    {p.status === 'PAID' && p.invoiceNumber && (
                      <div className="flex min-w-0 items-center justify-between gap-2 border-t border-line pt-2">
                        <span className="min-w-0 break-all text-xs text-muted" data-no-i18n>
                          {p.invoiceNumber}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="shrink-0"
                          disabled={!!busy}
                          loading={busy === p.id}
                          title={p.invoiceNumber}
                          onClick={() => void invoice(p)}
                        >
                          <Download className="size-4" />
                          PDF
                        </Button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
              <div className="card hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[620px] text-sm">
                  <thead className="border-b border-line bg-surface-2 text-left text-xs text-muted">
                    <tr>
                      {(
                        [
                          ['date', 'Date'],
                          ['purpose', 'For'],
                          ['amount', 'Amount'],
                          ['status', 'Status'],
                        ] as const
                      ).map(([key, label]) => (
                        <SortableTh key={key} column={key} sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort}>
                          {t(label)}
                        </SortableTh>
                      ))}
                      <th className="px-4 py-3 text-right">{t('Invoice')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentRows.map((p) => (
                      <tr key={p.id} className="border-b border-line last:border-0">
                        <td className="px-4 py-3 text-xs" data-no-i18n>
                          {date(p.paidAt ?? p.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          {t(p.purpose === 'BOOST' ? 'Listing boost' : 'Subscription')}
                          <p className="mt-0.5 text-xs text-muted">
                            {p.purpose === 'BOOST'
                              ? t('{n} weeks').replace('{n}', String(p.meta?.weeks ?? 1))
                              : t(p.billingCycle === 'YEARLY' ? 'Yearly' : 'Monthly')}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-semibold tabular-nums" data-no-i18n>
                          {new Intl.NumberFormat('en-IN', {
                            style: 'currency',
                            currency: p.currency,
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }).format(p.amount / 100)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            <Badge tone={p.status === 'PAID' ? 'success' : p.status === 'FAILED' ? 'danger' : 'neutral'}>
                              {t(statusLabel[p.status] ?? p.status)}
                            </Badge>
                            {p.provider === 'STRIPE_TEST' && <Badge tone="info">{t('Stripe test')}</Badge>}
                            {p.meta?.entitlementReview && (
                              <Badge tone="warning">
                                {t('Requires review')} · {t('Remaining credit')}:{' '}
                                {new Intl.NumberFormat('en-IN', { style: 'currency', currency: p.currency }).format(
                                  (p.meta.credit?.remaining ?? p.amount) / 100,
                                )}
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {p.status === 'PAID' && p.invoiceNumber ? (
                            <Button size="sm" variant="ghost" disabled={!!busy} loading={busy === p.id} title={p.invoiceNumber} onClick={() => void invoice(p)}>
                              <Download className="size-4" />
                              PDF
                            </Button>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="card flex items-center gap-3 p-4 text-sm text-muted">
              <FileText className="size-5 shrink-0" />
              {t('No payments yet. Confirmed payments and invoices will appear here.')}
            </div>
          )}
        </section>
      )}
      <Dialog
        open={cancelReview}
        onOpenChange={(open) => {
          if (!busy) setCancelReview(open);
        }}
        title={t(underlying?.cancelAtPeriodEnd ? 'Keep plan at period end?' : 'End plan at period end?')}
        description={t('This changes the underlying subscription only. Existing data and separate Admin grants stay available.')}
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={!!busy} onClick={() => setCancelReview(false)}>
              {t('Back')}
            </Button>
            <Button loading={busy === 'cancel'} disabled={!!busy} onClick={() => void cancel()}>
              {t('Confirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          {t('Current period ends')}: {date(underlying?.currentPeriodEnd)}
        </p>
      </Dialog>
    </>
  );
}
