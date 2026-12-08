import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Check, Search, X } from 'lucide-react-native';
import { formatINR, hasDelegatedAccess, type DealInventoryOption } from '@brokeriq/shared';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { api, patch, post, qs } from '@/lib/api';
import { alert } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { goBack } from '@/lib/navigation';
import { dealForm, dealFormCommission, dealPermissions, prepareDealBody, type DealForm, type DealRecord } from '@/lib/deal-form';
import { useTheme } from '@/lib/theme';
import { useFormDraft } from '@/lib/use-form-draft';
import { FormDraftNotice } from '@/components/form-draft-notice';
import { DealInventoryPicker } from '@/components/deal-inventory-picker';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { Button, Empty, ErrorView, IconBtn, Input, Loader, PressableScale, Row, Segmented, Txt } from '@/ui';

type LeadOption = { id: string; name?: string | null; phone?: string };
type ListingOption = { id: string; title: string };

export function NativeDealEditor({ id }: { id?: string }) {
  const { user } = useAuth();
  const allowed = dealPermissions(user);
  const permitted = id ? allowed.edit : allowed.create;
  const list = useQuery({ queryKey: ['deals', 'all'], queryFn: () => api<DealRecord[]>('/deals'), enabled: !!id && permitted });
  const record = list.data?.find((deal) => deal.id === id);
  if (!permitted)
    return (
      <BrokerScreen title={id ? 'Edit deal' : 'New deal'} back>
        <Empty title="Access restricted" text="Ask your Broker Admin for permission." />
      </BrokerScreen>
    );
  if (id && list.isError)
    return (
      <BrokerScreen title="Edit deal" back>
        <ErrorView error={list.error} />
      </BrokerScreen>
    );
  if (id && !record)
    return (
      <BrokerScreen title="Edit deal" back>
        {list.isPending ? <Loader /> : <Empty title="Deal not found" action={<Button title="Back to deals" onPress={() => router.replace('/deals')} />} />}
      </BrokerScreen>
    );
  return <DealEditorForm key={record?.id ?? 'new'} record={record} />;
}

function DealEditorForm({ record: initialRecord }: { record?: DealRecord }) {
  const [record] = useState(initialRecord);
  const privacyRestricted = !!(initialRecord?.privacyRestricted || record?.privacyRestricted);
  const editBaseline = record ? { ...record, privacyRestricted } : undefined;
  const initial = dealForm(record);
  const [form, setForm] = useState(initial);
  const [lead, setLead] = useState<LeadOption | null>(record?.lead ?? null);
  const [listing, setListing] = useState<ListingOption | null>(record?.listing ?? null);
  const [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const [inventory, setInventory] = useState<DealInventoryOption | null>(record?.inventory ?? null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const draft = useFormDraft(`deal:${record?.id ?? 'new'}`, { form, lead, listing, inventory }, dirty, record?.updatedAt ?? null, (value) => {
    setForm(value.form);
    setLead(value.lead);
    setListing(value.listing);
    setInventory(value.inventory);
  });
  const validation = prepareDealBody(form, editBaseline);
  const set = <K extends keyof DealForm>(key: K, value: DealForm[K]) => {
    if (!busy) setForm((current) => ({ ...current, [key]: value }));
  };
  useUnsavedChanges(dirty && !saved);
  useEffect(() => {
    if (saved) goBack('/deals');
  }, [saved]);
  const save = useApiMutation(
    async () => {
      const current = prepareDealBody(form, editBaseline);
      if (!current.ok) throw new Error(current.error);
      return record ? patch(`/deals/${record.id}`, current.body) : post('/deals', current.body);
    },
    {
      success: record ? 'Deal updated' : 'Deal जुड़ गई 🎉',
      invalidate: [['deals'], ['kanban'], ['leads'], ['broker-dashboard']],
      onSuccess: () => {
        setSaved(true);
        void draft.clear().catch(() => undefined);
      },
    },
  );
  const busy = save.isPending || saved;
  const submit = () => {
    if (busy || !validation.ok) return;
    if (record && record.status !== 'CANCELLED' && form.status === 'CANCELLED') {
      alert('Cancel this deal?', 'The deal will remain in your history.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Cancel deal', style: 'destructive', onPress: () => save.mutate(undefined) },
      ]);
    } else save.mutate(undefined);
  };
  const agreed = dealFormCommission(form, record);
  const commission = agreed.amount ?? (Number(form.dealValue) * (agreed.pct ?? 0)) / 100;
  return (
    <BrokerScreen title={record ? 'Edit deal' : 'New deal'} back>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ width: '100%', maxWidth: 760, alignSelf: 'center', padding: 12, gap: 12, paddingBottom: 28 }}
      >
        <FormDraftNotice
          draft={draft}
          details={
            <View style={{ gap: 6 }}>
              {!privacyRestricted && <Txt translate={false}>{draft.savedDraft?.value.form.title}</Txt>}
              <Txt>Deal value (₹)</Txt>
              <Txt translate={false}>{draft.savedDraft?.value.form.dealValue}</Txt>
              {!privacyRestricted && <Txt translate={false}>{draft.savedDraft?.value.form.notes}</Txt>}
            </View>
          }
        />
        <NativeCard style={{ padding: 12, gap: 12 }}>
          <Txt v="title">Deal details</Txt>
          {record ? (
            <View style={{ gap: 3 }}>
              <Txt v="caption" color="muted">
                Lead
              </Txt>
              <Txt translate={false}>{lead?.name || lead?.phone}</Txt>
            </View>
          ) : (
            <DealLeadPicker
              disabled={busy}
              value={lead}
              onChange={(value) => {
                if (busy) return;
                setLead(value);
                set('leadId', value?.id ?? '');
              }}
            />
          )}
          {privacyRestricted && (
            <Txt v="caption" color="muted">
              Property details are restricted by the current access grant.
            </Txt>
          )}
          <Input
            editable={!busy && !privacyRestricted}
            label="Deal title"
            value={privacyRestricted ? (initialRecord?.privacyRestricted ? initialRecord.title : 'Property') : form.title}
            maxLength={140}
            onChangeText={(value) => set('title', value)}
          />
          <DealListingPicker
            disabled={busy}
            value={listing}
            selectedId={form.listingId}
            onChange={(value) => {
              if (busy) return;
              setListing(value);
              set('listingId', value?.id ?? '');
            }}
          />
          {hasDelegatedAccess(user, 'inventory', 'view') && (
            <DealInventoryPicker
              disabled={busy}
              value={inventory}
              selectedId={form.inventoryId}
              onChange={(value) => {
                if (!busy) {
                  setInventory(value);
                  set('inventoryId', value?.id ?? '');
                }
              }}
            />
          )}
          <Input editable={!busy} label="Deal value (₹)" keyboardType="decimal-pad" value={form.dealValue} onChangeText={(value) => set('dealValue', value)} />
          {record?.agent && (
            <View style={{ gap: 3 }}>
              <Txt v="caption" color="muted">
                Agent
              </Txt>
              <Txt translate={false}>{record.agent.name}</Txt>
            </View>
          )}
        </NativeCard>
        <NativeCard style={{ padding: 12, gap: 12 }}>
          <Txt v="title">Commission & collection</Txt>
          <View pointerEvents={busy ? 'none' : 'auto'} style={{ opacity: busy ? 0.6 : 1 }}>
            <Segmented
              value={form.commissionMode}
              onChange={(value) => set('commissionMode', value as DealForm['commissionMode'])}
              options={[
                { value: 'PERCENT', label: 'Percentage' },
                { value: 'FIXED', label: 'Fixed amount' },
              ]}
            />
          </View>
          {form.commissionMode === 'PERCENT' ? (
            <Input
              editable={!busy}
              label="Commission %"
              keyboardType="decimal-pad"
              value={form.commissionPct}
              onChangeText={(value) => set('commissionPct', value)}
              hint={Number.isFinite(commission) ? formatINR(commission) : undefined}
            />
          ) : (
            <Input
              editable={!busy}
              label="Commission amount (₹)"
              keyboardType="decimal-pad"
              value={form.commissionAmount}
              onChangeText={(value) => set('commissionAmount', value)}
            />
          )}
          <Input
            editable={!busy}
            label="Agent share %"
            keyboardType="decimal-pad"
            value={form.agentSharePct}
            onChangeText={(value) => set('agentSharePct', value)}
          />
          <Input
            editable={!busy}
            label="Commission received (₹)"
            keyboardType="decimal-pad"
            value={form.commissionReceived}
            onChangeText={(value) => set('commissionReceived', value)}
          />
        </NativeCard>
        <NativeCard style={{ padding: 12, gap: 12 }}>
          <Txt v="title">Status & notes</Txt>
          <View pointerEvents={busy ? 'none' : 'auto'} style={{ opacity: busy ? 0.6 : 1 }}>
            <Segmented
              value={form.status}
              onChange={(value) => set('status', value as DealForm['status'])}
              options={[
                { value: 'OPEN', label: 'Open' },
                { value: 'CLOSED', label: 'Closed' },
                ...(record ? [{ value: 'CANCELLED', label: 'Cancelled' }] : []),
              ]}
            />
          </View>
          <Input
            editable={!busy && !privacyRestricted}
            label="Notes"
            multiline
            maxLength={2000}
            value={privacyRestricted ? '' : form.notes}
            onChangeText={(value) => set('notes', value)}
          />
        </NativeCard>
        {!validation.ok && dirty && (
          <Txt color="danger" accessibilityRole="alert">
            {validation.error}
          </Txt>
        )}
        <Row style={{ justifyContent: 'flex-end' }}>
          <Button title="Save deal" loading={save.isPending} disabled={!validation.ok || busy} onPress={submit} />
        </Row>
      </ScrollView>
    </BrokerScreen>
  );
}

function DealLeadPicker({ value, onChange, disabled }: { value: LeadOption | null; onChange: (value: LeadOption | null) => void; disabled?: boolean }) {
  const { c } = useTheme();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const list = useQuery({
    queryKey: ['deal-lead-picker', term],
    queryFn: () => api<{ items: LeadOption[] }>(`/leads${qs({ q: term, pageSize: 8 })}`),
    enabled: !value && term.length > 1,
  });
  return (
    <View style={{ gap: 6 }}>
      <Txt v="caption" color="muted">
        Lead
      </Txt>
      {value ? (
        <Row>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt translate={false}>{value.name || value.phone}</Txt>
            {value.name && (
              <Txt v="caption" color="muted" translate={false}>
                {value.phone}
              </Txt>
            )}
          </View>
          <IconBtn
            accessibilityLabel="Change lead"
            disabled={disabled}
            onPress={() => {
              if (!disabled) onChange(null);
            }}
          >
            <X size={18} color={c.muted} />
          </IconBtn>
        </Row>
      ) : (
        <>
          <Input
            editable={!disabled}
            accessibilityLabel="Search CRM leads"
            placeholder="Lead name or phone"
            value={search}
            onChangeText={setSearch}
            icon={<Search size={18} color={c.muted} />}
          />
          {term.length > 1 && (
            <View style={{ gap: 3 }}>
              {list.isError ? (
                <ErrorView error={list.error} />
              ) : list.isLoading ? (
                <Loader />
              ) : list.data?.items.length === 0 ? (
                <Txt v="caption" color="muted">
                  No matching leads
                </Txt>
              ) : (
                list.data?.items.map((lead) => (
                  <PressableScale
                    key={lead.id}
                    accessibilityRole="button"
                    accessibilityLabel={lead.name || lead.phone || 'Lead'}
                    disabled={disabled}
                    onPress={() => {
                      if (disabled) return;
                      onChange(lead);
                      setSearch('');
                    }}
                    style={{ minHeight: 48, paddingVertical: 8 }}
                  >
                    <Txt translate={false}>{lead.name || lead.phone}</Txt>
                    {lead.name && (
                      <Txt v="caption" color="muted" translate={false}>
                        {lead.phone}
                      </Txt>
                    )}
                  </PressableScale>
                ))
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}

function DealListingPicker({
  value,
  selectedId,
  onChange,
  disabled,
}: {
  value: ListingOption | null;
  selectedId: string;
  onChange: (value: ListingOption | null) => void;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1);
  const term = useDebounced(search.trim());
  useEffect(() => setPage(1), [term]);
  const list = useQuery({
    queryKey: ['deal-listing-picker', term, page],
    queryFn: () => api<{ items: ListingOption[]; totalPages: number }>(`/listings/mine${qs({ page, pageSize: 20, status: 'ACTIVE', search: term })}`),
    enabled: open,
  });
  return (
    <View style={{ gap: 6 }}>
      <Txt v="caption" color="muted">
        Property (optional)
      </Txt>
      <Row wrap>
        {selectedId ? (
          <Txt translate={false} style={{ flex: 1 }}>
            {value?.title || selectedId}
          </Txt>
        ) : (
          <Txt v="caption" color="muted">
            No property selected
          </Txt>
        )}
        <Button
          title={open ? 'Close' : selectedId ? 'Change' : 'Select'}
          disabled={disabled}
          size="sm"
          variant="ghost"
          onPress={() => {
            if (!disabled) setOpen(!open);
          }}
        />
        {!!selectedId && (
          <IconBtn
            accessibilityLabel="Clear property"
            disabled={disabled}
            onPress={() => {
              if (!disabled) onChange(null);
            }}
          >
            <X size={17} color={c.muted} />
          </IconBtn>
        )}
      </Row>
      {open && (
        <>
          <Input
            editable={!disabled}
            accessibilityLabel="Search published listings"
            placeholder="Search published listings"
            value={search}
            onChangeText={setSearch}
          />
          {list.isError ? (
            <ErrorView error={list.error} />
          ) : list.isLoading ? (
            <Loader />
          ) : list.data?.items.length === 0 ? (
            <Txt v="caption" color="muted">
              No matching listings
            </Txt>
          ) : (
            list.data?.items.map((item) => (
              <PressableScale
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                disabled={disabled}
                onPress={() => {
                  if (disabled) return;
                  onChange(item);
                  setOpen(false);
                }}
                style={{ minHeight: 48, paddingVertical: 8, flexDirection: 'row', gap: 8, alignItems: 'center' }}
              >
                <Txt translate={false} style={{ flex: 1 }}>
                  {item.title}
                </Txt>
                {item.id === selectedId && <Check size={18} color={c.brand} />}
              </PressableScale>
            ))
          )}
          {(list.data?.totalPages ?? 0) > 1 && (
            <Row style={{ justifyContent: 'space-between' }}>
              <Button
                title="Previous"
                size="sm"
                variant="ghost"
                disabled={disabled || page <= 1 || list.isFetching}
                onPress={() => {
                  if (!disabled) setPage(page - 1);
                }}
              />
              <Txt v="caption" translate={false}>
                {page} / {list.data?.totalPages}
              </Txt>
              <Button
                title="Next"
                size="sm"
                variant="ghost"
                disabled={disabled || page >= (list.data?.totalPages ?? 1) || list.isFetching}
                onPress={() => {
                  if (!disabled) setPage(page + 1);
                }}
              />
            </Row>
          )}
        </>
      )}
    </View>
  );
}
