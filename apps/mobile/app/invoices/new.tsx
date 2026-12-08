import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2, X } from 'lucide-react-native';
import { formatINR, hasDelegatedAccess } from '@brokeriq/shared';
import { api, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { useFormDraft } from '@/lib/use-form-draft';
import { FormDraftNotice } from '@/components/form-draft-notice';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import {
  applyInvoiceAutofill,
  invoiceDraftBody,
  invoiceDraftDirty,
  invoiceFormState,
  selectInvoiceDeal,
  validInvoiceDate,
  validInvoiceDraft,
  type InvoiceDeal,
  type InvoiceDraft,
} from '@/lib/invoice-form';
import { goBack } from '@/lib/navigation';
import { useTheme } from '@/lib/theme';
import { Button, Chip, ErrorView, IconBtn, Input, Loader, PressableScale, Row, Sheet, Txt } from '@/ui';
import { BrokerScreen, NativeCard } from '@/launch/screen';

export default function NewInvoice() {
  const { deal } = useLocalSearchParams<{ deal?: string }>();
  const { user } = useAuth();
  const { c } = useTheme();
  const canCreate = hasDelegatedAccess(user, 'deals', 'view', 'create');
  const [state, setState] = useState(() => invoiceFormState(deal));
  const [saved, setSaved] = useState(false);
  const draft = useFormDraft(`invoice:new:${deal ?? 'unlinked'}`, state, invoiceDraftDirty(state), null, setState);
  useUnsavedChanges(!saved && invoiceDraftDirty(state));
  useEffect(() => {
    if (saved) goBack('/invoices');
  }, [saved]);
  const [choosing, setChoosing] = useState(false),
    [search, setSearch] = useState('');
  const deals = useQuery({ queryKey: ['deals', 'all'], queryFn: () => api<InvoiceDeal[]>('/deals') });
  const f = state.draft,
    items = f.items;
  const chosen = deals.data?.find((item) => item.id === f.dealId);
  useEffect(() => {
    if (chosen) setState((current) => (current.autofill ? current : applyInvoiceAutofill(current, chosen)));
  }, [chosen?.id]);
  const total = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * (1 + (Number(f.gstPct) || 0) / 100);
  const validDate = validInvoiceDate(f.dueDate);
  const valid = canCreate && validInvoiceDraft(f, !!chosen);
  const save = useApiMutation(() => post('/broker/invoices', invoiceDraftBody(f)), {
    success: 'Invoice बन गया',
    invalidate: [['invoices']],
    onSuccess: () => {
      setSaved(true);
      void draft.clear().catch(() => undefined);
    },
  });
  const busy = save.isPending || saved;
  function field<K extends Exclude<keyof InvoiceDraft, 'items'>>(key: K, value: InvoiceDraft[K]) {
    if (!busy) setState((current) => ({ ...current, draft: { ...current.draft, [key]: value } }));
  }
  function itemChange(index: number, key: 'description' | 'amount', value: string) {
    if (!busy)
      setState((current) => ({
        ...current,
        draft: { ...current.draft, items: current.draft.items.map((item, i) => (i === index ? { ...item, [key]: value } : item)) },
      }));
  }
  function selectDeal(value: InvoiceDeal | null) {
    if (busy) return;
    setState((current) => selectInvoiceDeal(current, value));
    setChoosing(false);
  }
  return (
    <BrokerScreen title="New invoice" back>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ width: '100%', maxWidth: 760, alignSelf: 'center', padding: 12, gap: 12, paddingBottom: 32 }}
      >
        <FormDraftNotice
          draft={draft}
          details={
            <View style={{ gap: 6 }}>
              <Txt translate={false}>{draft.savedDraft?.value.draft.clientName}</Txt>
              <Txt translate={false}>{draft.savedDraft?.value.draft.dueDate}</Txt>
              {draft.savedDraft?.value.draft.items.map((item, index) => (
                <Txt translate={false} key={index}>
                  {item.description} · ₹{item.amount}
                </Txt>
              ))}
              <Txt translate={false}>{draft.savedDraft?.value.draft.notes}</Txt>
            </View>
          }
        />
        <NativeCard style={{ gap: 10 }}>
          <Txt v="title">Client & deal</Txt>
          <Row>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt v="caption" color="muted">
                Deal (optional)
              </Txt>
              <Txt translate={false}>{chosen?.title || 'No linked deal'}</Txt>
            </View>
            <Button title="Choose" accessibilityLabel="Choose linked deal" variant="ghost" size="sm" disabled={busy} onPress={() => setChoosing(true)} />
            {!!f.dealId && (
              <IconBtn accessibilityLabel="Clear linked deal" disabled={busy} onPress={() => selectDeal(null)}>
                <X size={18} color={c.muted} />
              </IconBtn>
            )}
          </Row>
          {f.dealId && deals.isError && <ErrorView error={deals.error} />}
          {f.dealId && !chosen && deals.isPending && <Loader />}
          {f.dealId && !chosen && !deals.isPending && !deals.isError && (
            <Txt color="danger">The linked deal is unavailable. Choose another deal or clear the link.</Txt>
          )}
          <Input label="Client का नाम" value={f.clientName} maxLength={80} editable={!busy} onChangeText={(value) => field('clientName', value)} />
          <Input label="Client mobile" value={f.clientPhone} editable={!busy} onChangeText={(value) => field('clientPhone', value)} keyboardType="phone-pad" />
          <Input
            label="Client email"
            value={f.clientEmail}
            editable={!busy}
            onChangeText={(value) => field('clientEmail', value)}
            keyboardType="email-address"
            autoCapitalize="none"
          />
        </NativeCard>
        <NativeCard style={{ gap: 10 }}>
          <Txt v="title">Invoice items</Txt>
          {items.map((item, index) => (
            <View key={index} style={{ gap: 8, borderBottomColor: c.line, borderBottomWidth: index < items.length - 1 ? 1 : 0, paddingBottom: 8 }}>
              <Input
                label={`Description ${index + 1}`}
                value={item.description}
                maxLength={160}
                editable={!busy}
                onChangeText={(value) => itemChange(index, 'description', value)}
              />
              <Row>
                <Input
                  containerStyle={{ flex: 1 }}
                  label="Amount (₹)"
                  value={item.amount}
                  keyboardType="decimal-pad"
                  editable={!busy}
                  onChangeText={(value) => itemChange(index, 'amount', value)}
                />
                {items.length > 1 && (
                  <IconBtn
                    accessibilityLabel={`Remove item ${index + 1}`}
                    disabled={busy}
                    onPress={() => {
                      if (!busy) setState((current) => ({ ...current, draft: { ...current.draft, items: current.draft.items.filter((_, i) => i !== index) } }));
                    }}
                  >
                    <Trash2 size={18} color={c.danger} />
                  </IconBtn>
                )}
              </Row>
            </View>
          ))}
          <Row>
            <Button
              title="Add item"
              size="sm"
              variant="ghost"
              disabled={busy || items.length >= 20}
              icon={<Plus size={16} color={c.brand} />}
              onPress={() => {
                if (!busy)
                  setState((current) => ({ ...current, draft: { ...current.draft, items: [...current.draft.items, { description: '', amount: '' }] } }));
              }}
            />
          </Row>
          <Input label="GST %" value={f.gstPct} keyboardType="decimal-pad" editable={!busy} onChangeText={(value) => field('gstPct', value)} />
          <Row>
            <Chip label="No GST" disabled={busy} active={f.gstPct === '0'} onPress={() => field('gstPct', '0')} />
            <Chip label="GST 18%" disabled={busy} active={f.gstPct === '18'} onPress={() => field('gstPct', '18')} />
          </Row>
          <Txt v="bodyStrong">Total · {formatINR(total)}</Txt>
        </NativeCard>
        <NativeCard style={{ gap: 10 }}>
          <Input
            label="Due date"
            dateMode="date"
            placeholder="YYYY-MM-DD"
            value={f.dueDate}
            editable={!busy}
            onChangeText={(value) => field('dueDate', value)}
            error={!validDate ? 'Enter a valid date' : undefined}
          />
          <Input label="Notes" multiline maxLength={1000} value={f.notes} editable={!busy} onChangeText={(value) => field('notes', value)} />
        </NativeCard>
        <Row style={{ justifyContent: 'flex-end' }}>
          <Button
            title="Create invoice"
            access={canCreate}
            loading={save.isPending}
            disabled={busy || !valid}
            onPress={() => {
              if (!busy && valid) save.mutate(undefined);
            }}
          />
        </Row>
      </ScrollView>
      <Sheet
        open={choosing}
        onClose={() => {
          if (!busy) setChoosing(false);
        }}
        title="Link a deal"
      >
        <Input label="Search deals" value={search} editable={!busy} onChangeText={setSearch} />
        <Button title="No linked deal" variant="ghost" size="sm" disabled={busy} onPress={() => selectDeal(null)} />
        {deals.isError ? (
          <ErrorView error={deals.error} />
        ) : deals.isPending ? (
          <Loader />
        ) : (
          deals.data
            ?.filter((item) => item.title.toLowerCase().includes(search.toLowerCase()))
            .map((item) => (
              <PressableScale
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                disabled={busy}
                style={{ minHeight: 48, paddingVertical: 8 }}
                onPress={() => selectDeal(item)}
              >
                <Txt translate={false}>{item.title}</Txt>
              </PressableScale>
            ))
        )}
      </Sheet>
    </BrokerScreen>
  );
}
