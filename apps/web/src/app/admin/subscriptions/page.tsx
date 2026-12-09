'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Search, ShieldCheck, SlidersHorizontal, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, formatUiDateTime } from '@brokeriq/shared';
import { AccountScopeChangedError, api, assertAccountContext, captureAccountContext, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDebounced } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useRouteState } from '@/lib/navigation';
import { qs } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Pager } from '@/components/admin/crud';
import { Segmented } from '@/components/ui/tabs';
import { Badge, Empty, PageLoader } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { CreditReview, type HeldCredit } from './credit-review';
import { LoadingArtwork } from '@/components/ui/request-loader';

type Firm = { id: string; name: string; slug?: string };
type Plan = { id: string; code: string; name: string; priceMonthly: number; priceYearly: number; isActive?: boolean };
type Subscription = {
  id?: string;
  organizationId?: string;
  organization?: Firm;
  plan: Plan;
  status: string;
  billingCycle?: string;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  source?: string;
};
type Grant = { id: string; plan: Plan; startsAt: string; endsAt: string; reason: string; source?: string; revokedAt?: string | null; revision: number };
type Detail = { subscription: Subscription | null; effectiveSubscription: Subscription; manualGrants: Grant[]; credits: HeldCredit[] };
type ActivationPreview = {
  activation: { completedAt?: string | null; activatedAt?: string } | null;
  cutoffAt: string;
  eligibleCount: number;
  alreadyClaimedCount: number;
  selectionHash: string;
};
const date = (value?: string | null) => (value ? formatUiDateTime(value) : '—');
const localTime = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const statuses: Record<string, string> = {
  ACTIVE: 'Active',
  TRIALING: 'Trial',
  PAST_DUE: 'Past due',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  NONE: 'No subscription',
};

export default function SubscriptionsPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [status, setStatus] = useRouteState('subscriptions.status', '');
  const [page, setPage] = useRouteState('subscriptions.page', 1);
  const [manage, setManage] = useState<Firm | null>(null);
  const [picker, setPicker] = useState(false);
  const [activation, setActivation] = useState(false);
  const [search, setSearch] = useState('');
  const query = useDebounced(search, 250);
  const scope = JSON.stringify([user?.id, user?.role]);
  const allowed = user?.role === 'SUPER_ADMIN';
  useEffect(() => {
    setManage(null);
    setPicker(false);
    setActivation(false);
    setSearch('');
  }, [scope]);
  const q = useQuery({
    queryKey: ['admin-subs', scope, status, page],
    queryFn: () => api<{ items: Subscription[]; page: number; totalPages: number; total: number }>(`/admin/subscriptions${qs({ status, page })}`),
    placeholderData: (p) => p,
    enabled: allowed,
  });
  const firms = useQuery({
    queryKey: ['admin-billing-firms', scope, query],
    queryFn: () => api<{ items: Firm[] }>(`/admin/organizations${qs({ q: query })}`),
    enabled: allowed && picker,
  });
  return (
    <>
      <PageHeader
        title={t('Subscriptions')}
        subtitle={t('Manage firm plans, scheduled grants and trial activation.')}
        actions={
          allowed ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => setActivation(true)}>
                <CalendarDays className="size-4" />
                {t('Business trial')}
              </Button>
              <Button size="sm" onClick={() => setPicker(true)}>
                <SlidersHorizontal className="size-4" />
                {t('Manage firm')}
              </Button>
            </>
          ) : undefined
        }
      />
      <Segmented
        className="mb-3"
        size="sm"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: '', label: t('All') },
          ...Object.entries(statuses)
            .filter(([key]) => key !== 'NONE')
            .map(([value, label]) => ({ value, label: t(label) })),
        ]}
      />
      <p className="mb-3 text-xs text-muted">{t('This list shows the underlying subscription. Open Manage to review effective access and grants.')}</p>
      {!allowed ? (
        <Empty title={t('Super Admin access is required.')} />
      ) : q.isError ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <LoadingArtwork className="h-72 rounded-2xl" />
      ) : !q.data.items.length ? (
        <Empty title={t('No subscriptions found.')} />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="border-b border-line bg-surface-2 text-left text-xs text-muted">
                <tr>
                  {['Firm', 'Underlying plan', 'Cycle', 'Status', 'Period end', 'At period end', 'Actions'].map((label) => (
                    <th key={label} className="px-4 py-3">
                      {t(label)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((s) => (
                  <tr key={s.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 font-semibold" data-no-i18n>
                      {s.organization?.name}
                    </td>
                    <td className="px-4 py-3">
                      <span data-no-i18n>{s.plan.name}</span>
                      <p className="mt-0.5 text-xs text-muted" data-no-i18n>
                        {formatINR(s.billingCycle === 'YEARLY' ? s.plan.priceYearly : s.plan.priceMonthly)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">{t(s.billingCycle === 'YEARLY' ? 'Yearly' : 'Monthly')}</td>
                    <td className="px-4 py-3">
                      <Badge tone={s.status === 'ACTIVE' ? 'success' : s.status === 'TRIALING' ? 'info' : 'warning'}>{t(statuses[s.status] ?? s.status)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted" data-no-i18n>
                      {date(s.currentPeriodEnd)}
                    </td>
                    <td className="px-4 py-3 text-xs">{t(s.cancelAtPeriodEnd ? 'Ends' : 'Continue')}</td>
                    <td className="px-4 py-3">
                      <Button size="sm" variant="secondary" disabled={!s.organization} onClick={() => s.organization && setManage(s.organization)}>
                        {t('Manage')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={q.data.page} totalPages={q.data.totalPages} total={q.data.total} onPage={setPage} />
        </>
      )}
      <Dialog open={picker} onOpenChange={setPicker} title={t('Choose a firm')} size="sm">
        <div className="space-y-3">
          <Input
            icon={<Search className="size-4" />}
            aria-label={t('Search firms')}
            placeholder={t('Search firms')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {firms.isPending ? (
            <PageLoader />
          ) : firms.isError ? (
            <ApiErrorState error={firms.error} onRetry={() => firms.refetch()} />
          ) : (
            <div className="divide-y divide-line">
              {firms.data?.items.map((firm) => (
                <button
                  key={firm.id}
                  type="button"
                  className="block w-full rounded-lg px-2 py-3 text-left hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-brand-500"
                  onClick={() => {
                    setPicker(false);
                    setManage(firm);
                  }}
                >
                  <span className="block break-words text-sm font-semibold" data-no-i18n>
                    {firm.name}
                  </span>
                  <span className="mt-1 block break-all text-xs text-muted" data-no-i18n>
                    {firm.slug}
                  </span>
                </button>
              ))}
              {!firms.data?.items.length && <p className="py-3 text-sm text-muted">{t('No firms found.')}</p>}
            </div>
          )}
        </div>
      </Dialog>
      {manage && <FirmAccess key={`${scope}:${manage.id}`} firm={manage} onClose={() => setManage(null)} />}
      {activation && <TrialActivation key={scope} onClose={() => setActivation(false)} />}
    </>
  );
}

function FirmAccess({ firm, onClose }: { firm: Firm; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form, setForm] = useState({ planCode: '', startsAt: localTime(), endsAt: localTime(30), reason: '' });
  const [review, setReview] = useState(false);
  const [revoke, setRevoke] = useState<Grant | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const intent = useRef({ signature: '', key: '' });
  const q = useQuery({ queryKey: ['admin-billing-firm', firm.id], queryFn: () => api<Detail>(`/admin/billing/organizations/${firm.id}`) });
  const plans = useQuery({ queryKey: ['admin-plans'], queryFn: () => api<Plan[]>('/admin/plans') });
  const available = (plans.data ?? []).filter((p) => p.isActive !== false);
  const selected = available.find((p) => p.code === form.planCode);
  const refresh = async () => {
    await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['admin-subs'] })]);
  };
  const validate = () => {
    const starts = new Date(form.startsAt),
      ends = new Date(form.endsAt);
    if (!selected || !Number.isFinite(starts.getTime()) || !Number.isFinite(ends.getTime()) || ends <= starts || form.reason.trim().length < 3) {
      setError(t('Choose a plan, valid start/end dates and a reason of at least 3 characters.'));
      return false;
    }
    return true;
  };
  const submit = async () => {
    if (submitting.current || !validate()) return;
    const owner = captureAccountContext();
    submitting.current = true;
    setBusy(true);
    setError('');
    const body = {
      planCode: form.planCode,
      startsAt: new Date(form.startsAt).toISOString(),
      endsAt: new Date(form.endsAt).toISOString(),
      reason: form.reason.trim(),
    };
    const signature = JSON.stringify(body);
    if (intent.current.signature !== signature) intent.current = { signature, key: crypto.randomUUID() };
    try {
      await api(`/admin/billing/organizations/${firm.id}/grants`, {
        method: 'POST',
        body: { ...body, idempotencyKey: intent.current.key },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      await refresh();
      setReview(false);
      setForm((v) => ({ ...v, reason: '' }));
      intent.current = { signature: '', key: '' };
      toast.success(t('Plan grant saved.'));
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) setError(errorMessage(e));
    } finally {
      try {
        assertAccountContext(owner);
        submitting.current = false;
        setBusy(false);
      } catch {
        /* The previous workspace has closed. */
      }
    }
  };
  const confirmRevoke = async () => {
    if (submitting.current || !revoke) return;
    if (revokeReason.trim().length < 3) {
      setError(t('Enter a reason of at least 3 characters.'));
      return;
    }
    const owner = captureAccountContext();
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/billing/organizations/${firm.id}/grants/${revoke.id}/revoke`, {
        method: 'POST',
        body: { revision: revoke.revision, reason: revokeReason.trim() },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      await refresh();
      setRevoke(null);
      setRevokeReason('');
      toast.success(t('Grant revoked. Other valid access is preserved.'));
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) setError(errorMessage(e));
    } finally {
      try {
        assertAccountContext(owner);
        submitting.current = false;
        setBusy(false);
      } catch {
        /* Switched account. */
      }
    }
  };
  const sub = q.data?.effectiveSubscription;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('Manage firm access')}
      description={firm.name}
      size="xl"
    >
      <div className="space-y-4">
        {q.isPending ? (
          <PageLoader />
        ) : q.isError ? (
          <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
              <div className="min-w-0">
                <p className="text-xs text-muted">{t('Effective access')}</p>
                <p className="mt-1 break-words font-semibold" data-no-i18n>
                  {sub?.plan.name}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {t(
                    sub?.source === 'MANUAL_GRANT'
                      ? 'Admin grant'
                      : sub?.source === 'ACTIVATION_TRIAL'
                        ? 'Business activation trial'
                        : sub?.source === 'FREE'
                          ? 'Free plan'
                          : 'Subscription',
                  )}{' '}
                  · {date(sub?.currentPeriodEnd)}
                </p>
              </div>
              <Badge tone="brand">{t(statuses[sub?.status ?? ''] ?? sub?.status ?? 'No subscription')}</Badge>
            </div>
            <CreditReview orgId={firm.id} rows={q.data?.credits ?? []} onRefresh={refresh} />
            <div className="grid min-w-0 gap-5 lg:grid-cols-2">
              <section className="min-w-0">
                <h2 className="mb-2 text-sm font-semibold">{t('Grant history')}</h2>
                {q.data?.manualGrants.length ? (
                  <div className="divide-y divide-line">
                    {q.data.manualGrants.map((g) => {
                      const ended = new Date(g.endsAt).getTime() <= Date.now();
                      return (
                        <div key={g.id} className="space-y-1.5 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="break-words text-sm font-semibold" data-no-i18n>
                              {g.plan.name}
                            </p>
                            <Badge tone={g.revokedAt || ended ? 'neutral' : 'brand'}>
                              {t(g.revokedAt ? 'Revoked' : ended ? 'Expired' : new Date(g.startsAt).getTime() > Date.now() ? 'Scheduled' : 'Active')}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted" data-no-i18n>
                            {date(g.startsAt)} → {date(g.endsAt)}
                          </p>
                          <p className="break-words text-xs text-muted" data-no-i18n>
                            {g.reason}
                          </p>
                          {!g.revokedAt && !ended && (
                            <Button
                              size="sm"
                              variant="dangerOutline"
                              disabled={busy}
                              onClick={() => {
                                setRevoke(g);
                                setRevokeReason('');
                                setReview(false);
                                setError('');
                              }}
                            >
                              <XCircle className="size-3.5" />
                              {t('Revoke')}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="py-3 text-sm text-muted">{t('No manual grants yet.')}</p>
                )}
              </section>
              <section className="min-w-0 border-t border-line pt-4 lg:border-t-0 lg:pt-0">
                <h2 className="mb-3 text-sm font-semibold">{t(revoke ? 'Revoke grant' : review ? 'Review plan grant' : 'New plan grant')}</h2>
                {error && (
                  <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-200">
                    {error}
                  </p>
                )}
                {revoke ? (
                  <div className="space-y-3">
                    <p className="break-words text-sm font-medium" data-no-i18n>
                      {revoke.plan.name}
                    </p>
                    <p className="text-xs text-muted">{t('Revoking this grant restores the other valid grant, subscription or Free plan.')}</p>
                    <Field label={t('Reason')} required>
                      <Textarea value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} maxLength={1000} disabled={busy} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          setRevoke(null);
                          setError('');
                        }}
                      >
                        {t('Back')}
                      </Button>
                      <Button size="sm" variant="danger" loading={busy} disabled={busy} onClick={() => void confirmRevoke()}>
                        {t('Confirm revoke')}
                      </Button>
                    </div>
                  </div>
                ) : review ? (
                  <div className="space-y-3">
                    <dl className="space-y-2 text-sm">
                      <div>
                        <dt className="text-xs text-muted">{t('Plan')}</dt>
                        <dd data-no-i18n>{selected?.name}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t('Starts')}</dt>
                        <dd data-no-i18n>{date(form.startsAt)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t('Ends')}</dt>
                        <dd data-no-i18n>{date(form.endsAt)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t('Reason')}</dt>
                        <dd className="break-words" data-no-i18n>
                          {form.reason}
                        </dd>
                      </div>
                    </dl>
                    <p className="rounded-xl bg-surface-2 p-3 text-xs leading-relaxed text-muted">
                      {t(
                        'This grant overrides the underlying plan during its active period. On expiry, other valid access returns. Existing records are preserved.',
                      )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setReview(false)}>
                        {t('Back')}
                      </Button>
                      <Button size="sm" disabled={busy} loading={busy} onClick={() => void submit()}>
                        {t('Confirm grant')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setError('');
                      if (validate()) setReview(true);
                    }}
                  >
                    {plans.isError && <ApiErrorState error={plans.error} onRetry={() => plans.refetch()} />}
                    <Field label={t('Plan')} required>
                      <Select value={form.planCode} onChange={(e) => setForm((v) => ({ ...v, planCode: e.target.value }))} required>
                        <option value="">{t('Choose a plan')}</option>
                        {available.map((p) => (
                          <option key={p.id} value={p.code}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                      <Field label={t('Starts')} required>
                        <Input type="datetime-local" value={form.startsAt} onChange={(e) => setForm((v) => ({ ...v, startsAt: e.target.value }))} required />
                      </Field>
                      <Field label={t('Ends')} required>
                        <Input type="datetime-local" value={form.endsAt} onChange={(e) => setForm((v) => ({ ...v, endsAt: e.target.value }))} required />
                      </Field>
                    </div>
                    <Field label={t('Reason')} required>
                      <Textarea
                        value={form.reason}
                        onChange={(e) => setForm((v) => ({ ...v, reason: e.target.value }))}
                        minLength={3}
                        maxLength={1000}
                        required
                      />
                    </Field>
                    <p className="text-xs leading-relaxed text-muted">{t('Dates use your local timezone. The reviewed exact time is saved on the server.')}</p>
                    <Button type="submit" size="sm" disabled={busy || plans.isPending}>
                      {t('Review grant')}
                    </Button>
                  </form>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function TrialActivation({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-billing-trial-preview'], queryFn: () => api<ActivationPreview>('/admin/billing/trial-activation/preview') });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const activate = async () => {
    if (submitting.current || !q.data || q.data.activation?.completedAt) return;
    const reviewed = q.data,
      owner = captureAccountContext();
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await api('/admin/billing/trial-activation', {
        method: 'POST',
        body: { cutoffAt: reviewed.cutoffAt, reviewedEligibleCount: reviewed.eligibleCount, selectionHash: reviewed.selectionHash },
        ownerContext: owner,
      });
      assertAccountContext(owner);
      await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['admin-subs'] }), qc.invalidateQueries({ queryKey: ['admin-billing-firm'] })]);
      toast.success(t('Business trial activation completed.'));
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) {
        setError(errorMessage(e));
        await q.refetch();
      }
    } finally {
      try {
        assertAccountContext(owner);
        submitting.current = false;
        setBusy(false);
      } catch {
        /* Switched account. */
      }
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('Business trial activation')}
      size="sm"
      footer={
        <>
          <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
            {t('Close')}
          </Button>
          {q.data && !q.data.activation?.completedAt && (
            <Button size="sm" loading={busy} disabled={busy || q.isFetching} onClick={() => void activate()}>
              {t('Activate trial')}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        {q.isPending ? (
          <PageLoader />
        ) : q.isError ? (
          <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : (
          q.data && (
            <>
              <div className="flex items-start gap-2 text-sm">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-600" />
                <p>{t('Give eligible existing firms one 30-day Business trial. Previous trial claims and underlying subscriptions stay unchanged.')}</p>
              </div>
              <dl className="divide-y divide-line text-sm">
                <div className="flex justify-between gap-2 py-2">
                  <dt className="text-muted">{t('Eligible firms')}</dt>
                  <dd className="font-semibold tabular-nums">{q.data.eligibleCount}</dd>
                </div>
                <div className="flex justify-between gap-2 py-2">
                  <dt className="text-muted">{t('Already claimed')}</dt>
                  <dd className="font-semibold tabular-nums">{q.data.alreadyClaimedCount}</dd>
                </div>
                <div className="py-2">
                  <dt className="text-muted">{t('Eligibility cutoff')}</dt>
                  <dd className="mt-1" data-no-i18n>
                    {date(q.data.cutoffAt)}
                  </dd>
                </div>
              </dl>
              {q.data.activation?.completedAt && (
                <p className="rounded-xl bg-surface-2 p-3 text-sm">{t('This one-time activation is already complete. It cannot renew previous trials.')}</p>
              )}
              <p className="text-xs text-muted">{t('If the eligible firm selection changes, refresh and review before confirming again.')}</p>
            </>
          )
        )}
        {error && (
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
