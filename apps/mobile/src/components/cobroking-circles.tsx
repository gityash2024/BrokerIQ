import { CoBrokeNativeVisits } from './cobroking-visits';
import { CoBrokeNativeShortlists } from './cobroking-shortlists';
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  type CoBrokeCircle,
  type CoBrokeCircleDetail,
  type CoBrokeMaskedProperty,
  type CoBrokeSubmissionView,
  type CoBrokeListingOption,
  coBrokePriceLabel,
} from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api, captureAccountContext, assertAccountContext } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { Badge, Button, Card, Empty, ErrorView, Input, Loader, Row, Segmented, Sheet, Txt } from '@/ui';

export function CoBrokingCircles() {
  const { user } = useAuth();
  return <ScopedCircles key={JSON.stringify([user?.id, user?.role, user?.organization?.id])} />;
}
function ScopedCircles() {
  const { user } = useAuth(),
    owner = useRef(captureAccountContext()).current,
    admin = user?.role === 'BROKER_ADMIN';
  const [id, setId] = useState(''),
    [name, setName] = useState(''),
    [creating, setCreating] = useState(false);
  const list = useQuery({
    queryKey: ['cobroke-circles', owner.scope, owner.epoch],
    queryFn: () => api<CoBrokeCircle[]>('/cobroking/circles', { ownerContext: owner }),
  });
  const mutation = useApiMutation(
    async (p: { path: string; body: unknown }) => {
      assertAccountContext(owner);
      return api(p.path, { method: 'POST', body: p.body, ownerContext: owner });
    },
    {
      success: 'Updated',
      invalidate: [['cobroke-circles']],
      onSuccess: () => {
        assertAccountContext(owner);
        setCreating(false);
        setName('');
      },
    },
  );
  if (id) return <CircleWorkspace key={id} id={id} onBack={() => setId('')} />;
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: 14, gap: 8 }}>
        <Txt v="bodyStrong">Approved partner networks</Txt>
        <Txt v="small" color="muted">
          Separate firms, mutual Admin approval and masked property details. Joining BrokerIQ never adds a firm automatically.
        </Txt>
        {admin && <Button size="sm" variant="secondary" title="New network" onPress={() => setCreating(!creating)} />}
      </Card>
      {creating && (
        <Card style={{ padding: 14, gap: 10 }}>
          <Input label="Network name" value={name} onChangeText={setName} maxLength={100} />
          <Button
            title="Create network"
            disabled={name.trim().length < 2}
            loading={mutation.isPending}
            onPress={() => mutation.mutate({ path: '/cobroking/circles', body: { name } })}
          />
        </Card>
      )}
      {list.isError ? (
        <ErrorView error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <Loader />
      ) : !list.data.length ? (
        <Empty title="No private networks yet" text="Your Broker Admin can create a network or accept a partner invitation." />
      ) : (
        list.data.map((m) => (
          <Card key={m.id} style={{ padding: 14, gap: 10 }}>
            <Txt v="bodyStrong">{m.network.name}</Txt>
            <Row wrap>
              <Badge label={m.network.status === 'ACTIVE' ? m.status : m.network.status} />
              <Txt v="caption" color="muted">
                {m.network.ownerOrgId === user?.organization?.id ? 'Your firm owns this network' : 'Partner network'}
              </Txt>
            </Row>
            {m.status === 'INVITED' && admin ? (
              <Row wrap>
                {(['accept', 'decline'] as const).map((action) => (
                  <Button
                    key={action}
                    title={action === 'accept' ? 'Accept invitation' : 'Decline'}
                    size="sm"
                    variant={action === 'accept' ? 'primary' : 'ghost'}
                    loading={mutation.isPending}
                    onPress={() =>
                      Alert.alert('Network invitation', action === 'accept' ? 'Accept this private partner network invitation?' : 'Decline this invitation?', [
                        { text: 'Back', style: 'cancel' },
                        { text: 'Confirm', onPress: () => mutation.mutate({ path: `/cobroking/circles/${m.network.id}/membership`, body: { action } }) },
                      ])
                    }
                  />
                ))}
              </Row>
            ) : m.status === 'APPROVED' && m.network.status === 'ACTIVE' ? (
              <Button title="Open network" variant="secondary" size="sm" onPress={() => setId(m.network.id)} />
            ) : (
              <Txt v="small" color="muted">
                History retained. Current membership is required for access.
              </Txt>
            )}
          </Card>
        ))
      )}
    </View>
  );
}
function CircleWorkspace({ id, onBack }: { id: string; onBack: () => void }) {
  const [visitDetailOpen, setVisitDetailOpen] = useState(false);
  const { user } = useAuth(),
    owner = useRef(captureAccountContext()).current,
    admin = user?.role === 'BROKER_ADMIN';
  const [tab, setTab] = useState<'marketplace' | 'members' | 'submissions' | 'visits' | 'options'>('marketplace'),
    [page, setPage] = useState(1),
    [slug, setSlug] = useState(''),
    [picker, setPicker] = useState(false);
  const detail = useQuery({
    queryKey: ['cobroke-circle', owner.scope, id],
    queryFn: () => api<CoBrokeCircleDetail>(`/cobroking/circles/${id}`, { ownerContext: owner }),
  });
  const market = useQuery({
    queryKey: ['cobroke-market', owner.scope, id, page],
    queryFn: () =>
      api<{ items: CoBrokeMaskedProperty[]; total: number; pageSize: number }>(`/cobroking/circles/${id}/marketplace?page=${page}`, { ownerContext: owner }),
    enabled: tab === 'marketplace',
  });
  const submissions = useQuery({
    queryKey: ['cobroke-submissions', owner.scope, id],
    queryFn: () => api<CoBrokeSubmissionView[]>(`/cobroking/circles/${id}/submissions`, { ownerContext: owner }),
    enabled: tab === 'submissions',
  });
  const options = useQuery({
    queryKey: ['cobroke-listing-options', owner.scope, id],
    queryFn: () => api<CoBrokeListingOption[]>(`/cobroking/circles/${id}/listing-options`, { ownerContext: owner }),
    enabled: admin && picker,
  });
  const mutation = useApiMutation(
    async (p: { path: string; body: unknown }) => {
      assertAccountContext(owner);
      return api(p.path, { method: 'POST', body: p.body, ownerContext: owner });
    },
    {
      success: 'Updated',
      invalidate: [['cobroke-circle'], ['cobroke-circles'], ['cobroke-market'], ['cobroke-submissions'], ['cobroke']],
      onSuccess: () => {
        assertAccountContext(owner);
        setSlug('');
        setPicker(false);
      },
    },
  );
  const act = (path: string, body: unknown, text: string) =>
    Alert.alert('Confirm action', text, [
      { text: 'Back', style: 'cancel' },
      { text: 'Confirm', onPress: () => mutation.mutate({ path, body }) },
    ]);
  if (detail.isError)
    return (
      <View style={{ gap: 10 }}>
        <ErrorView error={detail.error} onRetry={() => detail.refetch()} />
        <Button title="Back to networks" onPress={onBack} />
      </View>
    );
  if (!detail.data) return <Loader />;
  const n = detail.data,
    canManage = admin && n.canManage;
  return (
    <View style={{ gap: 12 }}>
      {!visitDetailOpen && (
        <>
          <View style={{ alignItems: 'flex-start' }}>
            <Button title="Networks" size="sm" variant="ghost" onPress={onBack} />
          </View>
          <Card style={{ padding: 14, gap: 8 }}>
            <Txt v="bodyStrong">{n.name}</Txt>
            <Txt v="small" color="muted">
              Approved partners · Private property details.
            </Txt>
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'marketplace', label: 'Properties' },
                { value: 'members', label: 'Partners' },
                { value: 'submissions', label: 'Submissions' },
                { value: 'options', label: 'Client options' },
                { value: 'visits', label: 'Visits' },
              ]}
            />
          </Card>
        </>
      )}
      {tab === 'visits' && <CoBrokeNativeVisits networkId={id} canManageNetwork={!!detail.data?.canManage} onDetailChange={setVisitDetailOpen} />}
      {tab === 'options' && <CoBrokeNativeShortlists networkId={id} />}
      {tab === 'marketplace' &&
        (market.isError ? (
          <ErrorView error={market.error} onRetry={() => market.refetch()} />
        ) : !market.data ? (
          <Loader />
        ) : !market.data.items.length ? (
          <Empty title="No approved partner properties" text="Only current properties from approved active partners appear." />
        ) : (
          <>
            {market.data.items.map((l) => (
              <Card key={l.submissionId} style={{ padding: 14, gap: 10 }}>
                <Row wrap>
                  <Badge label={l.propertyCode} />
                  <Badge label="Masked" />
                </Row>
                <Txt v="bodyStrong">{l.title}</Txt>
                <Txt v="h3">{coBrokePriceLabel(l.price, l.purpose)}</Txt>
                <Row wrap>
                  <Badge label={l.propertyType.replaceAll('_', ' ')} />
                  {l.furnishing && <Badge label={l.furnishing.replaceAll('_', ' ')} />}
                  <Badge label={`${l.coBrokingSharePct ?? 50}% share`} />
                </Row>
                <Txt v="caption" color="muted">
                  Owner identity and exact address are hidden.
                </Txt>
                {l.myRequest ? (
                  <Badge label={l.myRequest.status} />
                ) : (
                  <Button
                    title="Request property"
                    size="sm"
                    loading={mutation.isPending}
                    onPress={() =>
                      act(
                        '/cobroking/requests',
                        { listingId: l.id, networkId: id },
                        `Request at ${l.coBrokingSharePct ?? 50}% proposed share? Firm contacts open after acceptance.`,
                      )
                    }
                  />
                )}
              </Card>
            ))}
            <Row style={{ justifyContent: 'space-between' }}>
              <Button title="Previous" size="sm" variant="secondary" disabled={page === 1} onPress={() => setPage(page - 1)} />
              <Txt v="caption">{`Page ${page}`}</Txt>
              <Button
                title="Next"
                size="sm"
                variant="secondary"
                disabled={page * market.data.pageSize >= market.data.total}
                onPress={() => setPage(page + 1)}
              />
            </Row>
          </>
        ))}
      {tab === 'members' && (
        <View style={{ gap: 10 }}>
          {canManage && (
            <Card style={{ padding: 14, gap: 8 }}>
              <Input label="Partner firm's public slug" value={slug} onChangeText={setSlug} />
              <Button
                title="Invite firm"
                size="sm"
                disabled={!slug.trim()}
                loading={mutation.isPending}
                onPress={() =>
                  act(`/cobroking/circles/${id}/invitations`, { firmSlug: slug }, 'Invite this firm? Its Admin must accept; no email or WhatsApp is sent.')
                }
              />
            </Card>
          )}
          {n.members.map((m) => (
            <Card key={m.id} style={{ padding: 14, gap: 8 }}>
              <Txt v="bodyStrong">{m.organization.name}</Txt>
              <Txt v="caption" color="muted">
                {m.organization.slug}
              </Txt>
              <Row wrap>
                <Badge label={m.status} />
                {canManage && m.organization.id !== n.ownerOrgId && ['APPROVED', 'INVITED'].includes(m.status) && (
                  <Button
                    title="Revoke"
                    size="sm"
                    variant="ghost"
                    onPress={() =>
                      act(
                        `/cobroking/circles/${id}/membership`,
                        { action: 'revoke', memberId: m.id },
                        'Revoke this partner and stop its private property/contact access?',
                      )
                    }
                  />
                )}
              </Row>
            </Card>
          ))}
          {admin && (
            <Button
              title={canManage ? 'Freeze network' : 'Leave network'}
              size="sm"
              variant="ghost"
              onPress={() =>
                act(
                  `/cobroking/circles/${id}/membership`,
                  { action: canManage ? 'freeze' : 'leave' },
                  'Current private network access will stop. History is retained.',
                )
              }
            />
          )}
        </View>
      )}
      {tab === 'submissions' && (
        <View style={{ gap: 10 }}>
          {admin && <Button title="Submit your listing" variant="secondary" size="sm" onPress={() => setPicker(true)} />}
          <Sheet open={picker} onClose={() => setPicker(false)} title="Choose your co-broking listing">
            {options.isError ? (
              <ErrorView error={options.error} onRetry={() => options.refetch()} />
            ) : !options.data ? (
              <Loader />
            ) : !options.data.length ? (
              <Empty title="No current co-broking listing" text="Enable co-broking on an approved current listing first." />
            ) : (
              options.data.map((l) => (
                <Card key={l.id} style={{ padding: 12, gap: 6 }}>
                  <Txt v="bodyStrong">{l.title}</Txt>
                  <Txt v="caption">{l.propertyCode}</Txt>
                  <Button
                    title="Submit for review"
                    size="sm"
                    loading={mutation.isPending}
                    onPress={() => mutation.mutate({ path: `/cobroking/circles/${id}/submissions`, body: { listingId: l.id } })}
                  />
                </Card>
              ))
            )}
          </Sheet>
          {submissions.isError ? (
            <ErrorView error={submissions.error} onRetry={() => submissions.refetch()} />
          ) : !submissions.data ? (
            <Loader />
          ) : !submissions.data.length ? (
            <Empty title="No submissions" text="The network owner reviews each property before sharing." />
          ) : (
            submissions.data.map((s) => (
              <Card key={s.id} style={{ padding: 14, gap: 8 }}>
                <Txt v="bodyStrong">{`${s.listing.propertyCode} · ${s.listing.locality.name}`}</Txt>
                <Txt v="small" color="muted">{`${s.organization.name} · ${coBrokePriceLabel(s.listing.price, s.listing.purpose)}`}</Txt>
                <Row wrap>
                  <Badge label={s.status} />
                  {canManage &&
                    s.status === 'PENDING' &&
                    (['approve', 'reject'] as const).map((action) => (
                      <Button
                        key={action}
                        title={action === 'approve' ? 'Approve' : 'Reject'}
                        size="sm"
                        variant={action === 'approve' ? 'primary' : 'ghost'}
                        onPress={() =>
                          act(
                            `/cobroking/circles/${id}/submissions/${s.id}/review`,
                            { action },
                            `${action === 'approve' ? 'Approve masked details' : 'Reject'} for this network?`,
                          )
                        }
                      />
                    ))}
                  {admin && s.organization.id === user?.organization?.id && ['PENDING', 'APPROVED'].includes(s.status) && (
                    <Button
                      title="Withdraw"
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        act(`/cobroking/circles/${id}/submissions/${s.id}/review`, { action: 'withdraw' }, 'Withdraw this property from the network?')
                      }
                    />
                  )}
                </Row>
              </Card>
            ))
          )}
        </View>
      )}
    </View>
  );
}
