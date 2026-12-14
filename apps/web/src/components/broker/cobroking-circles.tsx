'use client';
import { CoBrokeVisits } from './cobroking-visits';
import { CoBrokeShortlists } from './cobroking-shortlists';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Handshake, ShieldCheck, Plus, ArrowLeft, Building2 } from 'lucide-react';
import {
  type CoBrokeCircle,
  type CoBrokeCircleDetail,
  type CoBrokeMaskedProperty,
  type CoBrokeSubmissionView,
  type CoBrokeListingOption,
  coBrokePriceLabel,
} from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api, captureAccountContext, assertAccountContext, errorMessage } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { Badge, Empty } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/tabs';
import { LoadingArtwork } from '@/components/ui/request-loader';

export function CoBrokingCircles() {
  const { user } = useAuth();
  return <ScopedCircles key={JSON.stringify([user?.id, user?.role, user?.organization?.id])} />;
}
function ScopedCircles() {
  const { user } = useAuth(),
    owner = useRef(captureAccountContext()).current;
  const admin = user?.role === 'BROKER_ADMIN',
    orgId = user?.organization?.id;
  const [selected, setSelected] = useState(''),
    [name, setName] = useState(''),
    [creating, setCreating] = useState(false);
  const list = useQuery({
    queryKey: ['cobroke-circles', owner.scope, owner.revision],
    queryFn: () => api<CoBrokeCircle[]>('/cobroking/circles', { ownerContext: owner }),
  });
  const mutate = useApiMutation(
    async (p: { path: string; body: unknown }) => {
      assertAccountContext(owner);
      return api<{ id: string }>(p.path, { method: 'POST', body: p.body, ownerContext: owner });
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
  const membership = (id: string, action: string) => {
    if (window.confirm(action === 'accept' ? 'Accept this private partner-network invitation?' : 'Decline this network invitation?'))
      mutate.mutate({ path: `/cobroking/circles/${id}/membership`, body: { action } });
  };
  if (selected) return <CircleWorkspace key={selected} id={selected} onBack={() => setSelected('')} />;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-5 shrink-0 text-brand-600" />
            Approved partner networks
          </h2>
          <p className="mt-1 text-sm text-muted">
            Separate firm workspaces. An invitation needs your Admin's acceptance; joining BrokerIQ never adds a firm automatically.
          </p>
        </div>
        {admin && (
          <Button size="sm" variant="secondary" onClick={() => setCreating(!creating)}>
            <Plus className="size-4" />
            New network
          </Button>
        )}
      </div>
      {creating && (
        <form
          className="card flex flex-wrap gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            mutate.mutate({ path: '/cobroking/circles', body: { name } });
          }}
        >
          <Input
            aria-label="Network name"
            placeholder="Network name"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button type="submit" disabled={name.trim().length < 2} loading={mutate.isPending}>
            Create network
          </Button>
        </form>
      )}
      {list.isError ? (
        <div role="alert" className="card p-4 text-danger">
          {errorMessage(list.error)}
          <Button variant="ghost" onClick={() => list.refetch()}>
            Retry
          </Button>
        </div>
      ) : list.isLoading ? (
        <LoadingArtwork className="h-40" />
      ) : !list.data?.length ? (
        <Empty
          icon={<Handshake className="size-6" />}
          title="No private networks yet"
          text="Your Broker Admin can create a network or accept an invitation from a partner firm."
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.data.map((m) => (
            <div key={m.id} className="card space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words font-semibold" data-no-i18n>
                    {m.network.name}
                  </h3>
                  <p className="mt-1 text-xs text-muted">{m.network.ownerOrgId === orgId ? 'Your firm owns this network' : 'Partner network'}</p>
                </div>
                <Badge tone={m.status === 'APPROVED' ? 'success' : 'neutral'}>{m.network.status === 'ACTIVE' ? m.status : m.network.status}</Badge>
              </div>
              {m.status === 'INVITED' && admin ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => membership(m.network.id, 'accept')} loading={mutate.isPending}>
                    Accept invitation
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => membership(m.network.id, 'decline')}>
                    Decline
                  </Button>
                </div>
              ) : m.status === 'APPROVED' && m.network.status === 'ACTIVE' ? (
                <Button variant="secondary" size="sm" onClick={() => setSelected(m.network.id)}>
                  Open network
                </Button>
              ) : (
                <p className="text-sm text-muted">History retained. Current membership is required to view shared properties.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function CircleWorkspace({ id, onBack }: { id: string; onBack: () => void }) {
  const { user } = useAuth(),
    owner = useRef(captureAccountContext()).current,
    admin = user?.role === 'BROKER_ADMIN';
  const [tab, setTab] = useState<'marketplace' | 'members' | 'submissions' | 'visits' | 'options'>('marketplace'),
    [page, setPage] = useState(1),
    [slug, setSlug] = useState(''),
    [listingId, setListingId] = useState('');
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
    enabled: admin && tab === 'submissions',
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
        setListingId('');
      },
    },
  );
  const action = (path: string, body: unknown, question: string) => {
    if (window.confirm(question)) mutation.mutate({ path, body });
  };
  if (detail.isError)
    return (
      <div className="card space-y-3 p-4">
        <p role="alert">{errorMessage(detail.error)}</p>
        <Button onClick={onBack} variant="secondary">
          Back to networks
        </Button>
      </div>
    );
  if (!detail.data) return <LoadingArtwork className="h-40" />;
  const n = detail.data,
    canManage = admin && n.canManage;
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={onBack}>
        <ArrowLeft className="size-4" />
        Networks
      </Button>
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 break-words font-semibold" data-no-i18n>
            {n.name}
          </h2>
          <Badge tone="success">Approved network</Badge>
        </div>
        <p className="text-sm text-muted">Approved partners · Owner contacts, exact address and unreviewed media stay private.</p>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'marketplace', label: 'Properties' },
            { value: 'members', label: 'Partners' },
            { value: 'submissions', label: 'Submissions' },
            { value: 'options', label: 'Client options' },
            { value: 'visits', label: 'Visits & payout' },
          ]}
        />
      </div>
      {tab === 'visits' && <CoBrokeVisits networkId={id} canManageNetwork={detail.data.canManage} />}
      {tab === 'options' && <CoBrokeShortlists networkId={id} />}
      {tab === 'marketplace' &&
        (market.isError ? (
          <p role="alert">{errorMessage(market.error)}</p>
        ) : market.isLoading ? (
          <LoadingArtwork className="h-40" />
        ) : !market.data?.items.length ? (
          <Empty title="No approved partner properties" text="Only current properties from approved active partners appear here." />
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {market.data.items.map((l) => (
                <div className="card space-y-3 p-4" key={l.submissionId}>
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="neutral">{l.propertyCode}</Badge>
                    <ShieldCheck className="size-4 text-brand-600" />
                  </div>
                  <h3 className="font-semibold" data-no-i18n>
                    {l.title}
                  </h3>
                  <p className="text-lg font-semibold">{coBrokePriceLabel(l.price, l.purpose)}</p>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="neutral">{l.propertyType.replaceAll('_', ' ')}</Badge>
                    {l.furnishing && <Badge tone="neutral">{l.furnishing.replaceAll('_', ' ')}</Badge>}
                    <Badge tone="brand">{l.coBrokingSharePct ?? 50}% share</Badge>
                  </div>
                  <p className="text-xs text-muted">Owner identity and exact address are hidden.</p>
                  {l.myRequest ? (
                    <Badge tone="neutral">{l.myRequest.status}</Badge>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() =>
                        action(
                          '/cobroking/requests',
                          { listingId: l.id, networkId: id },
                          `Request this property at ${l.coBrokingSharePct ?? 50}% proposed share? Partner contacts open only after acceptance.`,
                        )
                      }
                      loading={mutation.isPending}
                    >
                      <Handshake className="size-4" />
                      Request property
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="text-sm">
                Page {page} · {market.data.total} properties
              </span>
              <Button variant="secondary" size="sm" disabled={page * market.data.pageSize >= market.data.total} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </>
        ))}
      {tab === 'members' && (
        <div className="space-y-3">
          {canManage && (
            <form
              className="card flex flex-wrap gap-2 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                action(
                  `/cobroking/circles/${id}/invitations`,
                  { firmSlug: slug },
                  'Invite this firm? Its Broker Admin must accept. No email or WhatsApp is sent.',
                );
              }}
            >
              <Input
                aria-label="Partner firm slug"
                placeholder="Partner firm's public slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="min-w-0 flex-1"
              />
              <Button type="submit" size="sm" disabled={!slug.trim()} loading={mutation.isPending}>
                Invite firm
              </Button>
            </form>
          )}
          {n.members.map((m) => (
            <div key={m.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 break-words font-medium" data-no-i18n>
                  <Building2 className="size-4 shrink-0" />
                  {m.organization.name}
                </p>
                <p className="mt-1 text-xs text-muted" data-no-i18n>
                  {m.organization.slug}
                </p>
              </div>
              <Badge tone={m.status === 'APPROVED' ? 'success' : 'neutral'}>{m.status}</Badge>
              {canManage && m.organization.id !== n.ownerOrgId && ['APPROVED', 'INVITED'].includes(m.status) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    action(
                      `/cobroking/circles/${id}/membership`,
                      { action: 'revoke', memberId: m.id },
                      'Revoke this partner? Its private network property and contact access will stop.',
                    )
                  }
                >
                  Revoke
                </Button>
              )}
            </div>
          ))}
          {admin && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                action(
                  `/cobroking/circles/${id}/membership`,
                  { action: canManage ? 'freeze' : 'leave' },
                  canManage
                    ? 'Freeze this network? Members lose current private network access. History is retained.'
                    : 'Leave this network? Private network access stops; history is retained.',
                )
              }
            >
              {canManage ? 'Freeze network' : 'Leave network'}
            </Button>
          )}
        </div>
      )}
      {tab === 'submissions' && (
        <div className="space-y-3">
          {admin && (
            <form
              className="card flex flex-wrap gap-3 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                mutation.mutate({ path: `/cobroking/circles/${id}/submissions`, body: { listingId } });
              }}
            >
              <label className="min-w-0 flex-1 text-sm">
                Your current co-broking listing
                <select
                  aria-label="Your current co-broking listing"
                  value={listingId}
                  onChange={(e) => setListingId(e.target.value)}
                  className="mt-2 block w-full rounded-xl border border-line bg-surface p-3"
                >
                  <option value="">Choose a listing</option>
                  {options.data?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.propertyCode} · {l.title}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" size="sm" disabled={!listingId} loading={mutation.isPending}>
                Submit for review
              </Button>
            </form>
          )}
          {submissions.isError ? (
            <p role="alert">{errorMessage(submissions.error)}</p>
          ) : submissions.isLoading ? (
            <LoadingArtwork className="h-32" />
          ) : !submissions.data?.length ? (
            <Empty title="No submissions" text="The network owner reviews each submitted listing before partners can discover it." />
          ) : (
            submissions.data.map((s) => (
              <div key={s.id} className="card space-y-3 p-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-medium" data-no-i18n>
                    {s.listing.propertyCode} · {s.listing.locality.name}
                  </p>
                  <Badge tone={s.status === 'APPROVED' ? 'success' : 'neutral'}>{s.status}</Badge>
                </div>
                <p className="text-sm text-muted" data-no-i18n>
                  {s.organization.name} · {coBrokePriceLabel(s.listing.price, s.listing.purpose)}
                </p>
                <div className="flex flex-wrap gap-2">
                  {canManage && s.status === 'PENDING' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() =>
                          action(
                            `/cobroking/circles/${id}/submissions/${s.id}/review`,
                            { action: 'approve' },
                            'Approve these masked property details for this network?',
                          )
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => action(`/cobroking/circles/${id}/submissions/${s.id}/review`, { action: 'reject' }, 'Reject this submission?')}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                  {admin && s.organization.id === user?.organization?.id && ['PENDING', 'APPROVED'].includes(s.status) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => action(`/cobroking/circles/${id}/submissions/${s.id}/review`, { action: 'withdraw' }, 'Withdraw this network submission?')}
                    >
                      Withdraw
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
