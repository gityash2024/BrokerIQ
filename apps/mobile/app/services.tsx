import { useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ChevronRight, ClipboardList, Truck } from 'lucide-react-native';
import {
  MOVE_IN_SERVICES,
  SERVICE_REQUEST_STATUS_LABELS,
  formatServiceQuote,
  formatUiDateTime,
  type MoveInVendor,
  type ServiceCustomerAction,
  type ServiceRequestDetails,
} from '@brokeriq/shared';
import { accountScope, api, captureAccountContext, img } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFlag } from '@/lib/config';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { Avatar, Badge, Button, Card, Empty, ErrorView, Header, Input, Loader, Row, Screen, Segmented, Sheet, Txt } from '@/ui';

type Tab = 'partners' | 'requests';
const TABS: { value: Tab; label: string }[] = [
  { value: 'partners', label: 'Partners' },
  { value: 'requests', label: 'My requests' },
];

export default function MoveInServices() {
  return useFlag('move_in_services') ? (
    <Workspace />
  ) : (
    <Screen edges={['top', 'bottom']}>
      <Header title="Move-in services" />
      <Empty title="Move-in services is currently unavailable" />
    </Screen>
  );
}

function Workspace() {
  const { c } = useTheme();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('partners');
  const [partner, setPartner] = useState<MoveInVendor | null>(null);
  const scope = accountScope(user ?? undefined);
  const vendors = useQuery({ queryKey: ['move-in-vendors'], queryFn: () => api<MoveInVendor[]>('/public/services', { auth: false }) });
  const requests = useQuery({
    queryKey: ['move-in-requests', scope],
    queryFn: () => api<ServiceRequestDetails[]>('/services/requests', { ownerContext: captureAccountContext() }),
    enabled: tab === 'requests' && !!user,
  });
  return (
    <Screen edges={['top', 'bottom']} keyboard contentStyle={{ gap: 12 }}>
      <Header title="Move-in services" />
      <Segmented options={TABS} value={tab} onChange={setTab} />
      {tab === 'partners' ? (
        vendors.isError ? (
          <ErrorView error={vendors.error} onRetry={() => vendors.refetch()} />
        ) : vendors.isPending ? (
          <Loader />
        ) : !vendors.data.length ? (
          <Empty title="No partners available" icon={<Truck size={25} color={c.brand} />} />
        ) : (
          vendors.data.map((vendor) => (
            <Card key={vendor.id} style={{ padding: 14, gap: 10 }} onPress={() => (user ? setPartner(vendor) : router.push('/login'))}>
              <Row gap={12}>
                <Avatar name={vendor.name} uri={img(vendor.logoUrl)} size={46} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt v="title" translate={false}>
                    {vendor.name}
                  </Txt>
                  <Txt v="caption" color="muted">
                    {MOVE_IN_SERVICES[vendor.category]}
                  </Txt>
                </View>
                <ChevronRight size={18} color={c.brand} />
              </Row>
              {vendor.description && (
                <Txt v="small" numberOfLines={3} translate={false}>
                  {vendor.description}
                </Txt>
              )}
              {vendor.offer && (
                <Row>
                  <Badge label={vendor.offer} color={c.success} />
                </Row>
              )}
            </Card>
          ))
        )
      ) : !user ? (
        <Empty title="Sign in to see your requests" action={<Button title="Sign in" onPress={() => router.push('/login')} />} />
      ) : requests.isError ? (
        <ErrorView error={requests.error} onRetry={() => requests.refetch()} />
      ) : requests.isPending ? (
        <Loader />
      ) : !requests.data.length ? (
        <Empty
          title="No requests yet"
          icon={<ClipboardList size={25} color={c.brand} />}
          action={<Button title="Browse partners" onPress={() => setTab('partners')} />}
        />
      ) : (
        requests.data.map((request) => <RequestCard key={request.id} record={request} scope={scope} />)
      )}
      {partner && (
        <RequestSheet
          key={partner.id}
          partner={partner}
          name={user?.name ?? ''}
          phone={user?.phone ?? ''}
          onClose={() => setPartner(null)}
          onSent={() => {
            setPartner(null);
            setTab('requests');
            void requests.refetch();
          }}
        />
      )}
    </Screen>
  );
}

function RequestSheet({
  partner,
  name,
  phone,
  onClose,
  onSent,
}: {
  partner: MoveInVendor;
  name: string;
  phone: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [form, setForm] = useState({ name, phone, preferredDate: '', notes: '' });
  const attempt = useRef<{ key: string; value: string } | null>(null);
  const send = useMutation({
    mutationFn: () => {
      const body = { partnerId: partner.id, ...form, preferredDate: form.preferredDate || null };
      const value = JSON.stringify(body);
      if (attempt.current?.value !== value) attempt.current = { value, key: randomUUID() };
      return api('/services/requests', { method: 'POST', body: { ...body, clientKey: attempt.current.key }, ownerContext: captureAccountContext() });
    },
    onSuccess: () => {
      toast.success('Request sent');
      onSent();
    },
    onError: showError,
  });
  return (
    <Sheet
      open
      onClose={onClose}
      title={partner.name}
      footer={<Button title="Request callback" loading={send.isPending} disabled={!form.name.trim() || !form.phone.trim()} onPress={() => send.mutate()} />}
    >
      <View style={{ gap: 10 }}>
        <Input label="Name" value={form.name} onChangeText={(name) => setForm((current) => ({ ...current, name }))} />
        <Input label="Mobile" keyboardType="phone-pad" value={form.phone} onChangeText={(phone) => setForm((current) => ({ ...current, phone }))} />
        <Input
          label="Preferred date (optional)"
          dateMode="date"
          value={form.preferredDate}
          onChangeText={(preferredDate) => setForm((current) => ({ ...current, preferredDate }))}
        />
        <Input
          label="Details (optional)"
          multiline
          maxLength={400}
          value={form.notes}
          onChangeText={(notes) => setForm((current) => ({ ...current, notes }))}
        />
      </View>
    </Sheet>
  );
}

function RequestCard({ record, scope }: { record: ServiceRequestDetails; scope: string }) {
  const { c } = useTheme();
  const cache = useQueryClient();
  const [dialog, setDialog] = useState<'history' | 'message' | 'cancel' | null>(null);
  const [note, setNote] = useState('');
  const action = useMutation({
    mutationFn: (body: ServiceCustomerAction) =>
      api('/services/requests/' + record.id + '/actions', { method: 'POST', body, ownerContext: captureAccountContext() }),
    onSuccess: async () => {
      setDialog(null);
      setNote('');
      toast.success('Request updated');
      await cache.invalidateQueries({ queryKey: ['move-in-requests', scope] });
    },
    onError: showError,
  });
  const quote = record.quote;
  const canCancel = !['IN_PROGRESS', 'DONE', 'CANCELLED', 'SPAM'].includes(record.status);
  const dateTime = (value: string) => formatUiDateTime(value, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const title = dialog === 'history' ? 'Request history' : dialog === 'cancel' ? 'Cancel service request' : 'Contact support';
  return (
    <Card style={{ padding: 14, gap: 10 }}>
      <Row wrap gap={8}>
        <Txt v="title" style={{ flex: 1, minWidth: 140 }} translate={false}>
          {quote?.partnerName ?? record.partner.name}
        </Txt>
        <Badge color={c.brand} label={SERVICE_REQUEST_STATUS_LABELS[record.status] ?? record.status} />
      </Row>
      {quote && (
        <View style={{ backgroundColor: c.surface2, borderRadius: 12, padding: 12, gap: 6 }}>
          <Row wrap gap={6}>
            <Txt v="title" style={{ flex: 1 }}>
              {formatServiceQuote(quote.amountPaise)}
            </Txt>
            <Badge label={'Quote ' + quote.version + (quote.acceptedAt ? ' · Accepted' : '')} color={quote.acceptedAt ? c.success : c.brand} />
          </Row>
          <Txt v="small" translate={false}>
            {quote.details}
          </Txt>
          <Txt v="caption" color="muted">
            Pay the service partner directly.
          </Txt>
        </View>
      )}
      {record.slot && (
        <Row gap={6}>
          <CalendarClock size={15} color={c.brand} />
          <Txt v="small">{dateTime(record.slot)}</Txt>
        </Row>
      )}
      <Row wrap gap={6}>
        {quote && record.status === 'QUOTED' && (
          <Button title="Accept quote" size="sm" disabled={action.isPending} onPress={() => action.mutate({ action: 'accept', version: quote.version })} />
        )}
        <Button title="History" size="sm" variant="secondary" onPress={() => setDialog('history')} />
        {record.status !== 'SPAM' && (
          <Button
            title="Contact support"
            size="sm"
            variant="secondary"
            onPress={() => {
              setNote('');
              setDialog('message');
            }}
          />
        )}
        {canCancel && (
          <Button
            title="Cancel request"
            size="sm"
            variant="ghost"
            onPress={() => {
              setNote('');
              setDialog('cancel');
            }}
          />
        )}
      </Row>
      {dialog && (
        <Sheet
          open
          title={title}
          onClose={() => setDialog(null)}
          footer={
            dialog === 'history' ? undefined : (
              <Button
                title={dialog === 'cancel' ? 'Confirm cancellation' : 'Send to support'}
                loading={action.isPending}
                disabled={dialog === 'message' && !note.trim()}
                onPress={() => action.mutate(dialog === 'cancel' ? { action: 'cancel', note } : { action: 'message', note })}
              />
            )
          }
        >
          {dialog === 'history' ? (
            record.timeline.length ? (
              <View style={{ gap: 8 }}>
                {record.timeline.map((item) => (
                  <Card key={item.id} style={{ padding: 12, gap: 4 }}>
                    <Txt v="bodyStrong">{item.action === 'message' ? (item.author === 'STAFF' ? 'Support reply' : 'Support message') : item.action}</Txt>
                    <Txt v="caption" color="muted">
                      {dateTime(item.createdAt)}
                    </Txt>
                    {item.note && (
                      <Txt v="small" translate={false}>
                        {item.note}
                      </Txt>
                    )}
                  </Card>
                ))}
              </View>
            ) : (
              <Empty title="No updates yet" />
            )
          ) : (
            <Input
              label={dialog === 'cancel' ? 'Reason (optional)' : 'Message'}
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={dialog === 'cancel' ? 400 : 600}
            />
          )}
        </Sheet>
      )}
    </Card>
  );
}
