import { useFormDraft } from '@/lib/use-form-draft';
import { FormDraftNotice } from '@/components/form-draft-notice';
import { useLang } from '@/lib/lang';
import { alert, useT } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, Share, View } from 'react-native';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { FileText, Plus, Send, CheckCircle2, Link2, Pencil, Trash2 } from 'lucide-react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { BrokerScreen } from '@/launch/screen';
import { InvoicePayments } from '@/components/invoice-payments';
import { CompactActionRail } from '@/components/compact-action-rail';
import { formatINR, hasDelegatedAccess } from '@brokeriq/shared';
import { accountScope, api, API_URL, captureAccountContext, patch, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError, useApiMutation } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { Badge, Button, Card, Chip, Empty, ErrorView, IconBtn, Input, Loader, Row, Segmented, Sheet, Txt } from '@/ui';

const TONE: Record<string, string> = { SENT: '#F59E0B', PAID: '#10B981', CANCELLED: '#94A3B8', DRAFT: '#64748B' };

/** Brokerage invoices paid straight to the firm's UPI; the broker marks them paid. */
export default function Invoices() {
  const { c } = useTheme();
  const t = useT();
  const language = useLang((state) => state.lang) ?? 'en';
  const { user, isBrokerAdmin } = useAuth();
  const scope = accountScope(user ?? undefined);
  const owner = captureAccountContext();
  const { record } = useLocalSearchParams<{ record?: string }>();
  const focusId = typeof record === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(record) ? record : null;
  const focusKey = focusId ? `${scope}:${focusId}` : null;
  const [dismissedFocus, setDismissedFocus] = useState<string | null>(null);
  const focusOpen = !!focusKey && dismissedFocus !== focusKey;
  const closeFocus = () => {
    setDismissedFocus(focusKey);
    router.setParams({ record: undefined });
  };
  const focused = useQuery({
    queryKey: ['invoice-focus', scope, focusId],
    queryFn: () =>
      api<{ id: string; number: string; status: string; privacyRestricted?: boolean }>(`/broker/invoices/${encodeURIComponent(focusId!)}`, {
        ownerContext: owner,
      }),
    enabled: focusOpen,
    staleTime: 0,
  });

  const mayManage = isBrokerAdmin || user?.role === 'SUB_BROKER_ADMIN';
  const canEdit = mayManage && hasDelegatedAccess(user, 'deals', 'view', 'edit');
  const canCancel = mayManage && hasDelegatedAccess(user, 'deals', 'view', 'delete');
  const canUpdateFinance = hasDelegatedAccess(user, 'deals', 'view', 'edit');
  const canSend = hasDelegatedAccess(user, 'deals', 'view', 'send');
  const [status, setStatus] = useState('');
  const [upi, setUpi] = useState(false);
  const [payments, setPayments] = useState<any>(null);
  const [paying, setPaying] = useState<any>(null);
  const [paidMode, setPaidMode] = useState('UPI');
  const [paidRef, setPaidRef] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['invoices', scope, status],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<{ items: any[]; total: number; pendingTotal: number; totalPages: number }>(
        `/broker/invoices?paginated=true&page=${pageParam}&pageSize=50${status ? `&status=${status}` : ''}`,
        { ownerContext: owner },
      ),
    getNextPageParam: (last, _pages, current) => (current < last.totalPages ? current + 1 : undefined),
  });
  const invoices = list.data?.pages.flatMap((p) => p.items) ?? [];
  const editing = canEdit && invoices.find(({ id, status }) => id === editingId && (status === 'DRAFT' || status === 'SENT'));
  const settings = useQuery({ queryKey: ['payment-settings', scope], queryFn: () => api<any>('/broker/payment-settings', { ownerContext: owner }) });
  useEffect(() => {
    setDismissedFocus(null);
    setPayments(null);
    setPaying(null);
    setEditingId(null);
    setUpi(false);
  }, [scope]);
  const paid = useApiMutation((id: string) => patch(`/broker/invoices/${id}`, { status: 'PAID', paidMode, paidRef: paidRef || null }), {
    success: 'Paid mark हुआ',
    invalidate: [['invoices'], ['deals'], ['invoice-payments']],
    onSuccess: () => setPaying(null),
  });
  const cancel = useApiMutation((id: string) => patch(`/broker/invoices/${id}`, { status: 'CANCELLED' }), {
    success: 'Invoice cancelled',
    invalidate: [['invoices']],
  });
  const send = async (id: string) => {
    try {
      const r = await post<any>(`/broker/invoices/${id}/send`);
      if (r.whatsapp || r.email) toast.success('Invoice भेजा गया');
      else await Share.share({ message: r.text });
    } catch (e) {
      showError(e);
    }
  };
  return (
    <BrokerScreen
      title="Invoices"
      back
      toolbar={
        <IconBtn accessibilityLabel="New invoice" access={hasDelegatedAccess(user, 'deals', 'view', 'create')} onPress={() => router.push('/invoices/new')}>
          <Plus size={22} color={c.brand} />
        </IconBtn>
      }
    >
      <ScrollView contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 32 }}>
        <Row>
          <Button title="Deals" size="sm" variant="ghost" onPress={() => router.push('/deals')} />
          <Txt v="caption" color="muted" style={{ flex: 1 }}>
            Client सीधे आपके UPI पर pay करता है
          </Txt>
        </Row>
        {settings.data && !settings.data.upiId && (
          <Card style={{ padding: 12, borderColor: c.warning }} onPress={isBrokerAdmin ? () => setUpi(true) : undefined}>
            <Txt v="small">अपना UPI ID जोड़ें ताकि invoice पर "UPI से pay करें" दिखे।{isBrokerAdmin ? ' (Tap करें)' : ''}</Txt>
          </Card>
        )}
        {settings.data?.upiId && (
          <Txt
            v="caption"
            color="brand"
            onPress={() => (isBrokerAdmin ? setUpi(true) : toast.info('Ask your Broker Admin for permission to update payment settings.'))}
          >{`UPI: ${settings.data.upiId} · बदलें`}</Txt>
        )}
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'SENT', label: 'Pending' },
            { value: 'PAID', label: 'Paid' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ]}
        />
        {list.isError ? (
          <Empty title="Invoices लोड नहीं हुए" action={<Button title="Retry" onPress={() => list.refetch()} />} />
        ) : list.isLoading ? (
          <Loader />
        ) : !invoices.length ? (
          <Empty
            icon={<FileText size={26} color={c.brand} />}
            title="अभी कोई invoice नहीं"
            action={<Button title="Invoice बनाएँ" onPress={() => router.push('/invoices/new')} />}
          />
        ) : (
          invoices.map((i) => (
            <Card key={i.id} style={{ padding: 14, gap: 6, marginTop: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt v="bodyStrong">{i.number}</Txt>
                <Badge label={i.status === 'SENT' ? 'Pending' : i.status} color={TONE[i.status]} />
              </Row>
              <Txt v="small" translate={false}>{`${i.privacyRestricted ? t('Client') : i.clientName} · ${formatINR(i.total)}`}</Txt>
              {i.paidAmount > 0 && i.status !== 'PAID' && (
                <Txt v="caption" color="muted">
                  Received {formatINR(i.paidAmount)} · Outstanding {formatINR(i.outstandingAmount ?? Math.max(0, i.total - i.paidAmount))}
                </Txt>
              )}
              {i.privacyRestricted && (
                <Txt v="caption" color="muted">
                  Property details are restricted by the current access grant.
                </Txt>
              )}
              <CompactActionRail
                accessibilityLabel="Invoice actions"
                actions={[
                  { key: 'payments', label: 'Payments', icon: <FileText size={17} color={c.brand} />, onPress: () => setPayments(i) },
                  ...(i.status === 'SENT'
                    ? [
                        {
                          key: 'send',
                          disabled: !!i.privacyRestricted || !canSend,
                          label: 'Send',
                          accessibilityLabel: 'Send invoice',
                          icon: <Send size={17} color={c.brand} />,
                          onPress: () => void send(i.id),
                        },
                        ...(canUpdateFinance
                          ? [
                              {
                                key: 'paid',
                                label: 'Paid',
                                accessibilityLabel: 'Confirm invoice paid',
                                icon: <CheckCircle2 size={17} color={c.success} />,
                                onPress: () => {
                                  setPaying(i);
                                  setPaidMode('UPI');
                                  setPaidRef('');
                                },
                              },
                            ]
                          : []),
                        {
                          key: 'link',
                          disabled: !!i.privacyRestricted,
                          label: 'Link',
                          icon: <Link2 size={17} color={c.brand} />,
                          onPress: () => {
                            void api<any>(`/broker/invoices/${i.id}`)
                              .then((record) => Linking.openURL(record.link))
                              .catch(showError);
                          },
                        },
                      ]
                    : []),
                  ...(i.status !== 'DRAFT'
                    ? [
                        {
                          key: 'pdf',
                          disabled: !!i.privacyRestricted,
                          label: 'PDF',
                          accessibilityLabel: 'Open invoice PDF',
                          icon: <FileText size={17} color={c.brand} />,
                          onPress: () => {
                            void api<any>(`/broker/invoices/${i.id}`)
                              .then((record) => {
                                const token = new URL(record.link).pathname.split('/').pop();
                                return Linking.openURL(
                                  `${API_URL.replace(/\/api$/, '')}/api/public/invoices/${encodeURIComponent(token || '')}/pdf?lang=${language}`,
                                );
                              })
                              .catch(showError);
                          },
                        },
                      ]
                    : []),
                  ...((i.status === 'SENT' || i.status === 'DRAFT') && canEdit
                    ? [
                        {
                          key: 'edit',
                          label: 'Edit',
                          accessibilityLabel: 'Edit invoice',
                          icon: <Pencil size={17} color={c.brand} />,
                          onPress: () => setEditingId(i.id),
                        },
                      ]
                    : []),
                  ...((i.status === 'SENT' || i.status === 'DRAFT') && canCancel
                    ? [
                        {
                          key: 'cancel',
                          label: 'Cancel',
                          accessibilityLabel: 'Cancel invoice',
                          disabled: cancel.isPending,
                          icon: <Trash2 size={17} color={c.danger} />,
                          onPress: () =>
                            alert(`Cancel invoice ${i.number}?`, 'The invoice will remain in your history.', [
                              { text: 'Keep invoice', style: 'cancel' },
                              { text: 'Cancel invoice', style: 'destructive', onPress: () => cancel.mutate(i.id) },
                            ]),
                        },
                      ]
                    : []),
                ]}
              />
            </Card>
          ))
        )}
        {list.hasNextPage && <Button title="Load more" loading={list.isFetchingNextPage} onPress={() => list.fetchNextPage()} />}
      </ScrollView>
      <UpiSheet open={upi} data={settings.data} onClose={() => setUpi(false)} />
      {focusOpen && (focused.isError || !focused.data) && (
        <Sheet open onClose={closeFocus} title="Invoice">
          <View style={{ gap: 10 }}>{focused.isError ? <ErrorView error={focused.error} onRetry={() => focused.refetch()} /> : <Loader />}</View>
        </Sheet>
      )}
      {focusOpen && !focused.isError && focused.data && (
        <InvoicePayments
          key={`focus:${scope}:${focused.data.id}`}
          invoice={focused.data}
          canReport={hasDelegatedAccess(user, 'deals', 'view', 'edit')}
          canReview={canEdit}
          close={closeFocus}
        />
      )}
      {payments && (
        <InvoicePayments
          key={`${user?.id}:${user?.organization?.id}:${payments.id}`}
          invoice={payments}
          canReport={hasDelegatedAccess(user, 'deals', 'view', 'edit')}
          canReview={canEdit}
          close={() => setPayments(null)}
        />
      )}
      <Sheet
        open={!!paying}
        title="Confirm received payment"
        onClose={() => {
          if (!paid.isPending) setPaying(null);
        }}
      >
        <View style={{ gap: 10 }}>
          <Txt>
            {paying?.number} · {formatINR(paying?.outstandingAmount ?? paying?.total ?? 0)}
          </Txt>
          <Txt v="caption" color="muted">
            Confirm receipt in the firm’s account before marking this invoice paid.
          </Txt>
          <Row wrap>
            {['UPI', 'Cash', 'Bank transfer', 'Cheque'].map((mode) => (
              <Chip key={mode} label={mode} disabled={paid.isPending} active={paidMode === mode} onPress={() => setPaidMode(mode)} />
            ))}
          </Row>
          <Input editable={!paid.isPending} label="Reference" maxLength={80} value={paidRef} onChangeText={setPaidRef} />
          <Button title="Confirm paid" loading={paid.isPending} onPress={() => paying && paid.mutate(paying.id)} />
        </View>
      </Sheet>
      {editing && <EditInvoiceSheet key={editing.id} invoice={editing} close={() => setEditingId((id) => (id === editing.id ? null : id))} />}
    </BrokerScreen>
  );
}

function EditInvoiceSheet({
  invoice: initialInvoice,
  close,
}: {
  invoice: { id: string; number: string; dueDate?: string; notes?: string; updatedAt?: string; privacyRestricted?: boolean };
  close: () => void;
}) {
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
  const validDueDate = !dueDate || (Number.isFinite(Date.parse(dueDate)) && new Date(dueDate).toISOString().slice(0, 10) === dueDate);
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
          .finally(close)
          .catch(() => undefined);
      },
    },
  );
  return (
    <Sheet
      open
      onClose={() => {
        if (save.isPending || saved) return;
        if (!dirty) return close();
        alert('Keep this local draft and close?', 'Your changes have not been saved.', [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Close', onPress: close },
        ]);
      }}
      title={`Edit invoice ${invoice.number}`}
    >
      <View style={{ gap: 10 }}>
        <FormDraftNotice
          draft={draft}
          details={
            <View style={{ gap: 6 }}>
              <Txt translate={false}>{draft.savedDraft?.value.dueDate}</Txt>
              {!restricted && <Txt translate={false}>{draft.savedDraft?.value.notes}</Txt>}
            </View>
          }
        />
        {restricted && (
          <Txt v="caption" color="muted">
            Property details are restricted by the current access grant.
          </Txt>
        )}
        <Input
          editable={!save.isPending && !saved}
          dateMode="date"
          label="Due date"
          placeholder="YYYY-MM-DD"
          value={dueDate}
          onChangeText={setDueDate}
          maxLength={10}
        />
        <Input
          editable={!save.isPending && !saved && !restricted}
          label="Notes"
          value={restricted ? '' : notes}
          onChangeText={setNotes}
          maxLength={1000}
          multiline
        />
        <Button title="Save" loading={save.isPending} disabled={!validDueDate || save.isPending || saved} onPress={() => save.mutate(undefined)} />
      </View>
    </Sheet>
  );
}

function UpiSheet({ open, data, onClose }: { open: boolean; data: any; onClose: () => void }) {
  const [f, setF] = useState({ upiId: '', upiName: '' });
  useEffect(() => {
    if (data) setF({ upiId: data.upiId ?? '', upiName: data.upiName ?? '' });
  }, [data]);
  const save = useApiMutation(() => patch('/broker/payment-settings', f), { success: 'Saved', invalidate: [['payment-settings']], onSuccess: onClose });
  return (
    <Sheet open={open} onClose={onClose} title="UPI settings">
      <View style={{ gap: 10 }}>
        <Input label="UPI ID" value={f.upiId} onChangeText={(v) => setF({ ...f, upiId: v.trim() })} autoCapitalize="none" hint="जैसे sharmarealty@okicici" />
        <Input label="UPI पर दिखने वाला नाम" value={f.upiName} onChangeText={(v) => setF({ ...f, upiName: v })} />
        <Button title="Save" loading={save.isPending} onPress={() => save.mutate(undefined)} />
      </View>
    </Sheet>
  );
}
