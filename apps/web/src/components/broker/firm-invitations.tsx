'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatUiDateTime, hasDelegatedAccess, type BrokerFirmInvite, type BrokerFirmInviteList } from '@brokeriq/shared';
import {
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  ExternalLink,
  Gift,
  Link2,
  Mail,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trophy,
  Users,
  XCircle,
  Trash2,
  CalendarDays,
} from 'lucide-react';
import { toast } from 'sonner';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useFormDraft } from '@/lib/use-form-draft';
import { invitationEditor, invitationEditorBody, type InvitationEditor as Editor } from './firm-invitation-form';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { ApiErrorState } from '@/components/ui/api-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Avatar, Badge, Empty } from '@/components/ui/misc';

type Firm = { id: string; name: string; logoUrl?: string | null; verification: string; createdAt: string };
type ReferralData = {
  enabled: boolean;
  code: string | null;
  link: string | null;
  usesLeft: number;
  grant: { planCode: string; months: number; days?: number | null } | null;
  joined: Firm[];
  leaderboard: { org: { id: string; name: string; logoUrl?: string | null }; count: number }[];
};
type AdminList = BrokerFirmInviteList & { leaderboard?: ReferralData['leaderboard'] };
const statusLabel = { ACTIVE: 'Active', EXPIRED: 'Expired', REVOKED: 'Revoked', EXHAUSTED: 'Used up' } as const;
const deliveryLabel = {
  NOT_SENT: 'Not emailed',
  SENDING: 'Sending',
  ACCEPTED: 'Email accepted',
  FAILED: 'Email failed',
  UNCERTAIN: 'Delivery needs review',
} as const;
const compactDeliveryLabel = { NOT_SENT: 'Not sent', SENDING: 'Sending', ACCEPTED: 'Accepted', FAILED: 'Failed', UNCERTAIN: 'Needs review' } as const;
const canEmail = (item: BrokerFirmInvite) => item.status === 'ACTIVE' && !!item.email && !['SENDING', 'UNCERTAIN'].includes(item.delivery.status);
const labelFor = (item: BrokerFirmInvite) => item.note || item.email || item.code;

export function FirmInvitations({ admin = false }: { admin?: boolean }) {
  const { user } = useAuth();
  const { app } = useConfig();
  const { t, lang } = useI18n();
  const queryClient = useQueryClient();
  const scope = JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions]);
  const latestScope = useRef(scope);
  latestScope.current = scope;
  const manage = (admin ? user?.role === 'SUPER_ADMIN' : user?.role === 'BROKER_ADMIN') && hasDelegatedAccess(user, 'broker_referrals', 'view');
  const canCreate = manage && hasDelegatedAccess(user, 'broker_referrals', 'view', 'create');
  const canEdit = manage && hasDelegatedAccess(user, 'broker_referrals', 'view', 'edit');
  const canSend = manage && hasDelegatedAccess(user, 'broker_referrals', 'view', 'send');
  const canDelete = manage && hasDelegatedAccess(user, 'broker_referrals', 'view', 'delete');
  const endpoint = admin ? '/admin/broker-invites' : '/broker/invites';
  const listKey = ['broker-firm-invitations', scope, endpoint];
  const referralKey = ['broker-firm-referrals', scope];
  const invites = useQuery({ queryKey: listKey, queryFn: () => api<AdminList>(endpoint), refetchInterval: 30_000, enabled: !!manage });
  const referrals = useQuery({ queryKey: referralKey, queryFn: () => api<ReferralData>('/broker/referrals'), enabled: !!user && !admin });
  const plans = useQuery({
    queryKey: ['invitation-plans', scope],
    queryFn: () => api<{ code: string; name: string }[]>('/admin/plans'),
    enabled: !!manage && admin,
  });
  const [tab, setTab] = useState<'invites' | 'joined' | 'leaders'>('invites');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [detail, setDetail] = useState<BrokerFirmInvite | null>(null);
  const [revoke, setRevoke] = useState<BrokerFirmInvite | null>(null);
  const [send, setSend] = useState<BrokerFirmInvite | null>(null);
  const [review, setReview] = useState<BrokerFirmInvite | null>(null);
  const [reviewOutcome, setReviewOutcome] = useState<'ACCEPTED' | 'FAILED'>('FAILED');
  const [reviewReason, setReviewReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const sendKeys = useRef(new Map<string, string>());
  const draftActions = useRef<{ ready: boolean; blocked: boolean; clear: () => Promise<void> } | null>(null);
  const initialEditor = useRef<Editor | null>(null);
  useEffect(() => {
    setEditor(null);
    setDetail(null);
    setRevoke(null);
    setSend(null);
    setReview(null);
    setFailure(null);
    setBusy(null);
    setSearch('');
    setStatus('ALL');
    sendKeys.current.clear();
  }, [scope]);
  const items = useMemo(() => invites.data?.items ?? [], [invites.data?.items]);
  const filtered = useMemo(
    () =>
      items.filter(
        (item) =>
          (status === 'ALL' || item.status === status) &&
          `${item.code} ${item.email ?? ''} ${item.note ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
      ),
    [items, search, status],
  );
  const joined = useMemo(() => {
    const firms = new Map<string, Firm>();
    for (const firm of referrals.data?.joined ?? []) firms.set(firm.id, firm);
    for (const item of items) for (const firm of item.joined) firms.set(firm.id, firm as Firm);
    return [...firms.values()].filter((firm) => firm.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  }, [items, referrals.data?.joined, search]);
  const refresh = async () => Promise.all([queryClient.invalidateQueries({ queryKey: listKey }), queryClient.invalidateQueries({ queryKey: referralKey })]);
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('Invite link copied'));
    } catch {
      toast.error(t('Copy failed. Open the invitation to copy its link.'));
    }
  };
  const openEditor = (item?: BrokerFirmInvite) => {
    if (!(item ? canEdit : canCreate)) return;
    setFailure(null);
    setFormError(null);
    const value = invitationEditor(item);
    initialEditor.current = value;
    setEditor(value);
  };
  const run = async (key: string, action: () => Promise<unknown>, success: string, done: () => void) => {
    if (busy) return;
    const actionScope = scope;
    setBusy(key);
    setFailure(null);
    try {
      await action();
      if (latestScope.current !== actionScope) return;
      done();
      toast.success(t(success));
      await refresh();
    } catch (error) {
      if (latestScope.current !== actionScope) return;
      setFailure(error);
      await refresh();
    } finally {
      if (latestScope.current === actionScope) setBusy(null);
    }
  };
  const save = async () => {
    if (!editor || busy || !(editor.id ? canEdit : canCreate) || !draftActions.current?.ready || draftActions.current.blocked) return;
    let body: Record<string, unknown>;
    try {
      body = invitationEditorBody(editor, admin);
      setFormError(null);
    } catch (error) {
      setFormError(t(error instanceof Error ? error.message : 'Check the invitation fields and try again.'));
      return;
    }
    await run(
      'save',
      async () => {
        await api(editor.id ? `${endpoint}/${editor.id}` : endpoint, { method: editor.id ? 'PATCH' : 'POST', body });
        await draftActions.current?.clear();
      },
      editor.id ? 'Invitation updated' : 'Invitation created',
      () => setEditor(null),
    );
  };

  const emailInvite = async () => {
    if (!send || !canSend || !canEmail(send)) return;
    const key = sendKeys.current.get(send.id) ?? crypto.randomUUID();
    sendKeys.current.set(send.id, key);
    await run(
      send.id,
      async () => {
        const result = await api<BrokerFirmInvite>(`${endpoint}/${send.id}/send`, { method: 'POST', body: { idempotencyKey: key } });
        if (latestScope.current !== scope) return;
        setSend(result);
        if (result.delivery.status === 'FAILED' || result.delivery.status === 'ACCEPTED') sendKeys.current.delete(send.id);
        if (result.delivery.status !== 'ACCEPTED')
          throw new Error(
            t(
              result.delivery.status === 'UNCERTAIN'
                ? 'Email outcome is uncertain. Ask an administrator to review before resending.'
                : result.delivery.status === 'SENDING'
                  ? 'An email attempt is still in progress. Refresh its status before trying again.'
                  : 'The email was not accepted. Review setup before retrying.',
            ),
          );
      },
      'Invitation email accepted',
      () => {
        sendKeys.current.delete(send.id);
        setSend(null);
      },
    );
  };
  const invitationActions = (item: BrokerFirmInvite) => (
    <div className="flex flex-wrap items-center gap-1" aria-label={t('Invitation actions')}>
      <Button
        size="icon-sm"
        className="[@media(pointer:coarse)]:!min-h-11"
        variant="secondary"
        title={t('Copy link')}
        aria-label={t('Copy link')}
        onClick={() => copy(item.link)}
      >
        <Copy className="size-4" />
      </Button>
      <Button
        size="icon-sm"
        className="[@media(pointer:coarse)]:!min-h-11"
        variant="secondary"
        title={t('Edit invitation')}
        aria-label={t('Edit invitation')}
        access={canEdit}
        disabled={!!busy}
        onClick={() => openEditor(item)}
      >
        <Edit3 className="size-4" />
      </Button>
      <Button
        size="icon-sm"
        className="[@media(pointer:coarse)]:!min-h-11"
        variant="secondary"
        title={item.email ? t('Send invitation email') : t('Add an email when creating an invitation to send email.')}
        aria-label={t('Send invitation email')}
        access={canSend}
        disabled={!!busy || !canEmail(item)}
        onClick={() => {
          setSend(item);
          setFailure(null);
        }}
      >
        <Send className="size-4" />
      </Button>
      {reviewable(item) && (
        <Button
          size="icon-sm"
          className="[@media(pointer:coarse)]:!min-h-11"
          variant="secondary"
          access={canSend}
          title={t('Review delivery')}
          aria-label={t('Review delivery')}
          disabled={!!busy}
          onClick={() => {
            setReview(item);
            setReviewOutcome('FAILED');
            setReviewReason('');
            setFailure(null);
          }}
        >
          <ClipboardCheck className="size-4" />
        </Button>
      )}
      <Button
        size="icon-sm"
        variant="secondary"
        title={t('Revoke invitation')}
        aria-label={t('Revoke invitation')}
        access={canDelete}
        disabled={!!busy || !item.isActive}
        onClick={() => {
          setRevoke(item);
          setFailure(null);
        }}
        className="text-rose-600 [@media(pointer:coarse)]:!min-h-11"
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
  const referral = referrals.data;
  const leaderboard = admin ? (invites.data?.leaderboard ?? []) : (referral?.leaderboard ?? []);
  const loading = manage ? invites.isLoading : referrals.isLoading;
  const timeZone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'Asia/Kolkata';
  const direction = lang === 'ur' ? 'rtl' : 'ltr';
  const activeTab = !manage && tab === 'invites' ? 'joined' : tab;
  const tabs = [
    ...(manage ? [{ value: 'invites' as const, label: 'Invitations', count: items.length, icon: Mail }] : []),
    { value: 'joined' as const, label: 'Joined firms', count: joined.length, icon: Users },
    { value: 'leaders' as const, label: 'Top inviters', count: null, icon: Trophy },
  ];
  const visibleLeaders = leaderboard.filter((row) => row.org.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const metrics = [
    { label: 'Total invitations', value: 'ALL', count: items.length, icon: Mail, color: 'text-brand-600' },
    { label: 'Active', value: 'ACTIVE', count: invites.data?.summary.active ?? 0, icon: CheckCircle2, color: 'text-emerald-600' },
    { label: 'Revoked', value: 'REVOKED', count: invites.data?.summary.revoked ?? 0, icon: XCircle, color: 'text-rose-600' },
    { label: 'Expired', value: 'EXPIRED', count: invites.data?.summary.expired ?? 0, icon: CalendarDays, color: 'text-amber-600' },
  ];
  const renderLeaders = (rows: typeof leaderboard) => (
    <ol className="divide-y divide-line">
      {rows.map((row, index) => (
        <li key={row.org.id} className="flex min-w-0 items-center gap-2 py-3">
          <span className="w-4 text-xs tabular-nums text-muted">{index + 1}</span>
          <Avatar name={row.org.name} src={row.org.logoUrl} size={28} />
          <span className="min-w-0 flex-1 truncate text-sm" data-no-i18n>
            {row.org.name}
          </span>
          <Badge>{row.count}</Badge>
        </li>
      ))}
    </ol>
  );
  return (
    <div dir={direction} className="space-y-4">
      <header className="flex flex-wrap items-center gap-3 py-1">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 dark:bg-brand-500/20">
          <Building2 className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">{t('Invite broker firms')}</h1>
          <p className="mt-0.5 text-sm text-muted">{t('Separate workspaces. Network membership needs its own approval.')}</p>
        </div>
        {manage && (
          <Button access={canCreate} onClick={() => openEditor()} className="min-h-11">
            <Plus className="size-4" />
            {t('New invite')}
          </Button>
        )}
      </header>
      {admin && (
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
          <span>
            {t('Public broker signup')}: <strong className="text-fg">{t(app.auth.allowBrokerSignup ? 'Open' : 'Invite only')}</strong>
          </span>
          <Link href="/admin/settings/app" className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline underline-offset-4">
            {t('Signup settings')}
            <ExternalLink className="size-3.5" />
          </Link>
        </div>
      )}
      <div className="flex items-start gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2.5 text-sm text-fg dark:border-brand-500/30 dark:bg-brand-500/10">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
        <p>{t('New firms receive a 30-day Business trial. Existing invitation grants stay unchanged.')}</p>
      </div>
      {!!failure && !editor && !send && !revoke && <ApiErrorState error={failure} compact />}
      <div className={cn('grid items-start gap-5', (referral || leaderboard.length > 0) && 'min-[1400px]:grid-cols-[minmax(0,1fr)_280px]')}>
        <section className="min-w-0 space-y-3" aria-label={t('Firm invitations')}>
          <div role="tablist" aria-label={t('Invitation views')} className="flex gap-2 overflow-x-auto border-b border-line">
            {tabs.map(({ value, label, count, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={activeTab === value}
                onClick={() => setTab(value)}
                className={cn(
                  'inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 pb-2 pt-1 text-sm font-semibold',
                  activeTab === value ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted hover:text-fg',
                )}
              >
                <Icon className="size-4" />
                {t(label)}
                {count != null && (
                  <span className="rounded-md bg-brand-100 px-1.5 py-0.5 text-xs tabular-nums text-brand-800 dark:bg-brand-500/20 dark:text-brand-200">
                    {count}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {manage && activeTab === 'invites' && (
              <div className="grid grid-cols-4 gap-2 max-sm:w-full">
                {metrics.map(({ label, value, count, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={t(label)}
                    onClick={() => setStatus(value)}
                    className={cn(
                      'min-h-14 rounded-xl border bg-surface px-2 py-1.5 text-start shadow-sm',
                      status === value ? 'border-brand-300' : 'border-line',
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-base font-semibold tabular-nums">
                      <Icon className={cn('size-4', metrics.find((m) => m.value === value)?.color)} />
                      {count}
                    </span>
                    <span className="mt-0.5 block text-[10px] leading-4 text-muted">{t(label)}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="min-w-40 flex-1">
              <Input
                icon={<Search className="size-4" />}
                placeholder={t('Search invitations or firms')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {manage && activeTab === 'invites' && (
              <Select aria-label={t('Invitation status')} className="max-w-full" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="ALL">{t('All statuses')}</option>
                {Object.entries(statusLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </Select>
            )}
          </div>
          {manage && invites.isError && <ApiErrorState error={invites.error} onRetry={() => invites.refetch()} compact />}
          {!manage && referrals.isError && <ApiErrorState error={referrals.error} onRetry={() => referrals.refetch()} compact />}
          {loading ? (
            <div aria-busy="true" aria-label={t('Loading invitations')} className="divide-y divide-line rounded-2xl border border-line bg-surface p-3">
              {[0, 1, 2].map((n) => (
                <div key={n} className="space-y-2 py-4">
                  <div className="h-4 w-2/5 animate-pulse rounded bg-surface-2" />
                  <div className="h-3 w-3/5 animate-pulse rounded bg-surface-2" />
                </div>
              ))}
            </div>
          ) : activeTab === 'leaders' ? (
            <div className="rounded-2xl border border-line bg-surface px-4">
              {visibleLeaders.length ? (
                renderLeaders(visibleLeaders)
              ) : (
                <Empty icon={<Trophy className="size-6" />} title={t('No inviters yet')} text={t('Recognition grows as firms join through invitations.')} />
              )}
            </div>
          ) : manage && activeTab === 'invites' ? (
            filtered.length ? (
              <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
                <table className="block w-full text-start lg:table lg:table-fixed">
                  <caption className="sr-only">{t('Firm invitations')}</caption>
                  <colgroup className="hidden lg:table-column-group">
                    <col className="w-[24%]" />
                    <col className="w-[8%]" />
                    <col className="w-[17%]" />
                    <col className="w-[14%]" />
                    <col className="w-[10%]" />
                    <col className="w-[27%]" />
                  </colgroup>
                  <thead className="hidden border-b border-line bg-surface-2/60 text-xs font-medium text-muted lg:table-header-group">
                    <tr>
                      {['Invitations', 'Usage limit', 'Expires at', 'Email status', 'Status', 'Invitation actions'].map((label) => (
                        <th key={label} scope="col" className="px-3 py-3 text-start font-medium">
                          {t(label)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="block divide-y divide-line lg:table-row-group">
                    {filtered.map((item) => (
                      <tr key={item.id} className="grid grid-cols-2 gap-x-2 px-3 py-3 lg:table-row lg:px-0 lg:py-0">
                        <td className="col-span-2 min-w-0 pe-24 lg:px-3 lg:py-3">
                          <button
                            type="button"
                            className="block w-full min-w-0 text-start focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                            onClick={() => {
                              setDetail(item);
                              setFailure(null);
                            }}
                          >
                            <span className="block break-words text-sm font-semibold" data-no-i18n>
                              {labelFor(item)}
                            </span>
                            <span className="mt-0.5 block break-all text-xs text-muted" data-no-i18n>
                              {item.code}
                            </span>
                            {item.email && item.note && (
                              <span className="mt-0.5 block break-all text-xs text-muted" data-no-i18n>
                                {item.email}
                              </span>
                            )}
                            {admin && item.createdByOrg?.name && (
                              <span className="mt-0.5 block break-words text-xs text-muted" data-no-i18n>
                                {item.createdByOrg.name}
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="mt-2 text-xs font-semibold tabular-nums lg:mt-0 lg:px-3 lg:py-3">
                          <span className="sr-only">{t('Usage limit')}: </span>
                          {item.uses}/{item.maxUses}
                          {item.joined.length > 0 && (
                            <span className="mt-1 block text-[10px] font-normal text-muted">
                              {item.joined.length} {t('firms joined')}
                            </span>
                          )}
                        </td>
                        <td className="mt-2 text-xs leading-5 text-muted lg:mt-0 lg:px-3 lg:py-3">
                          {item.expiresAt ? formatUiDateTime(item.expiresAt) : t('No expiry')}
                        </td>
                        <td className="col-span-2 mt-2 text-xs lg:mt-0 lg:px-3 lg:py-3">
                          <span
                            className={cn(
                              'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5',
                              item.delivery.status === 'ACCEPTED'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300'
                                : item.delivery.status === 'FAILED' || item.delivery.status === 'UNCERTAIN'
                                  ? 'border-amber-200 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
                                  : 'border-line text-muted',
                            )}
                          >
                            {item.delivery.status === 'ACCEPTED' ? <Check className="size-3 shrink-0" /> : <Mail className="size-3 shrink-0" />}
                            <span className="break-normal" title={t(deliveryLabel[item.delivery.status])}>
                              {t(compactDeliveryLabel[item.delivery.status])}
                            </span>
                          </span>
                        </td>
                        <td className="col-start-2 row-start-1 justify-self-end text-end lg:px-3 lg:py-3 lg:text-start">
                          <Badge tone={item.status === 'ACTIVE' ? 'success' : item.status === 'REVOKED' ? 'danger' : 'neutral'}>
                            {t(statusLabel[item.status])}
                          </Badge>
                        </td>
                        <td className="col-span-2 mt-2 lg:mt-0 lg:px-2 lg:py-3">{invitationActions(item)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                icon={<Mail className="size-6" />}
                title={t(search || status !== 'ALL' ? 'No matching invitations' : 'No invitations yet')}
                text={t('Create an invite, then copy its link or send an email.')}
                action={
                  !search && status === 'ALL' ? (
                    <Button size="sm" access={canCreate} onClick={() => openEditor()}>
                      <Plus className="size-4" />
                      {t('New invite')}
                    </Button>
                  ) : undefined
                }
              />
            )
          ) : joined.length ? (
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface px-3">
              {joined.map((firm) => (
                <li key={firm.id} className="flex min-w-0 items-center gap-3 py-3">
                  <Avatar name={firm.name} src={firm.logoUrl} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold" data-no-i18n>
                      {firm.name}
                    </p>
                    <p className="text-xs text-muted">
                      {t('Joined')} {formatUiDateTime(firm.createdAt)}
                    </p>
                  </div>
                  {firm.verification === 'VERIFIED' && <Badge tone="success">{t('Verified')}</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={<Users className="size-6" />} title={t('No firms have joined yet')} text={t('Joined firms appear here after they finish signup.')} />
          )}
        </section>
        {(referral || leaderboard.length > 0) && (
          <aside className="min-w-0 space-y-4">
            {referral && (
              <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm" aria-label={t('Personal referral link')}>
                <h2 className="flex items-center gap-2 font-semibold">
                  <Link2 className="size-4 text-brand-600" />
                  {t('Your referral link')}
                </h2>
                {referral.enabled && referral.link ? (
                  <>
                    <div className="mt-3 flex min-w-0 items-center gap-2">
                      <p className="min-w-0 flex-1 break-all text-xl font-semibold" data-no-i18n>
                        {referral.code}
                      </p>
                      <Button size="icon-sm" variant="secondary" aria-label={t('Copy referral link')} onClick={() => copy(referral.link!)}>
                        <Copy className="size-4" />
                      </Button>
                    </div>
                    <p className="mt-2 flex items-center gap-2 text-sm text-muted">
                      <Users className="size-4 shrink-0" />
                      {t(`Invites remaining: ${referral.usesLeft}`)}
                    </p>
                    {referral.grant && (
                      <p className="mt-2 flex items-center gap-2 text-sm text-muted" data-no-i18n>
                        <CalendarDays className="size-4 shrink-0" />
                        {referral.grant.planCode} ·{' '}
                        {referral.grant.days != null
                          ? `${referral.grant.days} ${t('days')}`
                          : referral.grant.months
                            ? `${referral.grant.months} ${t('months')}`
                            : t('No time limit')}
                      </p>
                    )}
                    <Input className="mt-3 text-xs" aria-label={t('Invite link')} readOnly value={referral.link} onFocus={(e) => e.currentTarget.select()} />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => copy(referral.link!)}>
                        <Copy className="size-4" />
                        {t('Copy link')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        href={`https://wa.me/?text=${encodeURIComponent(`नमस्ते! मैं अपनी सारी leads (Housing, 99acres, Facebook) और WhatsApp follow-ups BrokerIQ पर manage करता हूँ। आप भी जुड़िए — मेरा invite link: ${referral.link}`)}`}
                        external
                      >
                        <ExternalLink className="size-4" />
                        WhatsApp
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-muted">{t('Broker referrals are currently disabled.')}</p>
                )}
              </section>
            )}
            {(leaderboard.length > 0 || referral) && (
              <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
                <h2 className="flex items-center gap-2 font-semibold">
                  <Trophy className="size-4 text-saffron-600" />
                  {t('Top inviters')}
                </h2>
                {leaderboard.length ? renderLeaders(leaderboard) : <p className="mt-2 text-sm text-muted">{t('Be the first inviter.')}</p>}
              </section>
            )}
          </aside>
        )}
      </div>
      <Dialog
        open={!!editor}
        onOpenChange={(open) => {
          if (!open && !busy) setEditor(null);
        }}
        title={t(editor?.id ? 'Edit invitation' : 'New invitation')}
        description={t('Create the link first. Sending email is a separate action.')}
        dir={direction}
        footer={
          <>
            <Button variant="secondary" disabled={!!busy} onClick={() => setEditor(null)}>
              {t('Cancel')}
            </Button>
            <Button loading={busy === 'save'} onClick={save}>
              <Check className="size-4" />
              {t('Save invitation')}
            </Button>
          </>
        }
      >
        {editor && (
          <InvitationDraft
            key={scope + ':' + (editor.id ?? 'new')}
            editor={editor}
            initial={initialEditor.current}
            onRestore={setEditor}
            actions={draftActions}
            admin={admin}
          >
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              {!!failure && <ApiErrorState error={failure} compact />}
              {formError && (
                <p role="alert" className="text-sm text-rose-600">
                  {formError}
                </p>
              )}
              {admin && !editor.id && (
                <Field label={t('Invite code')} hint={t('Leave blank to generate a code.')}>
                  <Input value={editor.code} maxLength={40} onChange={(e) => setEditor({ ...editor, code: e.target.value })} />
                </Field>
              )}
              <Field
                label={t('Recipient email')}
                hint={
                  editor.id && !admin
                    ? t('Recipient binding is fixed after creation.')
                    : t('Optional. A recipient-bound invite can only be used by this verified email.')
                }
              >
                <Input
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  disabled={!!busy || (!!editor.id && !admin)}
                  value={editor.email}
                  onChange={(e) => setEditor({ ...editor, email: e.target.value })}
                />
              </Field>
              <Field label={t('Name or note')}>
                <Textarea
                  rows={2}
                  maxLength={200}
                  className="min-h-20"
                  value={editor.note}
                  disabled={!!busy}
                  onChange={(e) => setEditor({ ...editor, note: e.target.value })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('Usage limit')}>
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    step={1}
                    value={editor.maxUses}
                    disabled={!!busy}
                    onChange={(e) => setEditor({ ...editor, maxUses: e.target.value })}
                  />
                </Field>
                <Field label={t('Expires at')} hint={timeZone}>
                  <Input
                    type="datetime-local"
                    value={editor.expiresAt}
                    disabled={!!busy}
                    onChange={(e) => setEditor({ ...editor, expiresAt: e.target.value })}
                  />
                </Field>
              </div>
              {admin ? (
                <div className="space-y-3 rounded-xl bg-surface-2 p-3">
                  <Field label={t('Plan grant')}>
                    <Select value={editor.planCode} onChange={(e) => setEditor({ ...editor, planCode: e.target.value })}>
                      <option value="">{t('Default trial')}</option>
                      {(plans.data ?? [{ code: 'BUSINESS', name: 'Business' }]).map((plan) => (
                        <option key={plan.code} value={plan.code}>
                          {plan.name} ({plan.code})
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t('Grant duration')} hint={t('Use zero months for an existing unlimited grant.')}>
                      <Input
                        type="number"
                        min={editor.durationUnit === 'days' ? 1 : 0}
                        value={editor.duration}
                        onChange={(e) => setEditor({ ...editor, duration: e.target.value })}
                      />
                    </Field>
                    <Field label={t('Duration unit')}>
                      <Select value={editor.durationUnit} onChange={(e) => setEditor({ ...editor, durationUnit: e.target.value as 'days' | 'months' })}>
                        <option value="days">{t('Days')}</option>
                        <option value="months">{t('Months')}</option>
                      </Select>
                    </Field>
                  </div>
                </div>
              ) : (
                <p className="flex items-start gap-2 rounded-xl bg-surface-2 p-3 text-sm">
                  <Gift className="mt-0.5 size-4 shrink-0 text-brand-600" />
                  {t('30-day Business trial. No automatic network membership.')}
                </p>
              )}
              {editor.id && (
                <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={editor.isActive}
                    disabled={!!busy}
                    onChange={(e) => setEditor({ ...editor, isActive: e.target.checked })}
                    className="size-4 accent-brand-600"
                  />
                  {t('Invitation active')}
                </label>
              )}
              <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
                {t('Save invitation')}
              </button>
            </form>
          </InvitationDraft>
        )}
      </Dialog>
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title={t('Invitation details')}
        dir={direction}
        footer={
          <Button variant="secondary" onClick={() => setDetail(null)}>
            {t('Close')}
          </Button>
        }
      >
        {detail && (
          <div className="space-y-4">
            <p className="break-words font-semibold" data-no-i18n>
              {labelFor(detail)}
            </p>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">{t('Status')}</dt>
                <dd>{t(statusLabel[detail.status])}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('Used')}</dt>
                <dd className="tabular-nums">
                  {detail.uses}/{detail.maxUses}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted">{t('Expires')}</dt>
                <dd>{detail.expiresAt ? formatUiDateTime(detail.expiresAt) : t('No expiry')}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted">{t('Email status')}</dt>
                <dd>{t(deliveryLabel[detail.delivery.status])}</dd>
              </div>
            </dl>
            <Field label={t('Invite link')}>
              <Input readOnly value={detail.link} onFocus={(e) => e.currentTarget.select()} />
            </Field>
            <Button size="sm" variant="secondary" onClick={() => copy(detail.link)}>
              <Copy className="size-4" />
              {t('Copy link')}
            </Button>
            {detail.delivery.status === 'UNCERTAIN' && (
              <p className="text-sm text-muted">{t('Email outcome is uncertain. Ask an administrator to review before resending.')}</p>
            )}
            {detail.joined.length > 0 && (
              <section>
                <h3 className="text-sm font-semibold">{t('Joined firms')}</h3>
                <ul className="mt-2 space-y-2">
                  {detail.joined.map((firm) => (
                    <li key={firm.id} className="break-words text-sm" data-no-i18n>
                      {firm.name}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!send}
        onOpenChange={(open) => {
          if (!open && !busy) setSend(null);
        }}
        title={t('Send invitation email')}
        description={t('Provider acceptance does not confirm recipient delivery.')}
        dir={direction}
        footer={
          <>
            <Button variant="secondary" disabled={!!busy} onClick={() => setSend(null)}>
              {t('Cancel')}
            </Button>
            <Button disabled={!!busy || !canSend || !send || !canEmail(send)} loading={!!send && busy === send.id} onClick={emailInvite}>
              <Send className="size-4" />
              {t('Send email')}
            </Button>
          </>
        }
      >
        {send && (
          <div className="space-y-3">
            {!!failure && <ApiErrorState error={failure} compact />}
            <p className="break-words font-semibold" data-no-i18n>
              {send.email}
            </p>
            <p className="text-sm text-muted">{t('The invitation uses its current expiry and usage limit.')}</p>
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !busy) setReview(null);
        }}
        title={t('Review email outcome')}
        description={t('Check mail-provider logs before recording an outcome. This action does not resend email.')}
        dir={direction}
        footer={
          <>
            <Button variant="secondary" disabled={!!busy} onClick={() => setReview(null)}>
              {t('Cancel')}
            </Button>
            <Button
              access={canSend}
              disabled={!!busy || reviewReason.trim().length < 10}
              loading={!!review && busy === review.id}
              onClick={() =>
                review &&
                canSend &&
                run(
                  review.id,
                  async () => {
                    await api(`${endpoint}/${review.id}/delivery-review`, {
                      method: 'POST',
                      body: { deliveryId: review.delivery.id, outcome: reviewOutcome, reason: reviewReason.trim() },
                    });
                    sendKeys.current.delete(review.id);
                  },
                  'Delivery review recorded',
                  () => setReview(null),
                )
              }
            >
              <ClipboardCheck className="size-4" />
              {t('Record review')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {!!failure && <ApiErrorState error={failure} compact />}
          {review && (
            <p className="break-words font-semibold" data-no-i18n>
              {review.email || review.code}
            </p>
          )}
          <Field label={t('Verified outcome')}>
            <Select value={reviewOutcome} disabled={!!busy} onChange={(e) => setReviewOutcome(e.target.value as 'ACCEPTED' | 'FAILED')}>
              <option value="FAILED">{t('Confirmed not sent')}</option>
              <option value="ACCEPTED">{t('Provider accepted')}</option>
            </Select>
          </Field>
          <Field label={t('Review reason')} hint={t('At least 10 characters. Include the provider evidence you checked.')}>
            <Textarea value={reviewReason} disabled={!!busy} minLength={10} maxLength={1000} onChange={(e) => setReviewReason(e.target.value)} />
          </Field>
        </div>
      </Dialog>
      <Dialog
        open={!!revoke}
        onOpenChange={(open) => {
          if (!open && !busy) setRevoke(null);
        }}
        title={t('Revoke invitation?')}
        description={t('The link will stop accepting new firms. Existing workspaces and subscriptions remain unchanged.')}
        dir={direction}
        footer={
          <>
            <Button variant="secondary" disabled={!!busy} onClick={() => setRevoke(null)}>
              {t('Cancel')}
            </Button>
            <Button
              access={canDelete}
              variant="danger"
              loading={!!revoke && busy === revoke.id}
              onClick={() =>
                revoke &&
                canDelete &&
                run(
                  revoke.id,
                  () => api(`${endpoint}/${revoke.id}`, { method: 'DELETE' }),
                  'Invitation revoked',
                  () => setRevoke(null),
                )
              }
            >
              <XCircle className="size-4" />
              {t('Revoke')}
            </Button>
          </>
        }
      >
        {!!failure && <ApiErrorState error={failure} compact />}
        {revoke && (
          <p className="break-words font-semibold" data-no-i18n>
            {labelFor(revoke)}
          </p>
        )}
      </Dialog>
    </div>
  );
}

function InvitationDraft({
  editor,
  initial,
  onRestore,
  actions,
  admin,
  children,
}: {
  editor: Editor;
  initial: Editor | null;
  onRestore: (value: Editor) => void;
  actions: React.RefObject<{ ready: boolean; blocked: boolean; clear: () => Promise<void> } | null>;
  admin: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const dirty = JSON.stringify(editor) !== JSON.stringify(initial);
  const draft = useFormDraft(
    `firm-invitation:${admin ? 'admin' : 'broker'}:${editor.id ?? 'new'}`,
    editor,
    dirty,
    editor.original?.updatedAt ?? null,
    onRestore,
  );
  actions.current = { ready: draft.ready, blocked: !!draft.savedDraft || !!draft.error, clear: draft.clear };
  return (
    <div className="space-y-3">
      {draft.savedDraft && (
        <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
          <p className="text-sm">
            {t(draft.stale ? 'The invitation changed after this draft. Discard it and review current details.' : 'An encrypted invitation draft is available.')}
          </p>
          <div className="flex flex-wrap gap-2">
            {!draft.stale && (
              <Button size="sm" variant="secondary" onClick={draft.restore}>
                {t('Restore draft')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => draft.discard().catch(() => undefined)}>
              {t('Discard draft')}
            </Button>
          </div>
        </div>
      )}
      {draft.error && (
        <p role="alert" className="text-sm text-rose-600">
          {draft.error}
        </p>
      )}
      {children}
    </div>
  );
}

function reviewable(item: BrokerFirmInvite) {
  if (!item.delivery.id) return false;
  return (
    item.delivery.status === 'UNCERTAIN' ||
    (item.delivery.status === 'SENDING' && !!item.delivery.requestedAt && Date.parse(item.delivery.requestedAt) <= Date.now() - 300000)
  );
}
