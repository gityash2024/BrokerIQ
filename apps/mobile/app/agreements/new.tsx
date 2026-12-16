import { useState } from 'react';
import { Linking } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  rentAgreementForm,
  rentAgreementLeasePrefill,
  rentAgreementPayload,
  type LeaseRecord,
  type RentAgreementField,
  type RentAgreementRecord,
} from '@brokeriq/shared';
import { api, post } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { Button, Chip, ErrorView, Input, Loader, Row, SectionTitle, Txt } from '@/ui';
import { BrokerScreen, NativeCard } from '@/launch/screen';

const FURNISHING = [
  { value: 'FULLY_FURNISHED', label: 'Fully furnished' },
  { value: 'SEMI_FURNISHED', label: 'Semi-furnished' },
  { value: 'UNFURNISHED', label: 'Unfurnished' },
];

export default function NewAgreement() {
  const { revise, lease } = useLocalSearchParams<{ revise?: string; lease?: string }>();
  const version = useQuery({
    queryKey: ['agreement', revise],
    queryFn: () => api<RentAgreementRecord>('/agreements/' + encodeURIComponent(revise!)),
    enabled: !!revise,
  });
  const prefill = useQuery({
    queryKey: ['agreement-prefill-lease', lease],
    queryFn: () => api<LeaseRecord>('/broker/tenancies/' + encodeURIComponent(lease!)),
    enabled: !revise && !!lease,
  });
  return (
    <BrokerScreen title={revise ? 'Revise rent agreement' : 'New rent agreement'} back>
      {(revise && version.isPending) || (!revise && lease && prefill.isPending) ? (
        <Loader />
      ) : version.isError ? (
        <ErrorView error={version.error} onRetry={() => version.refetch()} />
      ) : prefill.isError ? (
        <ErrorView error={prefill.error} onRetry={() => prefill.refetch()} />
      ) : (
        <AgreementFields key={revise ?? lease ?? 'new'} source={version.data} lease={prefill.data} />
      )}
    </BrokerScreen>
  );
}

function AgreementFields({ source, lease }: { source?: RentAgreementRecord; lease?: LeaseRecord }) {
  const client = useQueryClient();
  const [form, setForm] = useState(() => rentAgreementForm(source ?? (lease && rentAgreementLeasePrefill(lease))));
  const [busy, setBusy] = useState(false);
  const field = (name: RentAgreementField | 'extra', value: string) => setForm((current) => ({ ...current, [name]: value }));
  const input = (name: RentAgreementField, label: string, keyboardType?: 'decimal-pad' | 'phone-pad' | 'number-pad') => (
    <Input label={label} value={form[name]} onChangeText={(value) => field(name, value)} keyboardType={keyboardType} />
  );
  const submit = async () => {
    setBusy(true);
    try {
      const a = await post<RentAgreementRecord>(source ? '/agreements/' + source.id + '/revisions' : '/agreements', {
        ...rentAgreementPayload(form),
        listingId: lease?.listingId,
      });
      toast.success(source ? 'New version saved' : 'Agreement saved');
      await client.invalidateQueries({ queryKey: ['agreements'] });
      router.back();
      const { url } = await post<{ url: string }>(`/agreements/${a.id}/link`);
      await Linking.openURL(url);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: '100%', maxWidth: 760, alignSelf: 'center', padding: 12, gap: 12 }}>
      {source && (
        <Txt v="caption" color="muted">
          {source.signStatus === 'SIGNING'
            ? 'Saving a new version closes the existing OTP invitations. The previous version stays in the agreement list.'
            : 'A new version will be saved. Earlier versions remain in the agreement list.'}
        </Txt>
      )}
      <NativeCard style={{ gap: 12 }}>
        <SectionTitle title="Owner and tenant" />
        {input('landlordName', 'Owner name')}
        {input('landlordPhone', 'Owner mobile', 'phone-pad')}
        {input('landlordAddress', 'Owner address')}
        {input('tenantName', 'Tenant name')}
        {input('tenantPhone', 'Tenant mobile', 'phone-pad')}
        {input('tenantAddress', 'Tenant permanent address')}
      </NativeCard>
      <NativeCard style={{ gap: 12 }}>
        <SectionTitle title="Property and rent" />
        <Input label="Full property address" value={form.propertyAddress} onChangeText={(value) => field('propertyAddress', value)} multiline />
        {input('rent', 'Rent (₹/month)', 'decimal-pad')}
        {input('deposit', 'Security deposit (₹)', 'decimal-pad')}
        {input('maintenance', 'Maintenance (₹/month)', 'decimal-pad')}
        <Input dateMode="date" label="Start date" value={form.startDate} onChangeText={(value) => field('startDate', value)} />
        <Txt v="bodyStrong">Furnishing</Txt>
        <Row wrap>
          {FURNISHING.map(({ value, label }) => (
            <Chip key={value} label={label} active={form.furnishing === value} onPress={() => field('furnishing', value === form.furnishing ? '' : value)} />
          ))}
        </Row>
      </NativeCard>
      <NativeCard style={{ gap: 12 }}>
        <SectionTitle title="Agreement terms" />
        {input('months', 'Duration (months)', 'number-pad')}
        {input('lockInMonths', 'Lock-in (months)', 'number-pad')}
        {input('noticeMonths', 'Notice (months)', 'number-pad')}
        {input('escalationPct', 'Renewal increase (%)', 'decimal-pad')}
        <Input label="Additional clauses (one per line)" value={form.extra} onChangeText={(value) => field('extra', value)} multiline />
      </NativeCard>
      <Button
        title={source ? 'Save new version and PDF' : 'Create agreement PDF'}
        size="lg"
        loading={busy}
        disabled={
          !form.landlordName.trim() || !form.tenantName.trim() || !form.propertyAddress.trim() || !form.rent || !/^\d{4}-\d{2}-\d{2}$/.test(form.startDate)
        }
        onPress={submit}
      />
    </ScrollView>
  );
}
