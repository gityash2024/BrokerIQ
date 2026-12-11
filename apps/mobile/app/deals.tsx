import { DealDocuments } from '@/components/deal-documents';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { alert } from '@/lib/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileText, Handshake, List, Pencil, Plus, Receipt, Trash2, UserRound, XCircle } from 'lucide-react-native';
import { formatINR, formatPriceShort, hasDelegatedAccess } from '@brokeriq/shared';
import { JumpFlatList } from '@/components/list-jump';
import { CompactActionRail } from '@/components/compact-action-rail';
import { LoadingArtwork } from '@/components/request-loader';
import { accountScope, api, captureAccountContext, del, patch } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { dealCommission, dealEditorRoute, dealInvoiceRoute, dealPermissions, type DealRecord, type DealStatus } from '@/lib/deal-form';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { Badge, Button, Empty, ErrorView, IconBtn, Loader, Row, Sheet, Txt } from '@/ui';

export default function Deals() {
  const [documents, setDocuments] = useState<string | null>(null);
  const { c } = useTheme();
  const { user } = useAuth();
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
  useEffect(() => {
    setDocuments(null);
    setDismissedFocus(null);
  }, [scope]);

  const allowed = dealPermissions(user);
  const [status, setStatus] = useState<'' | DealStatus>('');
  const cancel = useApiMutation((id: string) => del('/deals/' + id), { invalidate: [['deals'], ['broker-dashboard']] });
  const q = useQuery({ queryKey: ['deals', scope, 'all'], queryFn: () => api<DealRecord[]>('/deals', { ownerContext: owner }) });
  const focused = focusId ? q.data?.find((deal) => deal.id === focusId) : undefined;
  const receive = useApiMutation(({ id, amount }: { id: string; amount: number }) => patch(`/deals/${id}`, { commissionReceived: amount }), {
    success: 'Updated',
    invalidate: [['deals']],
  });
  const all = q.data ?? [],
    closed = all.filter((deal) => deal.status === 'CLOSED'),
    open = all.filter((deal) => deal.status === 'OPEN');
  const earned = closed.reduce((sum, deal) => sum + dealCommission(deal), 0),
    received = closed.reduce((sum, deal) => sum + (deal.commissionReceived ?? 0), 0);
  const visible = status ? all.filter((deal) => deal.status === status) : all;
  return (
    <BrokerScreen
      title="Deals"
      back
      toolbar={
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <IconBtn accessibilityLabel="Invoices" onPress={() => router.push('/invoices')}>
            <Receipt size={20} color={c.brand} />
          </IconBtn>
          {allowed.create && (
            <IconBtn accessibilityLabel="Add deal" onPress={() => router.push('/deals/new')}>
              <Plus size={22} color={c.brand} />
            </IconBtn>
          )}
        </View>
      }
    >
      <JumpFlatList
        data={visible}
        keyExtractor={(deal) => deal.id}
        refreshing={q.isRefetching}
        onRefresh={() => q.refetch()}
        contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 24 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 4 }}>
            {q.isError && <ErrorView error={q.error} />}
            {q.data ? (
              <NativeCard style={{ padding: 12, gap: 8 }}>
                <Row gap={12}>
                  <Summary label="Open deals" value={`${open.length} · ${formatPriceShort(open.reduce((sum, deal) => sum + deal.dealValue, 0))}`} />
                  <Summary label="Closed value" value={formatPriceShort(closed.reduce((sum, deal) => sum + deal.dealValue, 0))} />
                </Row>
                <Row gap={12}>
                  <Summary label="Commission earned" value={formatINR(earned)} />
                  <Summary label="Pending collection" value={formatINR(Math.max(0, earned - received))} />
                </Row>
                <Txt v="caption" color="muted">
                  {formatINR(received)} received
                </Txt>
              </NativeCard>
            ) : q.isLoading ? (
              <LoadingArtwork h={96} />
            ) : null}
            <CompactActionRail
              accessibilityLabel="Deal status"
              tabs
              actions={[
                { key: 'all', label: 'All', icon: <List size={18} color={c.brand} />, selected: status === '', onPress: () => setStatus('') },
                { key: 'open', label: 'Open', icon: <Handshake size={18} color={c.brand} />, selected: status === 'OPEN', onPress: () => setStatus('OPEN') },
                {
                  key: 'closed',
                  label: 'Closed',
                  icon: <CheckCircle2 size={18} color={c.success} />,
                  selected: status === 'CLOSED',
                  onPress: () => setStatus('CLOSED'),
                },
                {
                  key: 'cancelled',
                  label: 'Cancelled',
                  icon: <XCircle size={18} color={c.muted} />,
                  selected: status === 'CANCELLED',
                  onPress: () => setStatus('CANCELLED'),
                },
              ]}
            />
          </View>
        }
        ListEmptyComponent={
          q.isError || q.isLoading ? null : (
            <Empty
              icon={<Handshake size={28} color={c.brand} />}
              title={status ? 'No deals in this view' : 'अभी कोई deal नहीं'}
              text="Lead को WON mark करते समय deal जुड़ती है।"
              action={allowed.create ? <Button title="Add deal" size="sm" onPress={() => router.push('/deals/new')} /> : undefined}
            />
          )
        }
        renderItem={({ item: deal }) => {
          const commission = dealCommission(deal),
            pct = commission ? Math.min(100, ((deal.commissionReceived ?? 0) / commission) * 100) : 0;
          return (
            <NativeCard onPress={() => router.push(`/lead/${deal.lead.id}`)} style={{ padding: 12, gap: 7 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <Txt v="bodyStrong" translate={!!deal.privacyRestricted} style={{ flex: 1, minWidth: 0 }}>
                  {deal.title}
                </Txt>
                <View style={{ maxWidth: '45%', flexShrink: 1 }}>
                  <Badge label={deal.status} color={deal.status === 'CLOSED' ? c.success : deal.status === 'OPEN' ? c.brand : c.subtle} />
                </View>
              </View>
              <Txt v="small" color="muted" translate={false}>
                {deal.lead.name || deal.lead.phone}
                {deal.agent ? ` · ${deal.agent.name}` : ''}
              </Txt>
              <Txt v="title" translate={false}>
                {formatPriceShort(deal.dealValue)}
              </Txt>
              {deal.listing && (
                <Txt v="caption" color="muted" translate={false}>
                  {deal.listing.title}
                </Txt>
              )}
              {!!commission && (
                <>
                  <Row wrap style={{ justifyContent: 'space-between' }}>
                    <Txt v="caption" color="muted">
                      Commission {formatINR(commission)}
                    </Txt>
                    <Txt v="caption" color={pct >= 100 ? 'success' : 'warning'}>
                      {formatINR(deal.commissionReceived ?? 0)} received
                    </Txt>
                  </Row>
                  {deal.agentSharePct != null && (
                    <Txt v="caption" color="muted">
                      Agent share {deal.agentSharePct}% · {formatINR((commission * deal.agentSharePct) / 100)}
                    </Txt>
                  )}
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: c.surface2 }}>
                    <View style={{ height: 4, borderRadius: 2, width: `${pct}%`, backgroundColor: pct >= 100 ? c.success : c.accent }} />
                  </View>
                </>
              )}
              <CompactActionRail
                accessibilityLabel="Deal actions"
                actions={[
                  {
                    key: 'documents',
                    label: 'Documents',
                    accessibilityLabel: 'Deal documents',
                    icon: <FileText size={17} color={c.brand} />,
                    onPress: () => setDocuments(deal.id),
                  },
                  {
                    key: 'lead',
                    label: 'Lead',
                    accessibilityLabel: 'Open source lead',
                    icon: <UserRound size={17} color={c.brand} />,
                    onPress: () => router.push(`/lead/${deal.lead.id}`),
                  },
                  ...(allowed.edit
                    ? [
                        {
                          key: 'edit',
                          label: 'Edit',
                          accessibilityLabel: 'Edit deal',
                          icon: <Pencil size={17} color={c.brand} />,
                          onPress: () => router.push(dealEditorRoute(deal.id)),
                        },
                      ]
                    : []),
                  ...(deal.status === 'CLOSED'
                    ? [
                        {
                          key: 'invoice',
                          label: 'Invoice',
                          icon: <FileText size={17} color={c.brand} />,
                          onPress: () => router.push(dealInvoiceRoute(deal.id)),
                        },
                      ]
                    : []),
                  ...(deal.status === 'OPEN' && allowed.delete
                    ? [
                        {
                          key: 'cancel',
                          label: 'Cancel',
                          accessibilityLabel: 'Cancel deal',
                          disabled: cancel.isPending,
                          icon: <Trash2 size={17} color={c.danger} />,
                          onPress: () =>
                            alert('Cancel this open deal?', undefined, [
                              { text: 'Keep', style: 'cancel' },
                              { text: 'Cancel deal', style: 'destructive', onPress: () => cancel.mutate(deal.id) },
                            ]),
                        },
                      ]
                    : []),
                  ...(allowed.edit && pct < 100 && !!commission && deal.status === 'CLOSED'
                    ? [
                        {
                          key: 'receive',
                          label: 'Receive all',
                          accessibilityLabel: 'पूरा commission मिल गया ✓',
                          disabled: receive.isPending,
                          icon: <CheckCircle2 size={17} color={c.success} />,
                          onPress: () => receive.mutate({ id: deal.id, amount: commission }),
                        },
                      ]
                    : []),
                ]}
              />
            </NativeCard>
          );
        }}
      />
      <Sheet open={focusOpen} onClose={closeFocus} title="Deal details">
        {q.isError ? (
          <ErrorView error={q.error} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <Loader />
        ) : !focused ? (
          <Txt color="muted">Record unavailable</Txt>
        ) : (
          <>
            <Txt translate={!!focused.privacyRestricted} v="h3">
              {focused.title}
            </Txt>
            <Badge label={focused.status === 'CLOSED' ? 'Closed' : focused.status === 'OPEN' ? 'Open' : 'Cancelled'} />
            <Row gap={12}>
              <Summary label="Deal value" value={formatINR(focused.dealValue)} />
              <Summary label="Commission" value={formatINR(dealCommission(focused))} />
            </Row>
            <Row gap={12}>
              <Summary label="Received" value={formatINR(focused.commissionReceived ?? 0)} />
              <Summary label="Pending" value={formatINR(Math.max(0, dealCommission(focused) - (focused.commissionReceived ?? 0)))} />
            </Row>
            {!!focused.agent?.name && <Summary label="Agent" value={focused.agent.name} />}
            {!!focused.listing?.title && <Summary label="Property" value={focused.listing.title} />}
            {focused.privacyRestricted && (
              <Txt v="caption" color="muted">
                Property details are restricted by the current access grant.
              </Txt>
            )}
            {hasDelegatedAccess(user, 'leads', 'view') && (
              <Button
                title="Open source lead"
                variant="secondary"
                size="sm"
                onPress={() => {
                  closeFocus();
                  router.push(`/lead/${focused.lead.id}`);
                }}
              />
            )}
          </>
        )}
      </Sheet>
      {documents && <DealDocuments dealId={documents} canEdit={allowed.edit} close={() => setDocuments(null)} />}
    </BrokerScreen>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Txt v="caption" color="muted">
        {label}
      </Txt>
      <Txt v="bodyStrong" translate={false}>
        {value}
      </Txt>
    </View>
  );
}
