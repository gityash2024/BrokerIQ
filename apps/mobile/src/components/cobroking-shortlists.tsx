import { useRef, useState } from 'react';
import { Alert, Share, Switch, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import { type CoBrokeMaskedProperty, type CoBrokeShortlistView, type CoBrokeClientOption, coBrokePriceLabel, formatUiDate } from '@brokeriq/shared';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { Badge, Button, Card, ErrorView, Input, Row, Txt } from '@/ui';
export function CoBrokeNativeShortlists({ networkId }: { networkId: string }) {
  const owner = useRef(captureAccountContext()).current,
    key = useRef(Crypto.randomUUID()),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState<string[]>([]),
    [query, setQuery] = useState(''),
    [lead, setLead] = useState<{ id: string; name: string | null; phone: string } | null>(null),
    [days, setDays] = useState('7'),
    [review, setReview] = useState(''),
    term = useDebounced(query);
  const leads = useQuery({
      queryKey: ['co-option-leads', owner.scope, term],
      queryFn: () =>
        api<{ items: { id: string; name: string | null; phone: string }[] }>('/leads?q=' + encodeURIComponent(term) + '&pageSize=6', { ownerContext: owner }),
      enabled: !lead && term.trim().length > 1,
    }),
    properties = useQuery({
      queryKey: ['co-option-properties', owner.scope, networkId, page],
      queryFn: () =>
        api<{ items: CoBrokeMaskedProperty[]; total: number; pageSize: number }>(`/cobroking/circles/${networkId}/marketplace?page=${page}`, {
          ownerContext: owner,
        }),
    }),
    list = useQuery({
      queryKey: ['co-shortlists', owner.scope, networkId],
      queryFn: () => api<CoBrokeShortlistView[]>('/cobroking/shortlists?networkId=' + networkId, { ownerContext: owner }),
    }),
    details = useQuery({
      queryKey: ['co-options-detail', owner.scope, review],
      queryFn: () => api<CoBrokeShortlistView & { items: CoBrokeClientOption[] }>('/cobroking/shortlists/' + review, { ownerContext: owner }),
      enabled: !!review,
    });
  const m = useApiMutation(async (p: { path: string; body: unknown }) => api(p.path, { method: 'POST', body: p.body, ownerContext: owner }), {
    success: 'Client options updated',
    invalidate: [['co-shortlists']],
    onSuccess: () => {
      assertAccountContext(owner);
      key.current = Crypto.randomUUID();
      setSelected([]);
    },
  });
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: 14, gap: 10 }}>
        <Txt v="bodyStrong">Client property options</Txt>
        <Txt v="small" color="muted">
          Select approved partner properties. Private owner details, exact unit, tenant suitability and grades stay hidden.
        </Txt>
        {lead ? (
          <Row wrap>
            <Txt>{lead.name || lead.phone}</Txt>
            <Button title="Change lead" size="sm" variant="ghost" onPress={() => setLead(null)} />
          </Row>
        ) : (
          <>
            <Input label="Client lead" placeholder="Lead name or phone" value={query} onChangeText={setQuery} />
            {leads.data?.items.map((l) => (
              <Button
                key={l.id}
                title={(l.name || 'Lead') + ' · ' + l.phone}
                variant="ghost"
                size="sm"
                onPress={() => {
                  setLead(l);
                  setQuery('');
                }}
              />
            ))}
          </>
        )}
        <Input label="Valid for days (1–30)" value={days} onChangeText={setDays} keyboardType="number-pad" />
        <Txt v="caption" color="muted">
          {selected.length} selected · Changes to search pages retain selection.
        </Txt>
        {properties.isError && <ErrorView error={properties.error} />}
        {properties.data?.items.map((p) => (
          <Row key={p.id}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt v="bodyStrong">
                {p.propertyCode} · {p.title}
              </Txt>
              <Txt v="small" color="muted">
                {coBrokePriceLabel(p.price, p.purpose)}
              </Txt>
            </View>
            <Switch
              accessibilityLabel={'Select ' + p.propertyCode}
              value={selected.includes(p.id)}
              onValueChange={(on) => setSelected((prev) => (on ? [...prev, p.id] : prev.filter((id) => id !== p.id)))}
            />
          </Row>
        ))}
        <Row>
          <Button title="Previous" size="sm" variant="secondary" disabled={page === 1} onPress={() => setPage(page - 1)} />
          <Txt v="caption">Page {page}</Txt>
          <Button
            title="Next"
            size="sm"
            variant="secondary"
            disabled={!properties.data || page * properties.data.pageSize >= properties.data.total}
            onPress={() => setPage(page + 1)}
          />
        </Row>
        <Button
          title={'Create private client link (' + selected.length + ')'}
          disabled={!lead || !selected.length || selected.length > 30}
          loading={m.isPending}
          onPress={() =>
            m.mutate({
              path: '/cobroking/shortlists',
              body: { clientMutationId: key.current, networkId, leadId: lead!.id, title: 'Property options', listingIds: selected, validityDays: Number(days) },
            })
          }
        />
      </Card>
      <Card style={{ padding: 14, gap: 12 }}>
        <Txt v="bodyStrong">Shared options & client choices</Txt>
        {list.data?.map((l) => (
          <View key={l.id} style={{ gap: 8 }}>
            <Row wrap>
              <Txt v="bodyStrong">{l.title}</Txt>
              <Badge label={l.revokedAt ? 'Revoked' : new Date(l.expiresAt) < new Date() ? 'Expired' : 'Active'} />
            </Row>
            <Txt v="caption" color="muted">
              Until {formatUiDate(l.expiresAt)}
            </Txt>
            <Row wrap>
              <Button title="Review choices" size="sm" variant="secondary" onPress={() => setReview(review === l.id ? '' : l.id)} />
              <Button title="Copy link" size="sm" variant="secondary" disabled={!!l.revokedAt} onPress={() => void Clipboard.setStringAsync(l.url)} />
              <Button title="Share" size="sm" variant="secondary" disabled={!!l.revokedAt} onPress={() => void Share.share({ message: l.url })} />
              <Button
                title="Revoke"
                size="sm"
                variant="danger"
                disabled={!!l.revokedAt}
                onPress={() =>
                  Alert.alert('Revoke link', 'Stop this client link?', [
                    { text: 'Back', style: 'cancel' },
                    { text: 'Revoke', style: 'destructive', onPress: () => m.mutate({ path: '/cobroking/shortlists/' + l.id + '/revoke', body: {} }) },
                  ])
                }
              />
            </Row>
            {review === l.id &&
              details.data?.items.map((p) => (
                <Txt key={p.key} v="small">
                  {p.selected ? '✓ Selected' : '○ Not selected'} · {p.propertyCode} · {coBrokePriceLabel(p.price, p.purpose)}
                </Txt>
              ))}
          </View>
        ))}
        {!list.data?.length && (
          <Txt v="small" color="muted">
            No client options shared yet.
          </Txt>
        )}
      </Card>
    </View>
  );
}
