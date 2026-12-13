'use client';
import { BackLink } from '@/components/ui/back-button';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { firmRoleLabel } from '@brokeriq/shared';
import { use, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type BrokerTeamResponse, SHIFT_LOCATION_INTERVAL_MS } from '@brokeriq/shared';
import { ArrowLeft, MapPin, ShieldCheck, Save } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { patch, del, useApiMutation } from '@/lib/hooks';
import { useGoBack } from '@/lib/navigation';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Avatar, Badge } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { ApiErrorState } from '@/components/ui/api-error';
import { formatDate, safeTimeAgo } from '@/lib/utils';

type Member = BrokerTeamResponse['members'][number] & { updatedAt: string; organization?: { name: string } };
const labels = { monthlyDeals: 'Deals target', monthlyLeads: 'Leads target', monthlyRevenue: 'Revenue target (₹)', commissionPct: 'Commission %' };
const targetInputs = (member: Member) =>
  Object.fromEntries(Object.keys(labels).map((key) => [key, member.targets?.[key as keyof typeof labels]?.toString() ?? '']));
export default function TeamMemberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['team', 'member', user?.id, id],
    queryFn: () => api<{ member: Member }>(`/broker/team/${encodeURIComponent(id)}`),
    enabled: !!user && !!id,
    refetchInterval: SHIFT_LOCATION_INTERVAL_MS,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  if (q.isError) return <ApiErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <LoadingArtwork className="h-64 rounded-xl" />;
  return <Editor key={`${user?.id}:${id}`} member={q.data.member} />;
}
function Editor({ member }: { member: Member }) {
  const { user } = useAuth();
  const teamBase = user?.role === 'SUPER_ADMIN' ? '/admin/team' : '/broker/team';
  const returnToTeam = useGoBack(teamBase);
  const [baseline, setBaseline] = useState(member.updatedAt);
  const [name, setName] = useState(member.name);
  const [phone, setPhone] = useState(member.phone || '');
  const [targets, setTargets] = useState(targetInputs(member));
  const [action, setAction] = useState<'role' | 'status' | 'remove' | null>(null);
  const [removed, setRemoved] = useState(false);
  const update = useApiMutation(
    (body: Record<string, unknown>) => patch<{ updatedAt: string }>(`/broker/team/${member.id}`, { ...body, expectedUpdatedAt: baseline }),
    {
      success: 'सदस्य अपडेट हो गया',
      invalidate: [['team']],
      onSuccess: (result) => {
        setBaseline(result.updatedAt);
        setAction(null);
      },
    },
  );
  const cache = useQueryClient();
  const chatAccess = useApiMutation(
    (enabled: boolean) =>
      patch<{ enabled: boolean; previousUpdatedAt: string; updatedAt: string }>(`/broker/team/members/${member.id}/chat-access`, { enabled }),
    {
      invalidate: [['team']],
      success: 'Chat access अपडेट हो गया',
      onSuccess: (result) => {
        setBaseline((old) => (old === result.previousUpdatedAt ? result.updatedAt : old));
        cache.setQueryData<{ member: Member }>(['team', 'member', user?.id, member.id], (old) =>
          old && old.member.updatedAt <= result.updatedAt ? { member: { ...old.member, agentChatEnabled: result.enabled, updatedAt: result.updatedAt } } : old,
        );
      },
    },
  );
  const chatEnabled = member.agentChatEnabled !== false;
  const remove = useApiMutation(() => del(`/broker/team/${member.id}`), {
    success: 'सदस्य टीम से हटाया गया',
    invalidate: [['team']],
    onSuccess: () => {
      setAction(null);
      setRemoved(true);
    },
  });
  const owner = member.role === 'PROPERTY_OWNER';
  const canEdit = user?.role === 'BROKER_ADMIN' || user?.role === 'SUPER_ADMIN';
  const conflict = baseline !== member.updatedAt;
  const invalid = Object.entries(targets).some(
    ([key, value]) => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0 || (key === 'commissionPct' && Number(value) > 100)),
  );
  const loc = member.lastLocation;
  const busy = update.isPending || remove.isPending;
  return (
    <div className="workspace-editor space-y-3 pb-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link href={user?.role === 'SUPER_ADMIN' ? '/admin' : '/broker'}>Workspace</Link>
        <span>/</span>
        <Link href={teamBase}>Team & Agents</Link>
        <span>/</span>
        <span>{member.name}</span>
      </nav>
      <BackLink href={teamBase} className="inline-flex items-center gap-2 text-sm text-brand">
        <ArrowLeft className="size-4" /> टीम सूची
      </BackLink>
      {removed ? (
        <div className="card p-4">सदस्य की firm access समाप्त कर दी गई है।</div>
      ) : (
        <>
          <div className="card flex min-w-0 flex-wrap items-start gap-3 p-3">
            <Avatar name={member.name} src={member.avatarUrl} size={56} />
            <div className="min-w-0 flex-1 basis-40">
              <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">{member.name}</h1>
              <p className="break-words text-sm text-muted [overflow-wrap:anywhere]">
                {member.email} · {member.phone || 'फोन उपलब्ध नहीं'}
              </p>
              <p className="break-words text-sm text-muted [overflow-wrap:anywhere]">
                {member.organization?.name} · Joined {formatDate(member.createdAt)}
              </p>
              <div className="mt-2 flex min-w-0 flex-wrap items-start gap-1.5">
                <Badge className="max-w-full whitespace-normal break-words leading-tight">{firmRoleLabel(member.role)}</Badge>
                <Badge className="max-w-full whitespace-normal break-words leading-tight">{member.status}</Badge>
              </div>
            </div>
          </div>
          {user?.role === 'BROKER_ADMIN' && member.role === 'BROKER_AGENT' && (
            <section className="card flex flex-wrap items-center justify-between gap-3 p-3">
              <div>
                <h2 className="font-semibold">Chat access</h2>
                <p className="text-sm text-muted">{chatEnabled ? 'Enabled' : 'Disabled'}</p>
              </div>
              <Button variant="secondary" loading={chatAccess.isPending} onClick={() => chatAccess.mutate(!chatEnabled)}>
                {chatEnabled ? 'Remove Chat access' : 'Allow Chat access'}
              </Button>
            </section>
          )}
          {conflict && (
            <div className="card space-y-3 border-amber-500 p-4">
              <p>इस सदस्य में दूसरे बदलाव आए हैं। अपना draft देखकर नए बदलाव लें; पुराना edit save नहीं होगा।</p>
              <Button
                variant="secondary"
                onClick={() => {
                  setName(member.name);
                  setPhone(member.phone || '');
                  setTargets(targetInputs(member));
                  setBaseline(member.updatedAt);
                }}
              >
                नए बदलाव लें
              </Button>
            </div>
          )}
          {!owner && (
            <div className="grid gap-3 md:grid-cols-2">
              <section className="card space-y-3 p-3">
                <h2 className="flex items-center gap-2 font-semibold">
                  <MapPin className="size-4" /> पिछली दर्ज लोकेशन
                </h2>
                {loc ? (
                  <>
                    <p>{safeTimeAgo(loc.capturedAt)}</p>
                    <p className="text-sm text-muted">{(loc as any).address || 'Address उपलब्ध नहीं'}</p>
                    <p className="text-sm">
                      {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)} · Accuracy: {loc.accuracy == null ? 'अज्ञात' : `±${Math.round(loc.accuracy)}m`}
                    </p>
                    <a className="text-sm text-brand" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`}>
                      Maps में देखें ↗
                    </a>
                  </>
                ) : (
                  <p className="text-sm text-muted">कोई location record नहीं। Tracking केवल अनुमति वाली active shift में होती है।</p>
                )}
              </section>
              <section className="card space-y-3 p-3">
                <h2 className="flex items-center gap-2 font-semibold">
                  <ShieldCheck className="size-4" /> KYC और समय
                </h2>
                <Badge>{member.kycStatus}</Badge>
                <p className="text-sm text-muted">Documents और review KYC module में उपलब्ध हैं।</p>
                <div className="flex flex-wrap gap-3">
                  <Link className="text-brand" href={user?.role === 'SUPER_ADMIN' ? `/admin/kyc?agentId=${member.id}` : `/broker/kyc?member=${member.id}`}>
                    KYC खोलें →
                  </Link>
                  <Link className="text-brand" href={`${teamBase}/time-logging?memberId=${member.id}`}>
                    Time logging →
                  </Link>
                </div>
              </section>
            </div>
          )}
          <form
            className="workspace-editor-panel card space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              update.mutate({
                name: name.trim(),
                phone: phone.trim() || null,
                ...(!owner
                  ? {
                      targets: Object.fromEntries(
                        Object.entries(targets)
                          .filter(([, value]) => value !== '')
                          .map(([key, value]) => [key, Number(value)]),
                      ),
                    }
                  : {}),
              });
            }}
          >
            <h2 className="font-semibold">{owner ? 'Owner profile' : 'प्रोफाइल और मासिक लक्ष्य'}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="नाम">
                <Input value={name} minLength={2} required disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="फोन">
                <Input value={phone} type="tel" disabled={!canEdit} onChange={(e) => setPhone(e.target.value)} />
              </Field>
            </div>
            {!owner && (
              <>
                <p className="text-sm text-muted">
                  इस महीने Won: {member.fulfillment?.dealsWonMonth ?? 0} · मिली Leads: {(member.fulfillment as any)?.leadsReceivedMonth ?? 0} · Open Leads:{' '}
                  {member.stats.openLeads}. खाली target को zero नहीं माना जाएगा।
                </p>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {Object.entries(labels).map(([key, label]) => (
                    <Field label={label} key={key}>
                      <Input
                        type="number"
                        min={0}
                        max={key === 'commissionPct' ? 100 : undefined}
                        step="any"
                        placeholder="Not set"
                        value={targets[key]}
                        disabled={!canEdit}
                        onChange={(e) => setTargets((old) => ({ ...old, [key]: e.target.value }))}
                      />
                    </Field>
                  ))}
                </div>
              </>
            )}
            <Button access={canEdit} type="submit" loading={update.isPending} disabled={busy || conflict || invalid || name.trim().length < 2}>
              <Save className="mr-2 size-4" /> बदलाव सेव करें
            </Button>
          </form>
          {user?.id !== member.id && (
            <div className="card flex flex-wrap gap-3 p-3">
              {user?.role === 'BROKER_ADMIN' && !user.rolePermissions && ['BROKER_AGENT', 'BROKER_ADMIN'].includes(member.role) && (
                <Button variant="secondary" disabled={busy || conflict} href={`${teamBase}/${encodeURIComponent(member.id)}/permissions?mode=role`}>
                  Edit module permissions
                </Button>
              )}
              {(member.role === 'BROKER_AGENT' || (user?.role === 'BROKER_ADMIN' && member.role === 'SUB_BROKER_ADMIN')) && (
                <Button access={canEdit} variant="secondary" disabled={busy || conflict} href={`${teamBase}/${encodeURIComponent(member.id)}/permissions`}>
                  {member.role === 'SUB_BROKER_ADMIN' ? 'Edit permissions' : 'Make Sub-Broker Admin'}
                </Button>
              )}
              {!owner && (
                <Button access={canEdit} variant="secondary" disabled={busy || conflict} onClick={() => setAction('role')}>
                  {member.role === 'BROKER_ADMIN' ? 'Agent बनाएँ' : 'Admin बनाएँ'}
                </Button>
              )}
              <Button access={canEdit} variant="secondary" disabled={busy || conflict} onClick={() => setAction('status')}>
                {member.status === 'ACTIVE' ? 'Suspend करें' : 'Reactivate करें'}
              </Button>
              <Button access={canEdit} variant="danger" disabled={busy} onClick={() => setAction('remove')}>
                Team से हटाएँ
              </Button>
            </div>
          )}
        </>
      )}
      <Dialog open={!!action} onOpenChange={(open) => !open && setAction(null)} title="Team action की पुष्टि">
        <p className="text-sm">
          {action === 'remove'
            ? `${member.name} की firm access समाप्त होगी और assigned काम unassigned होंगे। पहले जरूरी काम reassign करें।`
            : `${member.name} की भूमिका या status बदलने पर permissions और active sessions बदलेंगे।`}
        </p>
        <div className="mt-4 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setAction(null)}>
            रद्द करें
          </Button>
          <Button
            loading={busy}
            onClick={() =>
              action === 'remove'
                ? remove.mutate(undefined, { onSuccess: returnToTeam })
                : update.mutate(
                    action === 'role'
                      ? { role: member.role === 'BROKER_ADMIN' ? 'BROKER_AGENT' : 'BROKER_ADMIN' }
                      : { status: member.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' },
                  )
            }
          >
            पुष्टि करें
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
