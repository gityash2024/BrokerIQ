import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { CalendarDays, Check, ChevronDown, CreditCard, Download, FileText, Gauge, History, RefreshCw, ShieldCheck, TicketPercent } from 'lucide-react-native';
import { formatUiDateTime, billingDaysRemaining } from '@brokeriq/shared';
import { AccountScopeChangedError, accountScope, api, assertAccountContext, captureAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { useLang } from '@/lib/lang';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { useFreeMode } from '@/lib/config';
import { RazorpayCheckout, type RzpOrder } from '@/components/razorpay';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { Badge, Button, ErrorView, IconBtn, Input, Loader, Row, Sheet, Txt } from '@/ui';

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
};
type Grant = { id: string; plan: Plan; startsAt: string; endsAt: string | null; reason: string; revokedAt?: string | null };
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
const STATUS: Record<string, string> = {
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
const date = (value?: string | null) => (value && Number.isFinite(new Date(value).getTime()) ? formatUiDateTime(value) : '—');
const money = (value: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

export default function BillingScreen() {
  const { c } = useTheme();
  const t = useT();
  const { user, isBrokerAdmin } = useAuth();
  const configuredFreeMode = useFreeMode();
  const scope = accountScope(user ?? undefined);
  const qc = useQueryClient();
  const [tab, setTab] = useState<'overview' | 'plans' | 'payments'>('overview');
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [provider, setProvider] = useState<'stripe' | 'razorpay'>('stripe');
  const [coupon, setCoupon] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [order, setOrder] = useState<RzpOrder | null>(null);
  const [cancelReview, setCancelReview] = useState(false);
  const busyRef = useRef(false);
  const checkoutIntent = useRef({ signature: '', key: '' });
  const checkoutOwner = useRef<ReturnType<typeof captureAccountContext> | null>(null);
  const q = useQuery({ queryKey: ['billing', scope], queryFn: () => api<Overview>('/broker/billing'), enabled: isBrokerAdmin });
  const [, clockTick] = useState(0);
  const observedClock = useMemo(() => ({ server: Date.parse(q.data?.serverTime ?? '') || Date.now(), mono: performance.now() }), [q.data]);
  useEffect(() => {
    const timer = setInterval(() => clockTick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const serverNow = observedClock.server + Math.max(0, performance.now() - observedClock.mono);
  const plans = useQuery({ queryKey: ['plans', scope], queryFn: () => api<Plan[]>('/broker/billing/plans'), enabled: isBrokerAdmin });
  useEffect(() => {
    setTab('overview');
    setCoupon('');
    setBusy(null);
    setOrder(null);
    setCancelReview(false);
    busyRef.current = false;
    checkoutOwner.current = null;
    checkoutIntent.current = { signature: '', key: '' };
  }, [scope]);
  const refetchBilling = q.refetch;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isBrokerAdmin) void refetchBilling();
    });
    return () => subscription.remove();
  }, [isBrokerAdmin, refetchBilling]);
  const refresh = async () => {
    await Promise.all([q.refetch(), plans.refetch()]);
  };
  const buy = async (planCode: string) => {
    if (busyRef.current || !q.data || (q.data.freeMode ?? configuredFreeMode)) return;
    const owner = captureAccountContext();
    busyRef.current = true;
    setBusy(planCode);
    try {
      const options = { planCode, cycle, coupon: coupon.trim() || undefined };
      const signature = JSON.stringify([owner.scope, provider, options]);
      if (checkoutIntent.current.signature !== signature) checkoutIntent.current = { signature, key: randomUUID() };
      const body = { ...options, idempotencyKey: checkoutIntent.current.key };
      if (provider === 'stripe' && q.data.stripeTestReady) {
        const checkout = await api<{ url: string; paymentId: string }>('/broker/billing/stripe/checkout', { method: 'POST', body, ownerContext: owner });
        assertAccountContext(owner);
        const url = new URL(checkout.url);
        if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Checkout link is invalid. Refresh and try again.');
        await WebBrowser.openBrowserAsync(url.href);
        assertAccountContext(owner);
        // Returning from Checkout only triggers a read; the webhook owns payment confirmation.
        await refresh();
      } else {
        const nextOrder = await api<RzpOrder>('/broker/billing/checkout', { method: 'POST', body, ownerContext: owner });
        assertAccountContext(owner);
        checkoutOwner.current = owner;
        setOrder(nextOrder);
      }
    } catch (error) {
      if (!(error instanceof AccountScopeChangedError)) showError(error);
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
  const invoice = async (payment: Payment) => {
    if (busyRef.current) return;
    const owner = captureAccountContext();
    let file: File | undefined;
    busyRef.current = true;
    setBusy(payment.id);
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is not available on this device.');
      const bytes = await api<Uint8Array>(`/billing/payments/${payment.id}/invoice?lang=${useLang.getState().lang ?? 'en'}`, {
        responseType: 'bytes',
        ownerContext: owner,
      });
      assertAccountContext(owner);
      file = new File(Paths.cache, `brokeriq-invoice-${Date.now()}.pdf`);
      file.create();
      file.write(bytes);
      assertAccountContext(owner);
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: t('Invoice') });
    } catch (error) {
      if (!(error instanceof AccountScopeChangedError)) showError(error);
    } finally {
      if (file?.exists) file.delete();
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
      if (!(error instanceof AccountScopeChangedError)) showError(error);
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
  const d = q.data;
  const sub = d?.effectiveSubscription ?? d?.subscription;
  const underlying = d?.subscription;
  const freeMode = d?.freeMode ?? configuredFreeMode;
  const current = sub?.plan.code ?? d?.limits.plan;
  const expiry = sub?.trialEndsAt ?? sub?.currentPeriodEnd;
  const trialRemaining = sub?.status === 'TRIALING' ? billingDaysRemaining(expiry, serverNow) : null;
  const selectedProvider = d?.stripeTestReady ? provider : 'razorpay';
  const providerReady = selectedProvider === 'stripe' ? d?.stripeTestReady : d?.razorpayReady;
  const grants = (d?.manualGrants ?? []).filter((g) => !g.revokedAt && (!g.endsAt || new Date(g.endsAt).getTime() > serverNow));
  const isManual = sub?.source === 'MANUAL_GRANT' || sub?.source === 'ACTIVATION_TRIAL' || sub?.source === 'SIGNUP_TRIAL';
  const closeOrder = () => {
    setOrder(null);
    checkoutOwner.current = null;
  };
  return (
    <BrokerScreen
      title="Plan & billing"
      back
      compactHeader
      toolbar={
        <IconBtn accessibilityLabel={t('Refresh billing')} onPress={() => void refresh()}>
          <RefreshCw size={19} color={c.brand} />
        </IconBtn>
      }
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 4, gap: 10, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void refresh()} tintColor={c.brand} />}
      >
        {!isBrokerAdmin ? (
          <Txt color="muted">Only the firm admin can manage billing.</Txt>
        ) : q.isPending ? (
          <Loader />
        ) : q.isError ? (
          <ErrorView error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          d && (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: c.line }}
                contentContainerStyle={{ flexGrow: 1 }}
              >
                {(
                  [
                    ['overview', 'Overview', Gauge],
                    ['plans', 'Plans', CreditCard],
                    ['payments', 'Payments', History],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <Pressable
                    key={value}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: tab === value }}
                    accessibilityLabel={t(label)}
                    onPress={() => setTab(value)}
                    style={{
                      flexGrow: 1,
                      flexShrink: 0,
                      minWidth: 96,
                      minHeight: 46,
                      paddingHorizontal: 8,
                      paddingVertical: 8,
                      gap: 6,
                      flexDirection: 'row',
                      justifyContent: 'center',
                      alignItems: 'center',
                      borderBottomWidth: 2,
                      borderBottomColor: tab === value ? c.brand : 'transparent',
                    }}
                  >
                    <Icon size={16} color={tab === value ? c.brand : c.muted} />
                    <Txt v="small" numberOfLines={1} color={tab === value ? c.brand : 'muted'}>
                      {label}
                    </Txt>
                  </Pressable>
                ))}
              </ScrollView>
              {freeMode && (
                <Row gap={8} style={{ alignItems: 'flex-start', paddingVertical: 4 }}>
                  <ShieldCheck size={17} color={c.brand} />
                  <Txt v="caption" color="muted" style={{ flex: 1 }}>
                    Free mode is active. Checkout is paused; your plan details and history remain available.
                  </Txt>
                </Row>
              )}
              {tab === 'overview' && (
                <>
                  <NativeCard style={{ padding: 14, gap: 10 }}>
                    <Row wrap gap={8} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <View style={{ flex: 1, minWidth: 100 }}>
                        <Txt v="caption" color="muted">
                          Current plan
                        </Txt>
                        <Txt v="h2" translate={false} style={{ marginTop: 3 }}>
                          {sub?.plan.name ?? current}
                        </Txt>
                      </View>
                      <Badge
                        label={sub?.source === 'FREE' ? 'Free' : (STATUS[sub?.status ?? ''] ?? d.limits.status)}
                        color={sub?.status === 'EXPIRED' || sub?.status === 'PAST_DUE' ? c.warning : c.brand}
                      />
                    </Row>
                    <View style={{ borderTopWidth: 1, borderColor: c.line, gap: 8, paddingTop: 10 }}>
                      <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                        <Txt v="small" color="muted">
                          Access source
                        </Txt>
                        <Txt v="small">
                          {sub?.source === 'MANUAL_GRANT'
                            ? 'Admin grant'
                            : sub?.source === 'ACTIVATION_TRIAL'
                              ? 'Business activation trial'
                              : sub?.source === 'FREE'
                                ? 'Free plan'
                                : sub?.status === 'TRIALING'
                                  ? 'Business trial'
                                  : 'Subscription'}
                        </Txt>
                      </Row>
                      <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                        <Txt v="small" color="muted">
                          {sub?.status === 'TRIALING' ? 'Trial ends' : 'Access until'}
                        </Txt>
                        <Txt v="small" translate={false}>
                          {expiry ? date(expiry) : t('No end date')}
                        </Txt>
                      </Row>
                    </View>
                    {trialRemaining !== null && (
                      <Row gap={7}>
                        <CalendarDays size={16} color={c.brand} />
                        <Txt v="small" color={c.brand}>
                          {t('{n} days remaining').replace('{n}', String(trialRemaining))}
                        </Txt>
                      </Row>
                    )}
                    {isManual && sub?.source !== 'SIGNUP_TRIAL' && (
                      <Txt v="caption" color="muted">
                        This grant takes priority. On expiry or revocation, the valid underlying plan applies.
                      </Txt>
                    )}
                    {isManual && underlying && underlying.plan.priceMonthly > 0 && (
                      <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 8, gap: 4 }}>
                        <Txt v="caption" color="muted">
                          Underlying plan:{' '}
                          <Txt translate={false} v="caption">
                            {underlying.plan.name}
                          </Txt>
                        </Txt>
                        <Txt v="caption" color="muted" translate={false}>
                          {t('Starts')}: {date(underlying.currentPeriodStart)}
                          {' · '}
                          {t('Ends')}: {date(underlying.currentPeriodEnd)}
                        </Txt>
                      </View>
                    )}
                    <Row wrap gap={4}>
                      {underlying && underlying.plan.priceMonthly > 0 && (
                        <Button
                          title={underlying.cancelAtPeriodEnd ? 'Keep plan at period end' : 'End plan at period end'}
                          size="sm"
                          variant="ghost"
                          disabled={!!busy}
                          style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }}
                          onPress={() => setCancelReview(true)}
                        />
                      )}
                      <Button
                        title="Compare plans"
                        size="sm"
                        variant="ghost"
                        style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }}
                        onPress={() => setTab('plans')}
                      />
                    </Row>
                  </NativeCard>
                  <NativeCard style={{ padding: 14, gap: 2 }}>
                    <Txt v="bodyStrong" style={{ marginBottom: 3 }}>
                      Usage
                    </Txt>
                    {METERS.map(([key, label], index) => {
                      const used = d.usage[key] ?? 0,
                        limit = d.limits.limits[key] ?? 0,
                        unlimited = limit >= 100000;
                      const pct = unlimited ? 0 : Math.min(100, (used / Math.max(1, limit)) * 100);
                      return (
                        <View key={key} style={{ paddingVertical: 8, gap: 6, borderTopWidth: index ? 1 : 0, borderColor: c.line }}>
                          <Row gap={8} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <Txt v="small" style={{ flex: 1, minWidth: 0 }}>
                              {label}
                            </Txt>
                            <Txt v="caption" color="muted" style={{ maxWidth: '48%', textAlign: 'right' }}>
                              {used.toLocaleString()} / {unlimited ? t('Unlimited') : limit.toLocaleString()}
                            </Txt>
                          </Row>
                          <View
                            accessibilityRole="progressbar"
                            accessibilityLabel={t(label)}
                            accessibilityValue={{
                              min: 0,
                              max: unlimited ? undefined : limit,
                              now: unlimited ? undefined : Math.min(used, Math.max(0, limit)),
                              text: `${used} / ${unlimited ? t('Unlimited') : limit}`,
                            }}
                            style={{ height: 5, borderRadius: 3, backgroundColor: c.surface2 }}
                          >
                            <View style={{ height: 5, borderRadius: 3, backgroundColor: pct >= 90 ? c.warning : c.primary, width: `${pct}%` }} />
                          </View>
                        </View>
                      );
                    })}
                    <Txt v="caption" color="muted" style={{ marginTop: 5 }}>
                      A downgrade keeps existing records. Limits apply to new activity.
                    </Txt>
                  </NativeCard>
                  {grants.length > 0 && (
                    <NativeCard style={{ padding: 14, gap: 8 }}>
                      <Txt v="bodyStrong">Active & scheduled grants</Txt>
                      {grants.map((g) => (
                        <View key={g.id} style={{ paddingTop: 8, borderTopWidth: 1, borderColor: c.line, gap: 4 }}>
                          <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                            <Txt v="bodyStrong" translate={false} style={{ flexShrink: 1 }}>
                              {g.plan.name}
                            </Txt>
                            <Badge label={new Date(g.startsAt).getTime() > serverNow ? 'Scheduled' : 'Active'} color={c.brand} />
                          </Row>
                          <Txt v="caption" color="muted" translate={false}>
                            {date(g.startsAt)} → {g.endsAt ? date(g.endsAt) : t('No end date')}
                          </Txt>
                          {!!g.reason && (
                            <Txt v="caption" color="muted" translate={false}>
                              {g.reason}
                            </Txt>
                          )}
                        </View>
                      ))}
                    </NativeCard>
                  )}
                </>
              )}
              {tab === 'plans' && (
                <>
                  <Row gap={8} style={{ justifyContent: 'space-between' }}>
                    <Txt v="bodyStrong" style={{ flexShrink: 1 }}>
                      Compare plans
                    </Txt>
                    <Row gap={2} style={{ borderRadius: 12, backgroundColor: c.surface2, padding: 3 }}>
                      {(['MONTHLY', 'YEARLY'] as const).map((value) => (
                        <Pressable
                          key={value}
                          accessibilityRole="button"
                          accessibilityState={{ selected: cycle === value }}
                          onPress={() => setCycle(value)}
                          style={{
                            minHeight: 42,
                            paddingHorizontal: 10,
                            justifyContent: 'center',
                            borderRadius: 10,
                            backgroundColor: cycle === value ? c.surface : 'transparent',
                          }}
                        >
                          <Txt v="caption" color={cycle === value ? c.brand : 'muted'}>
                            {value === 'YEARLY' ? 'Yearly' : 'Monthly'}
                          </Txt>
                        </Pressable>
                      ))}
                    </Row>
                  </Row>
                  <Txt v="caption" color="muted">
                    Higher plans include the features of the plans below them.
                  </Txt>
                  {!freeMode && (
                    <>
                      <Input
                        label="Coupon code"
                        placeholder="Optional coupon"
                        value={coupon}
                        onChangeText={(value) => setCoupon(value.toUpperCase())}
                        maxLength={80}
                        autoCapitalize="characters"
                        icon={<TicketPercent size={18} color={c.brand} />}
                      />
                      {d.stripeTestReady && d.razorpayReady && (
                        <Row wrap gap={6}>
                          <Button
                            title="Stripe test"
                            size="sm"
                            variant={provider === 'stripe' ? 'primary' : 'secondary'}
                            onPress={() => setProvider('stripe')}
                          />
                          <Button
                            title="Razorpay"
                            translate={false}
                            size="sm"
                            variant={provider === 'razorpay' ? 'primary' : 'secondary'}
                            onPress={() => setProvider('razorpay')}
                          />
                        </Row>
                      )}
                      <Row gap={7} style={{ alignItems: 'flex-start' }}>
                        <ShieldCheck size={16} color={c.muted} />
                        <Txt v="caption" color="muted" style={{ flex: 1 }}>
                          {!d.stripeTestReady && !d.razorpayReady
                            ? 'Online checkout is not configured. Contact support for plan access.'
                            : selectedProvider === 'stripe'
                              ? 'Stripe test checkout uses test payments only. Live charging is disabled.'
                              : 'Plan access changes after the server confirms payment. Review the amount at checkout.'}
                        </Txt>
                      </Row>
                    </>
                  )}
                  {plans.isPending ? (
                    <Loader />
                  ) : plans.isError ? (
                    <ErrorView error={plans.error} onRetry={() => void plans.refetch()} />
                  ) : (
                    (plans.data ?? []).map((plan) => (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        current={plan.code === current}
                        cycle={cycle}
                        gst={d.gstPercent}
                        checkoutLabel={
                          selectedProvider === 'stripe'
                            ? underlying?.plan.code === plan.code
                              ? 'Test renewal'
                              : 'Test checkout'
                            : underlying?.plan.code === plan.code
                              ? 'Renew plan'
                              : 'Choose plan'
                        }
                        disabled={freeMode || !providerReady || !!busy}
                        busy={busy === plan.code}
                        onBuy={() => void buy(plan.code)}
                      />
                    ))
                  )}
                </>
              )}
              {tab === 'payments' && (
                <>
                  <Txt v="bodyStrong">Payments & invoices</Txt>
                  <Txt v="caption" color="muted">
                    Payment status is confirmed by the server.
                  </Txt>
                  {d.payments.length ? (
                    d.payments.map((payment) => (
                      <NativeCard key={payment.id} style={{ padding: 12, gap: 7 }}>
                        <Row wrap gap={6} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <View style={{ flex: 1, minWidth: 140 }}>
                            <Txt v="bodyStrong">{payment.purpose === 'BOOST' ? 'Listing boost' : 'Subscription'}</Txt>
                            <Txt v="caption" color="muted" translate={false} style={{ marginTop: 3 }}>
                              {date(payment.paidAt ?? payment.createdAt)}
                            </Txt>
                          </View>
                          <Txt v="bodyStrong" translate={false}>
                            {new Intl.NumberFormat('en-IN', {
                              style: 'currency',
                              currency: payment.currency,
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            }).format(payment.amount / 100)}
                          </Txt>
                        </Row>
                        <Row wrap gap={6}>
                          <Badge
                            label={STATUS[payment.status] ?? payment.status}
                            color={payment.status === 'PAID' ? c.success : payment.status === 'FAILED' ? c.danger : c.muted}
                          />
                          {payment.provider === 'STRIPE_TEST' && <Badge label="Stripe test" color={c.brand} />}
                          {!!payment.meta?.entitlementReview && (
                            <Badge
                              label={`${t('Remaining credit')}: ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: payment.currency }).format((payment.meta.credit?.remaining ?? payment.amount) / 100)}`}
                              color={c.warning}
                            />
                          )}
                          <Txt v="caption" color="muted">
                            {payment.purpose === 'BOOST'
                              ? t('{n} weeks').replace('{n}', String(payment.meta?.weeks ?? 1))
                              : payment.billingCycle === 'YEARLY'
                                ? 'Yearly'
                                : 'Monthly'}
                          </Txt>
                        </Row>
                        {payment.status === 'PAID' && payment.invoiceNumber && (
                          <Row gap={8} style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 5 }}>
                            <Txt v="caption" color="muted" translate={false} style={{ flex: 1 }}>
                              {payment.invoiceNumber}
                            </Txt>
                            <Button
                              title="PDF"
                              translate={false}
                              accessibilityLabel={t('Download invoice')}
                              size="sm"
                              variant="ghost"
                              icon={<Download size={16} color={c.brand} />}
                              loading={busy === payment.id}
                              disabled={!!busy}
                              onPress={() => void invoice(payment)}
                            />
                          </Row>
                        )}
                      </NativeCard>
                    ))
                  ) : (
                    <NativeCard style={{ padding: 14 }}>
                      <Row gap={9} style={{ alignItems: 'flex-start' }}>
                        <FileText size={20} color={c.muted} />
                        <Txt v="small" color="muted" style={{ flex: 1 }}>
                          No payments yet. Confirmed payments and invoices will appear here.
                        </Txt>
                      </Row>
                    </NativeCard>
                  )}
                </>
              )}
            </>
          )
        )}
      </ScrollView>
      <Sheet
        open={cancelReview}
        onClose={() => {
          if (!busy) setCancelReview(false);
        }}
        title={underlying?.cancelAtPeriodEnd ? 'Keep plan at period end?' : 'End plan at period end?'}
      >
        <View style={{ gap: 12 }}>
          <Txt v="small" color="muted">
            This changes the underlying subscription only. Existing data and separate Admin grants stay available.
          </Txt>
          <Txt v="small">
            Current period ends:{' '}
            <Txt translate={false} v="small">
              {date(underlying?.currentPeriodEnd)}
            </Txt>
          </Txt>
          <Row gap={8}>
            <Button title="Back" size="sm" variant="secondary" disabled={!!busy} onPress={() => setCancelReview(false)} />
            <Button title="Confirm" size="sm" loading={busy === 'cancel'} disabled={!!busy} onPress={() => void cancel()} />
          </Row>
        </View>
      </Sheet>
      <RazorpayCheckout
        order={order}
        onClose={closeOrder}
        onPaid={() => {
          try {
            if (!checkoutOwner.current) return;
            assertAccountContext(checkoutOwner.current);
            checkoutIntent.current = { signature: '', key: '' };
            toast.success(t('Payment received. Check the confirmed plan and payment status below.'));
            void refresh();
            void qc.invalidateQueries({ queryKey: ['broker-dashboard'] });
          } catch {
            /* Ignore a callback from the previous account. */
          }
        }}
      />
    </BrokerScreen>
  );
}

function PlanCard({
  plan,
  current,
  cycle,
  gst,
  checkoutLabel,
  disabled,
  busy,
  onBuy,
}: {
  plan: Plan;
  current: boolean;
  cycle: 'MONTHLY' | 'YEARLY';
  gst: number;
  checkoutLabel: string;
  disabled: boolean;
  busy: boolean;
  onBuy: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const price = cycle === 'YEARLY' ? plan.priceYearly : plan.priceMonthly;
  const features = expanded ? plan.features : plan.features.slice(0, 4);
  const saving = plan.priceMonthly > 0 ? Math.max(0, Math.round((1 - plan.priceYearly / (plan.priceMonthly * 12)) * 100)) : 0;
  return (
    <NativeCard style={{ padding: 14, gap: 8, borderColor: current ? c.brand : c.line }}>
      <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
        <Txt v="h3" translate={false} style={{ flexShrink: 1 }}>
          {plan.name}
        </Txt>
        {current ? <Badge label="Current" color={c.brand} /> : plan.isPopular ? <Badge label="Popular" color={c.brand} /> : null}
      </Row>
      {!!plan.description && (
        <Txt v="caption" color="muted">
          {t(plan.description)}
        </Txt>
      )}
      <Row wrap gap={5} style={{ alignItems: 'baseline' }}>
        <Txt v="h2" translate={false}>
          {money(price)}
        </Txt>
        <Txt v="caption" color="muted">
          / {cycle === 'YEARLY' ? 'year' : 'month'}
          {price > 0 ? ` · ${t('GST')}: ${gst}%` : ''}
        </Txt>
      </Row>
      {cycle === 'YEARLY' && saving > 0 && (
        <Txt v="caption" color={c.success}>
          {t('Save {n}%').replace('{n}', String(saving))}
        </Txt>
      )}
      <View style={{ gap: 7, marginVertical: 3 }}>
        {features.map((feature, index) => (
          <Row key={`${index}-${feature}`} gap={7} style={{ alignItems: 'flex-start' }}>
            <Check size={15} color={c.success} />
            <Txt v="small" style={{ flex: 1 }}>
              {t(feature)}
            </Txt>
          </Row>
        ))}
      </View>
      <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
        {plan.features.length > 4 && (
          <Button
            title={expanded ? 'Fewer features' : 'All features'}
            size="sm"
            variant="ghost"
            icon={<ChevronDown size={15} color={c.brand} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />}
            onPress={() => setExpanded((value) => !value)}
            style={{ paddingHorizontal: 0 }}
          />
        )}
        <Button
          title={price <= 0 ? 'Free' : checkoutLabel}
          size="sm"
          variant={current ? 'secondary' : 'primary'}
          disabled={price <= 0 || disabled}
          loading={busy}
          onPress={onBuy}
        />
      </Row>
    </NativeCard>
  );
}
