'use client';
import { useFormDraft } from '@/lib/use-form-draft';
import { FormDraftNotice } from '@/components/broker/form-draft-notice';
import { BackButton } from '@/components/ui/back-button';
import { hasPreviousPage, pushRouteView, useGoBack, useRouteState } from '@/lib/navigation';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Copy, FileText, Plus, Send, Settings2, Trash2 } from 'lucide-react';
import { formatINR, hasDelegatedAccess, whatsappLink } from '@brokeriq/shared';
import { ApiErrorState } from '@/components/ui/api-error';
import { api, errorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { patch, post, useApiMutation } from '@/lib/hooks';
import { API_URL, formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { Segmented } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Empty, Switch } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { InvoicePayments } from '@/components/broker/invoice-payments';
import { emptyInvoiceAutoFields, nextInvoiceAutoFields, validInvoiceCreate, validInvoiceDueDate } from '@/lib/invoice-prefill';

const TONE: Record<string, any> = { DRAFT: 'neutral', SENT: 'warning', PAID: 'success', CANCELLED: 'neutral' };

function InvoicesInner() {
  const { t, lang } = useI18n();
  const sp = useSearchParams();
  const { user } = useAuth();
  const scope = JSON.stringify([user?.id, user?.role, user?.organization?.id, user?.rolePermissions, user?.delegatedPermissions]);
  const admin = user?.role === 'BROKER_ADMIN';
  const mayManage = admin || user?.role === 'SUB_BROKER_ADMIN';
  const canEdit = mayManage && hasDelegatedAccess(user, 'deals', 'view', 'edit');
  const canCancel = mayManage && hasDelegatedAccess(user, 'deals', 'view', 'delete');
  const canUpdateFinance = hasDelegatedAccess(user, 'deals', 'view', 'edit');
  const canSend = hasDelegatedAccess(user, 'deals', 'view', 'send');
  const [status, setStatus] = useRouteState('invoices.status', '');
  const [page, setPage] = useRouteState('invoices.page', 1);
  const router = useRouter();
  const deal = sp.get('deal');
  useEffect(() => {
    if (deal) router.replace(`/broker/invoices/new?deal=${encodeURIComponent(deal)}`);
  }, [deal, router]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paying, setPaying] = useState<any>(null);
  const [payments, setPayments] = useState<any>(null);
  const [editingId, setEditingId] = useRouteState<string | null>('invoices.editing', null);
  const list = useQuery({
    queryKey: ['invoices', status, page, scope],
    queryFn: () =>
      api<{ items: any[]; total: number; pendingTotal: number; totalPages: number }>(
        `/broker/invoices?paginated=true&page=${page}&pageSize=50${status ? `&status=${status}` : ''}`,
      ),
  });
  const editing = canEdit && list.data?.items.find(({ id, status }) => id === editingId && (status === 'DRAFT' || status === 'SENT'));
  const cancel = useApiMutation((id: string) => patch(`/broker/invoices/${id}`, { status: 'CANCELLED' }), {
    success: 'Invoice cancelled',
    invalidate: [['invoices']],
  });
  const settings = useQuery({ queryKey: ['payment-settings'], queryFn: () => api<any>('/broker/payment-settings') });
  const send = async (id: string) => {
    try {
      const r = await post<any>(`/broker/invoices/${id}/send`);
      if (r.whatsapp || r.email) toast.success(`Invoice भेजा गया${r.whatsapp ? ' (WhatsApp)' : ''}${r.email ? ' (Email)' : ''}`);
      else window.open(whatsappLink('', r.text), '_blank');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const total = list.data?.pendingTotal ?? 0;
  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'}>
      <PageHeader
        title="Invoices"
        subtitle="Brokerage invoice बनाएँ, client को WhatsApp पर भेजें — client सीधे आपके UPI पर pay करता है"
        actions={
          <div className="flex gap-2">
            <Button access={admin} size="sm" variant="secondary" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="size-4" /> UPI settings
            </Button>
            <Button access={hasDelegatedAccess(user, 'deals', 'view', 'create')} size="sm" href="/broker/invoices/new">
              <Plus className="size-4" /> नया invoice
            </Button>
          </div>
        }
      />
      {settings.data && !settings.data.upiId && (
        <div className="mb-4 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          अपना UPI ID जोड़ें ताकि invoice पर "UPI से pay करें" बटन और QR दिखे।{' '}
          <button disabled={!admin} className="font-semibold underline" onClick={() => setSettingsOpen(true)}>
            अभी जोड़ें
          </button>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          options={[
            { value: '', label: 'All' },
            { value: 'SENT', label: 'Pending' },
            { value: 'PAID', label: 'Paid' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ]}
        />
        {total > 0 && (
          <span className="text-sm text-muted">
            Pending: <b className="text-fg">{formatINR(total)}</b>
          </span>
        )}
      </div>
      {list.isError ? (
        <ApiErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <LoadingArtwork className="h-48" />
      ) : !list.data?.items.length ? (
        <Empty
          icon={<FileText className="size-6" />}
          title="अभी कोई invoice नहीं"
          text="Deal close होने पर brokerage का invoice बनाइए।"
          action={<Button href="/broker/invoices/new">Invoice बनाएँ</Button>}
        />
      ) : (
        <div className="space-y-3">
          {list.data.items.map((i) => (
            <div key={i.id} role="group" aria-labelledby={`invoice-number-${i.id}`} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span id={`invoice-number-${i.id}`} data-no-i18n className="font-mono font-semibold">
                    {i.number}
                  </span>
                  <Badge tone={TONE[i.status]}>
                    {i.status === 'SENT' ? (i.dueDate && new Date(i.dueDate) < new Date() ? 'Overdue' : 'Pending') : i.status}
                  </Badge>
                </div>
                <p className="mt-1 text-sm">
                  <span data-no-i18n>{i.privacyRestricted ? t('Client') : i.clientName}</span> · <b>{formatINR(i.total)}</b>
                  {i.dueDate ? ` · due ${formatDate(i.dueDate)}` : ''}
                </p>
                {i.paidAmount > 0 && i.status !== 'PAID' && (
                  <p className="text-xs text-muted">
                    Received {formatINR(i.paidAmount)} · Outstanding {formatINR(i.outstandingAmount ?? Math.max(0, i.total - i.paidAmount))}
                  </p>
                )}
                {i.status === 'PAID' && (
                  <p className="text-xs text-emerald-600">
                    Paid {i.paidAt ? formatDate(i.paidAt) : ''}
                    {i.paidMode ? ` · ${i.paidMode}` : ''}
                    {i.paidRef ? <span data-no-i18n>{` · ${i.paidRef}`}</span> : ''}
                  </p>
                )}
              </div>
              {i.privacyRestricted && <p className="text-xs text-muted">Property details are restricted by the current access grant.</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setPayments(i)}>
                  <FileText className="size-4" /> Payments
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!i.privacyRestricted}
                  onClick={async () => {
                    const d = await api<any>(`/broker/invoices/${i.id}`);
                    await navigator.clipboard.writeText(d.link);
                    toast.success('Link copy हो गया');
                  }}
                >
                  <Copy className="size-4" /> Link
                </Button>
                {i.status !== 'DRAFT' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!!i.privacyRestricted}
                    onClick={async () => {
                      try {
                        const record = await api<any>(`/broker/invoices/${i.id}`);
                        const token = new URL(record.link).pathname.split('/').pop();
                        window.open(`${API_URL}/api/public/invoices/${encodeURIComponent(token || '')}/pdf?lang=${lang ?? 'en'}`, '_blank', 'noopener');
                      } catch (error) {
                        toast.error(errorMessage(error));
                      }
                    }}
                  >
                    <FileText className="size-4" /> PDF
                  </Button>
                )}
                {i.status === 'SENT' && (
                  <>
                    <Button size="sm" variant="secondary" disabled={!!i.privacyRestricted || !canSend} onClick={() => send(i.id)}>
                      <Send className="size-4" /> भेजें
                    </Button>
                    {canUpdateFinance && (
                      <Button size="sm" onClick={() => setPaying(i)}>
                        <CheckCircle2 className="size-4" /> Paid
                      </Button>
                    )}
                  </>
                )}
                {(i.status === 'SENT' || i.status === 'DRAFT') && (
                  <>
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          if (!pushRouteView({ 'invoices.editing': i.id })) setEditingId(i.id);
                        }}
                      >
                        Edit
                      </Button>
                    )}
                    {canCancel && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={cancel.isPending}
                        onClick={() => {
                          if (window.confirm(`${t(`Cancel invoice ${i.number}?`)} ${t('The invoice will remain in your history.')}`)) cancel.mutate(i.id);
                        }}
                      >
                        Cancel invoice
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {list.data && list.data.totalPages > 1 && (
        <div className="my-4 flex items-center justify-between gap-3">
          <Button variant="secondary" disabled={page <= 1 || list.isFetching} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted">
            Page {page} / {list.data.totalPages} · {list.data.total} invoices
          </span>
          <Button variant="secondary" disabled={page >= list.data.totalPages || list.isFetching} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
      <PaymentSettings open={settingsOpen} data={settings.data} onClose={() => setSettingsOpen(false)} />
      <MarkPaid key={paying?.id ?? 'closed'} inv={paying} onClose={() => setPaying(null)} />
      {payments && (
        <InvoicePayments
          key={`${user?.id}:${user?.organization?.id}:${payments.id}`}
          invoice={payments}
          canReport={hasDelegatedAccess(user, 'deals', 'view', 'edit')}
          canReview={canEdit}
          close={() => setPayments(null)}
        />
      )}
      <AnalyticsInvoiceFocus key={scope} scope={scope} canReport={canUpdateFinance} canReview={canEdit} />
      {editing && (
        <EditInvoice
          key={editing.id}
          invoice={editing}
          close={() => {
            if (hasPreviousPage({ samePath: true })) window.history.back();
            else setEditingId(null);
          }}
        />
      )}
    </div>
  );
}

/** A direct authenticated lookup finds invoices outside the current page/status without changing the list. */
function AnalyticsInvoiceFocus({ scope, canReport, canReview }: { scope: string; canReport: boolean; canReview: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const record = params.get('record');
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (!record) setDismissed(null);
  }, [record]);
  const open = !!record && dismissed !== record;
  const permitted = !!user && hasDelegatedAccess(user, 'deals', 'view');
  const query = useQuery({
    queryKey: ['invoice-record-focus', scope, record],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: () => api<{ id: string; number: string; status: string; privacyRestricted?: boolean }>(`/broker/invoices/${encodeURIComponent(record!)}`),
    enabled: open && permitted,
  });
  const close = () => {
    setDismissed(record);
    const next = new URLSearchParams(params.toString());
    next.delete('record');
    router.replace(`/broker/invoices${next.size ? `?${next}` : ''}`, { scroll: false });
  };
  if (!open) return null;
  if (query.data && permitted)
    return <InvoicePayments key={`${scope}:${record}`} invoice={query.data} canReport={canReport} canReview={canReview} close={close} />;
  return (
    <Dialog
      open
      title="Invoice details"
      onOpenChange={(value) => {
        if (!value) close();
      }}
      footer={
        <Button variant="secondary" onClick={close}>
          Back to invoices
        </Button>
      }
    >
      {!permitted ? (
        <p role="alert">Access restricted</p>
      ) : query.isError ? (
        <ApiErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <p role="status">Loading invoice…</p>
      )}
    </Dialog>
  );
}

function EditInvoice({
  invoice: initialInvoice,
  close,
}: {
  invoice: { id: string; number: string; dueDate?: string; notes?: string; updatedAt?: string; privacyRestricted?: boolean };
  close: () => void;
}) {
  const { t, lang } = useI18n();
  const [invoice] = useState(initialInvoice);
  const restricted = !!(initialInvoice.privacyRestricted || invoice.privacyRestricted);
  const [dueDate, setDueDate] = useState(invoice.dueDate?.slice(0, 10) ?? '');
  const [notes, setNotes] = useState(invoice.notes ?? '');
  const [saved, setSaved] = useState(false);
  const dirty = dueDate !== (invoice.dueDate?.slice(0, 10) ?? '') || notes !== (invoice.notes ?? '');
  const draft = useFormDraft(`invoice:edit:${invoice.id}`, { dueDate, notes }, dirty, invoice.updatedAt ?? null, (value) => {
    setDueDate(value.dueDate);
    setNotes(value.notes);
  });
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const save = useApiMutation(
    () =>
      patch(`/broker/invoices/${invoice.id}`, {
        dueDate: dueDate || null,
        ...(!restricted ? { notes: notes || null } : {}),
        ...(invoice.updatedAt ? { expectedUpdatedAt: invoice.updatedAt } : {}),
      }),
    {
      success: 'Invoice updated',
      invalidate: [['invoices']],
      onSuccess: () => {
        setSaved(true);
        void draft
          .clear()
          .finally(() => {
            if (active.current) close();
          })
          .catch(() => undefined);
      },
    },
  );
  return (
    <Dialog
      open
      title={`Edit invoice ${invoice.number}`}
      onOpenChange={(open) => {
        if (!open && !save.isPending && !saved && (!dirty || window.confirm(t('Keep this local draft and close?')))) close();
      }}
      footer={
        <Button loading={save.isPending} disabled={save.isPending || saved || !validInvoiceDueDate(dueDate)} onClick={() => save.mutate(undefined)}>
          Save
        </Button>
      }
    >
      <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="space-y-3">
        <FormDraftNotice
          draft={draft}
          details={
            <div className="space-y-2">
              <p>{draft.savedDraft?.value.dueDate}</p>
              {!restricted && (
                <p className="whitespace-pre-wrap break-words" data-no-i18n>
                  {draft.savedDraft?.value.notes}
                </p>
              )}
            </div>
          }
        />
        {restricted && <p className="text-sm text-muted">Property details are restricted by the current access grant.</p>}
        <Field label="Due date">
          <Input disabled={save.isPending || saved} type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </Field>
        <Field label="Notes">
          <Textarea
            disabled={save.isPending || saved || restricted}
            value={restricted ? '' : notes}
            maxLength={1000}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </Dialog>
  );
}

export function InvoiceCreatePage() {
  return (
    <Suspense>
      <CreateInvoice />
    </Suspense>
  );
}

function CreateInvoice() {
  const { lang } = useI18n();
  const dealId = useSearchParams().get('deal');
  const { user } = useAuth();
  const canCreate = hasDelegatedAccess(user, 'deals', 'view', 'create');
  const router = useRouter();
  const onClose = useGoBack('/broker/invoices');
  const deals = useQuery({ queryKey: ['deals-for-invoice'], queryFn: () => api<any[]>('/deals') });
  const [f, setF] = useState({ dealId: dealId ?? '', clientName: '', clientPhone: '', clientEmail: '', gstPct: '0', dueDate: '', notes: '' });
  const [items, setItems] = useState([{ description: 'Brokerage', amount: '' }]);
  const previousAuto = useRef(emptyInvoiceAutoFields());
  const dirty =
    f.dealId !== (dealId ?? '') ||
    f.clientName !== previousAuto.current.clientName ||
    f.clientPhone !== previousAuto.current.clientPhone ||
    !!f.clientEmail ||
    f.gstPct !== '0' ||
    !!f.dueDate ||
    !!f.notes ||
    JSON.stringify(items) !== JSON.stringify(previousAuto.current.items);
  const draft = useFormDraft(`invoice:new:${dealId ?? 'unlinked'}`, { f, items, autofill: previousAuto.current }, dirty, null, (value) => {
    previousAuto.current = value.autofill;
    setF(value.f);
    setItems(value.items);
  });
  const selectedDeal = deals.data?.find((entry: any) => entry.id === f.dealId);
  useEffect(() => {
    if (f.dealId && !selectedDeal) return;
    const result = nextInvoiceAutoFields({ clientName: f.clientName, clientPhone: f.clientPhone, items }, previousAuto.current, selectedDeal);
    previousAuto.current = result.next;
    setF((current) => ({ ...current, clientName: result.fields.clientName, clientPhone: result.fields.clientPhone }));
    setItems(result.fields.items);
  }, [f.dealId, selectedDeal?.id]); // Text edits never re-trigger autofill.
  const valid = canCreate && validInvoiceCreate(f, items, !!selectedDeal);
  const [saved, setSaved] = useState(false);
  const save = useApiMutation(
    () => {
      if (!valid) throw new Error('Check the invoice details before saving.');
      return post('/broker/invoices', {
        dealId: f.dealId || undefined,
        clientName: f.clientName,
        useLeadContactDefaults: false,
        clientPhone: f.clientPhone || null,
        clientEmail: f.clientEmail || null,
        gstPct: Number(f.gstPct),
        dueDate: f.dueDate || undefined,
        notes: f.notes || undefined,
        items: items.map((i) => ({ description: i.description.trim(), amount: Number(i.amount) })),
      });
    },
    {
      success: 'Invoice बन गया',
      invalidate: [['invoices']],
      onSuccess: () => {
        setSaved(true);
        void draft
          .clear()
          .finally(onClose)
          .catch(() => undefined);
      },
    },
  );
  if (!canCreate)
    return (
      <>
        <PageHeader title="New invoice" />
        <Empty title="Access restricted" text="Ask your Broker Admin for permission." />
      </>
    );
  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="space-y-5">
      <PageHeader
        title="New invoice"
        actions={
          <BackButton href="/broker/invoices" variant="secondary">
            Back to invoices
          </BackButton>
        }
      />
      <FormDraftNotice
        draft={draft}
        details={
          <div className="space-y-2">
            <p className="break-words" data-no-i18n>
              {draft.savedDraft?.value.f.clientName}
            </p>
            <p data-no-i18n>{draft.savedDraft?.value.f.dueDate}</p>
            {draft.savedDraft?.value.items.map((item, index) => (
              <p key={index} className="break-words" data-no-i18n>
                {item.description} · ₹{item.amount}
              </p>
            ))}
            <p className="whitespace-pre-wrap break-words" data-no-i18n>
              {draft.savedDraft?.value.f.notes}
            </p>
          </div>
        }
      />
      <section className="workspace-editor-panel card space-y-5 p-4 sm:p-4">
        <fieldset disabled={save.isPending || saved} className="space-y-4">
          <Field label="Deal (optional)">
            <Select value={f.dealId} onChange={(e) => setF({ ...f, dealId: e.target.value })}>
              <option value="">— बिना deal —</option>
              {(deals.data ?? []).map((d: any) => (
                <option key={d.id} value={d.id}>
                  {d.title} · {formatINR(d.dealValue)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Client का नाम" required>
              <Input value={f.clientName} onChange={(e) => setF({ ...f, clientName: e.target.value })} />
            </Field>
            <Field label="Mobile">
              <Input inputMode="tel" value={f.clientPhone} onChange={(e) => setF({ ...f, clientPhone: e.target.value })} />
            </Field>
            <Field label="Email">
              <Input type="email" value={f.clientEmail} onChange={(e) => setF({ ...f, clientEmail: e.target.value })} />
            </Field>
          </div>
          <div className="space-y-2">
            {items.map((it, idx) => (
              <div key={idx} className="flex gap-2">
                <Input
                  className="flex-1"
                  placeholder="Description"
                  value={it.description}
                  onChange={(e) => setItems(items.map((x, j) => (j === idx ? { ...x, description: e.target.value } : x)))}
                />
                <Input
                  className="w-36"
                  inputMode="numeric"
                  placeholder="₹"
                  value={it.amount}
                  onChange={(e) => setItems(items.map((x, j) => (j === idx ? { ...x, amount: e.target.value } : x)))}
                />
                {items.length > 1 && (
                  <Button variant="ghost" size="sm" onClick={() => setItems(items.filter((_, j) => j !== idx))}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>
            ))}
            <Button size="xs" variant="ghost" disabled={items.length >= 20} onClick={() => setItems([...items, { description: '', amount: '' }])}>
              <Plus className="size-3.5" /> Item
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="GST %">
              <Select value={f.gstPct} onChange={(e) => setF({ ...f, gstPct: e.target.value })}>
                <option value="0">No GST</option>
                <option value="18">18%</option>
              </Select>
            </Field>
            <Field label="Due date">
              <Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Field>
        </fieldset>
        <Button onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={!valid || save.isPending || saved}>
          Create invoice
        </Button>
      </section>
    </div>
  );
}

function PaymentSettings({ open, data, onClose }: { open: boolean; data: any; onClose: () => void }) {
  const [f, setF] = useState({ upiId: '', upiName: '', invoicePrefix: '', weeklyReport: true });
  useEffect(() => {
    if (data)
      setF({ upiId: data.upiId ?? '', upiName: data.upiName ?? '', invoicePrefix: data.invoicePrefix ?? '', weeklyReport: data.weeklyReport !== false });
  }, [data]);
  const save = useApiMutation(() => patch('/broker/payment-settings', f), { success: 'Saved', invalidate: [['payment-settings']], onSuccess: () => onClose() });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title="UPI & invoice settings"
      footer={
        <Button onClick={() => save.mutate(undefined)} loading={save.isPending}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="UPI ID" hint="जैसे sharmarealty@okicici — client का पैसा सीधे इसी पर आएगा">
          <Input value={f.upiId} onChange={(e) => setF({ ...f, upiId: e.target.value.trim() })} />
        </Field>
        <Field label="UPI पर दिखने वाला नाम">
          <Input value={f.upiName} onChange={(e) => setF({ ...f, upiName: e.target.value })} />
        </Field>
        <Field label="Invoice number prefix" hint="जैसे SR → SR-0001">
          <Input value={f.invoicePrefix} onChange={(e) => setF({ ...f, invoicePrefix: e.target.value.toUpperCase() })} />
        </Field>
        <label className="flex items-center gap-3 rounded-xl border border-line px-4 py-3">
          <Switch checked={f.weeklyReport} onCheckedChange={(x) => setF({ ...f, weeklyReport: x })} />
          <span className="text-sm font-medium">हर सोमवार हफ़्ते की report (leads, visits, deals)</span>
        </label>
      </div>
    </Dialog>
  );
}

function MarkPaid({ inv, onClose }: { inv: any; onClose: () => void }) {
  const [f, setF] = useState({ paidMode: 'UPI', paidRef: '' });
  const save = useApiMutation(() => patch(`/broker/invoices/${inv.id}`, { status: 'PAID', ...f }), {
    success: 'Paid mark हुआ',
    invalidate: [['invoices'], ['deals']],
    onSuccess: () => onClose(),
  });
  return (
    <Dialog
      open={!!inv}
      onOpenChange={(v) => !v && !save.isPending && onClose()}
      title={`${inv?.number ?? ''} — payment मिला`}
      footer={
        <Button onClick={() => save.mutate(undefined)} loading={save.isPending}>
          Paid mark करें
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="कैसे मिला">
          <Select disabled={save.isPending} value={f.paidMode} onChange={(e) => setF({ ...f, paidMode: e.target.value })}>
            {['UPI', 'Cash', 'Bank transfer', 'Cheque'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </Field>
        <Field label="Reference (UTR / cheque no.)">
          <Input disabled={save.isPending} value={f.paidRef} onChange={(e) => setF({ ...f, paidRef: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

export function InvoicesPage() {
  return (
    <Suspense>
      <InvoicesInner />
    </Suspense>
  );
}
