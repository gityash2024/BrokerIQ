'use client';
import { formatUiDateTime } from '@brokeriq/shared';
import { leadDialUrl } from '@brokeriq/shared';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { canUseBrokerChat } from '@brokeriq/shared';
import { leadInboxUrl } from '@/lib/inbox-composer';
import Link from 'next/link';
import { Suspense, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CalendarCheck2,
  ClipboardList,
  Columns3,
  Download,
  Filter,
  Inbox,
  Mail,
  MessageCircle,
  MessageSquareText,
  Phone,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
  Clock3,
} from 'lucide-react';
import {
  clientBedroomChoices,
  leadEnquiryOverview,
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  formatPriceShort,
  timeAgo,
} from '@brokeriq/shared';
import { api, apiBlob, errorMessage } from '@/lib/api';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { post, useApiMutation } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import { cn, qs } from '@/lib/utils';
import type { LeadRow, Paged } from '@/lib/types';
import { PageHeader } from '@/components/panel/shell';
import { SourceBadge, StageBadge, TempBadge, useAssignees } from '@/components/broker/bits';
import { Segmented } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/field';
import { Avatar, Empty } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/dialog';
import { ApiErrorState } from '@/components/ui/api-error';
import { ClientRequirementFilters } from '@/components/broker/launch/client-requirement-filters';

const leadColumns = 'lg:grid-cols-[24px_minmax(160px,1.7fr)_minmax(80px,1fr)_104px_minmax(95px,1.2fr)_82px_14rem_minmax(120px,1fr)]';

function LeadsInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const admin = user?.role === 'BROKER_ADMIN' || (delegated && hasDelegatedAccess(user, 'leads', 'assign'));
  const canDelete = user?.role === 'BROKER_ADMIN' || (delegated && hasDelegatedAccess(user, 'leads', 'delete'));
  const canEdit = hasDelegatedAccess(user, 'leads', 'edit');
  const team = useAssignees();
  const f = useMemo(() => Object.fromEntries(sp.entries()) as Record<string, string>, [sp]);
  const setF = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    if (!('page' in patch)) n.delete('page');
    router.replace(`${pathname}?${n}`, { scroll: false });
  };
  const [sel, setSel] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const q = useQuery({ queryKey: ['leads', f], queryFn: () => api<Paged<LeadRow>>(`/leads${qs({ ...f, pageSize: 30 })}`), placeholderData: (p) => p });
  useRealtime(
    'notification',
    (n: any) => ['NEW_LEAD', 'LEAD_ASSIGNED', 'LEAD_ASSIGNMENT_ACCEPTED', 'LEAD_ASSIGNMENT_DECLINED'].includes(n?.kind) && q.refetch(),
  );
  const bulk = useApiMutation((b: { action: string; value?: string | null }) => post('/leads/bulk', { ids: sel, ...b }), {
    success: (r: any) => `${r.updated} leads updated`,
    invalidate: [['leads'], ['kanban']],
    onSuccess: () => setSel([]),
  });

  const exportCsv = async () => {
    try {
      const blob = await apiBlob(`/leads/export${qs(f)}`);
      const a = document.createElement('a');
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const items = q.data?.items ?? [];
  const allSel = items.length > 0 && items.every((l) => sel.includes(l.id));
  const views = [
    { value: '', label: 'All' },
    { value: 'new', label: 'New' },
    { value: 'due', label: 'Due today' },
    ...(admin ? [{ value: 'unassigned', label: 'Unassigned' }] : []),
    { value: 'mine', label: 'Mine' },
    { value: 'stale', label: 'No activity 3d+' },
  ];

  return (
    <div className="crm-inbox-studio">
      <PageHeader
        title="Lead inbox"
        subtitle={q.data ? `${q.data.total.toLocaleString('en-IN')} leads` : undefined}
        actions={
          <>
            <Button access={hasDelegatedAccess(user, 'leads', 'create')} size="sm" href="/broker/leads/new">
              <UserPlus className="size-4" /> Add lead
            </Button>
            <Button access={hasDelegatedAccess(user, 'leads', 'create')} variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
              <Upload className="size-4" /> Import CSV
            </Button>
            <Button access={hasDelegatedAccess(user, 'leads', 'export')} variant="secondary" size="sm" onClick={exportCsv}>
              <Download className="size-4" /> Export
            </Button>
          </>
        }
      />
      <nav className="crm-section-tabs" aria-label="Client workspace">
        <Link href="/broker/leads" aria-current="page">
          <Inbox className="size-4" aria-hidden="true" />
          Lead inbox
        </Link>
        <Link href="/broker/leads/requirements">
          <ClipboardList className="size-4" aria-hidden="true" />
          Requirements
        </Link>
        <Link href="/broker/pipeline">
          <Columns3 className="size-4" aria-hidden="true" />
          Pipeline
        </Link>
        <Link href="/broker/follow-ups">
          <Clock3 className="size-4" aria-hidden="true" />
          Follow-ups
        </Link>
        <Link href="/broker/visits">
          <CalendarCheck2 className="size-4" aria-hidden="true" />
          Site visits
        </Link>
      </nav>
      <details className="crm-date-refinements" open={!!(f.from || f.to || f.responseSla)}>
        <summary>
          <Filter className="size-4" /> Record dates
        </summary>
        <div className="crm-date-fields">
          <label className="text-xs text-muted">
            From date
            <Input aria-label="From date" type="date" value={f.from?.slice(0, 10) ?? ''} onChange={(e) => setF({ from: e.target.value || null })} />
          </label>
          <label className="text-xs text-muted">
            To date
            <Input aria-label="To date" type="date" value={f.to?.slice(0, 10) ?? ''} onChange={(e) => setF({ to: e.target.value || null })} />
          </label>
          <label className="text-xs text-muted">
            Date field
            <Select value={f.dateField ?? 'createdAt'} onChange={(e) => setF({ dateField: e.target.value })}>
              <option value="createdAt">Lead created</option>
              <option value="stageChangedAt">Stage changed</option>
            </Select>
          </label>
          {f.responseSla && (
            <Button size="sm" variant="secondary" onClick={() => setF({ responseSla: null })}>
              SLA eligible leads · clear
            </Button>
          )}
          {(f.from || f.to) && (
            <Button size="sm" variant="ghost" onClick={() => setF({ from: null, to: null, dateField: null, responseSla: null })}>
              Clear dates
            </Button>
          )}
        </div>
      </details>
      <div className="crm-list-controls">
        <Segmented value={f.view ?? ''} onChange={(v) => setF({ view: v || null })} options={views} />
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-10 w-64"
            icon={<Search className="size-4" />}
            placeholder="Lead ID, name, phone…"
            aria-label="Search leads"
            defaultValue={f.q}
            onKeyDown={(e) => e.key === 'Enter' && setF({ q: (e.target as HTMLInputElement).value || null })}
          />
          <Select aria-label="Lead source" className="h-10 w-40 text-sm" value={f.source ?? ''} onChange={(e) => setF({ source: e.target.value || null })}>
            <option value="">All sources</option>
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s}>
                {LEAD_SOURCE_LABELS[s]}
              </option>
            ))}
          </Select>
          <Select aria-label="Lead stage" className="h-10 w-36 text-sm" value={f.stage ?? ''} onChange={(e) => setF({ stage: e.target.value || null })}>
            <option value="">All stages</option>
            {LEAD_STAGES.map((s) => (
              <option key={s} value={s}>
                {LEAD_STAGE_LABELS[s]}
              </option>
            ))}
          </Select>
          <Select aria-label="Bedrooms" className="h-10 w-32 text-sm" value={f.bedrooms ?? ''} onChange={(e) => setF({ bedrooms: e.target.value || null })}>
            <option value="">Any BHK</option>
            {clientBedroomChoices.map((rooms) => (
              <option key={rooms} value={rooms}>
                {rooms} BHK
              </option>
            ))}
          </Select>
          <Select
            aria-label="Lead temperature"
            className="h-10 w-32 text-sm"
            value={f.temperature ?? ''}
            onChange={(e) => setF({ temperature: e.target.value || null })}
          >
            <option value="">Any temp</option>
            <option value="HOT">🔥 Hot</option>
            <option value="WARM">☀️ Warm</option>
            <option value="COLD">❄️ Cold</option>
          </Select>
          <Select
            aria-label="Lead assignee"
            disabled={!admin}
            className="h-10 w-40 text-sm"
            value={f.assignedToId ?? ''}
            onChange={(e) => setF({ assignedToId: e.target.value || null })}
          >
            <option value="">Anyone</option>
            <option value="none">Unassigned</option>
            {team.data?.members.map((m: any) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Sort leads" className="h-10 w-40 text-sm" value={f.sort ?? ''} onChange={(e) => setF({ sort: e.target.value || null })}>
            <option value="">Recent activity</option>
            <option value="created">Newest</option>
            <option value="score">Score (hot पहले)</option>
            <option value="followup">Next follow-up</option>
          </Select>
          {Object.keys(f).some((k) => !['view', 'page'].includes(k)) && (
            <button className="flex items-center gap-1 text-sm font-semibold text-brand-600" onClick={() => router.replace(pathname)}>
              <X className="size-4" /> Clear
            </button>
          )}
          <ClientRequirementFilters
            value={{ bedrooms: f.bedrooms ?? '', minBudget: f.minBudget ?? '', maxBudget: f.maxBudget ?? '' }}
            onApply={(next) => setF(next)}
          />
        </div>
      </div>

      {sel.length > 0 && (
        <div className="sticky top-16 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl">
          <span className="font-semibold">{sel.length} selected</span>
          <Select
            aria-label="Assign selected leads"
            disabled={!admin}
            className="h-9 w-44 border-white/20 bg-white/10 text-sm text-white"
            value=""
            onChange={(e) => e.target.value && bulk.mutate({ action: 'assign', value: e.target.value === 'none' ? null : e.target.value })}
          >
            <option value="">Assign to…</option>
            <option value="none">Unassign</option>
            {team.data?.members.map((m: any) => (
              <option key={m.id} value={m.id} className="text-fg">
                {m.name}
              </option>
            ))}
          </Select>
          <>
            <Select
              aria-label="Change selected leads stage"
              disabled={!canEdit}
              className="h-9 w-40 border-white/20 bg-white/10 text-sm text-white"
              value=""
              onChange={(e) => e.target.value && bulk.mutate({ action: 'stage', value: e.target.value })}
            >
              <option value="">Move to stage…</option>
              {LEAD_STAGES.filter((stage) => stage !== 'SHORTLISTED').map((s) => (
                <option key={s} value={s} className="text-fg">
                  {LEAD_STAGE_LABELS[s]}
                </option>
              ))}
            </Select>
            <Button
              access={canEdit}
              size="sm"
              variant="secondary"
              onClick={() => {
                const t = prompt('Tag');
                if (t) bulk.mutate({ action: 'tag', value: t });
              }}
            >
              + Tag
            </Button>
          </>
          <Button
            access={canDelete}
            size="sm"
            variant="danger"
            onClick={() => confirm(`${sel.length} leads delete करें?`) && bulk.mutate({ action: 'delete' })}
          >
            <Trash2 className="size-4" />
          </Button>
          <button className="ml-auto" onClick={() => setSel([])} aria-label="Clear selection">
            <X className="size-5" />
          </button>
        </div>
      )}

      {q.error ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <div className="space-y-2">{<LoadingArtwork className="col-span-full h-16" />}</div>
      ) : !items.length ? (
        <Empty
          icon={<Inbox className="size-6" />}
          title="यहाँ कोई lead नहीं"
          text={admin ? 'Housing / 99acres / MagicBricks inbox और WhatsApp connect करें — leads अपने-आप आएँगी।' : 'आपको assign होते ही leads यहाँ दिखेंगी।'}
          action={
            <Button access={admin && (!delegated || hasDelegatedAccess(user, 'automation', 'connection_status'))} href="/broker/connectors">
              Connectors setup करें
            </Button>
          }
        />
      ) : (
        <div className="card overflow-x-auto" role="region" aria-label="Lead listing" tabIndex={0}>
          <div className="lg:min-w-[1060px]">
            <div
              className={cn(
                'hidden items-center gap-3 border-b border-line bg-surface-2 px-4 py-2.5 text-xs font-semibold text-muted uppercase lg:grid',
                leadColumns,
              )}
            >
              <input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? [] : items.map((l) => l.id))} aria-label="Select all" />
              <span>Lead</span>
              <span>Location</span>
              <span>Stage</span>
              <span>Requirement</span>
              <span>Owner</span>
              <span className="text-right">Actions</span>
              <span>Source</span>
            </div>
            <div className="divide-y divide-line">
              {items.map((l) => {
                const enquiry = leadEnquiryOverview(l);
                return (
                  <div
                    key={l.id}
                    className={cn(
                      'grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition hover:bg-surface-2',
                      leadColumns,
                      sel.includes(l.id) && 'bg-brand-50/60 dark:bg-brand-500/10',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={sel.includes(l.id)}
                      onChange={() => setSel(sel.includes(l.id) ? sel.filter((x) => x !== l.id) : [...sel, l.id])}
                      aria-label={`Select ${l.name}`}
                    />
                    <Link href={`/broker/leads/${l.id}`} className="min-w-0">
                      <p className="flex items-center gap-2 truncate font-semibold">
                        {l.name} <TempBadge t={l.temperature} />
                        {l.scoredAt && (
                          <span className="text-xs font-semibold text-muted" title={(l.scoreReasons ?? []).join(' · ')}>
                            {l.score}
                          </span>
                        )}
                        {l.repeatCount > 0 && (
                          <span className="rounded bg-brand-100 px-1.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-300">
                            ×{l.repeatCount + 1}
                          </span>
                        )}
                        {l.tags?.includes('verified-tenant') && (
                          <span className="rounded bg-emerald-100 px-1.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            ✓ Verified tenant
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {l.reference && `${l.reference} · `}
                        {l.phone} · {timeAgo(l.lastActivityAt ?? l.createdAt)}
                        {l.nextFollowUpAt
                          ? ` · ⏰ ${formatUiDateTime(new Date(l.nextFollowUpAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
                          : ''}
                      </p>
                      <div className="mt-1 flex gap-1.5 lg:hidden">
                        <StageBadge stage={l.stage} />
                      </div>
                      <p className="mt-1 text-xs text-muted lg:hidden">{[enquiry.location, enquiry.summary].filter(Boolean).join(' · ')}</p>
                      <div className="mt-1 lg:hidden">
                        <SourceBadge source={l.source} />
                      </div>
                    </Link>
                    <p className="hidden min-w-0 truncate text-xs text-muted lg:block" title={enquiry.location}>
                      {enquiry.location || 'Not recorded'}
                    </p>
                    <div className="hidden lg:block">
                      <StageBadge stage={l.stage} />
                    </div>
                    <p className="hidden min-w-0 truncate text-xs text-muted lg:block" title={enquiry.summary}>
                      {enquiry.summary || 'Not recorded'}
                    </p>
                    <div className="hidden min-w-0 items-center gap-2 lg:flex">
                      {l.assignedTo ? (
                        <>
                          <Avatar name={l.assignedTo.name} src={l.assignedTo.avatarUrl} size={24} />
                          <span className="truncate text-xs">{l.assignedTo.name.split(' ')[0]}</span>
                        </>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-amber-600">
                          <UserPlus className="size-3.5" /> Unassigned
                        </span>
                      )}
                    </div>
                    <div className="col-span-2 col-start-2 flex flex-nowrap items-center justify-end gap-1.5 lg:col-span-1 lg:col-start-auto [&>a]:shrink-0 [&>button]:shrink-0">
                      <Button size="icon-sm" variant="secondary" href={leadDialUrl(l.phone)} disabled={!leadDialUrl(l.phone)} aria-label="Call">
                        <Phone className="size-4" />
                      </Button>
                      {canUseBrokerChat(user) && (
                        <>
                          <Button size="icon-sm" variant="whatsapp" href={leadInboxUrl(l.id)} aria-label="WhatsApp">
                            <MessageCircle className="size-4" />
                          </Button>
                          <Button size="icon-sm" variant="secondary" href={leadInboxUrl(l.id, 'SMS')} aria-label={`Text ${l.name}`} title="SMS">
                            <MessageSquareText className="size-4" />
                          </Button>
                          <Button size="icon-sm" variant="secondary" href={leadInboxUrl(l.id, 'EMAIL')} aria-label={`Email ${l.name}`} title="Email">
                            <Mail className="size-4" />
                          </Button>
                        </>
                      )}
                    </div>
                    <div className="hidden min-w-0 lg:block">
                      <SourceBadge source={l.source} />
                      {l.sourceDetail && (
                        <p className="mt-0.5 truncate text-xs text-subtle" title={l.sourceDetail}>
                          {l.sourceDetail}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {q.data && q.data.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
              <span className="text-muted">
                Page {q.data.page} of {q.data.totalPages}
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={q.data.page <= 1} onClick={() => setF({ page: String(q.data!.page - 1) })}>
                  Prev
                </Button>
                <Button size="sm" variant="secondary" disabled={q.data.page >= q.data.totalPages} onClick={() => setF({ page: String(q.data!.page + 1) })}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={() => q.refetch()} />
    </div>
  );
}

function ImportDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState<any>(null);
  const m = useApiMutation(() => post('/leads/import', { csv }), { onSuccess: (r) => (setResult(r), onDone()) });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => (onOpenChange(v), !v && (setResult(null), setCsv('')))}
      title="CSV / Excel से leads import"
      description="पहली row में headers हों: Name, Phone, Email, Source, Notes. Excel file को “CSV” में save करके upload करें।"
      size="lg"
      footer={
        !result && (
          <Button onClick={() => m.mutate(undefined)} loading={m.isPending} disabled={!csv}>
            <Filter className="size-4" /> Import
          </Button>
        )
      }
    >
      {result ? (
        <div className="space-y-2 text-sm">
          <p>
            ✅ <b>{result.created}</b> नई leads · 🔁 <b>{result.merged}</b> duplicates merged · ❌ <b>{result.failed}</b> failed
          </p>
          {result.errors.map((e: any) => (
            <p key={e.row} className="text-rose-600">
              Row {e.row}: {e.error}
            </p>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line p-4 font-semibold text-muted hover:border-brand-400">
            <Upload className="size-5" /> CSV file चुनें
            <input type="file" accept=".csv,text/csv" hidden onChange={async (e) => setCsv((await e.target.files?.[0]?.text()) ?? '')} />
          </label>
          <Textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="Name,Phone,Email,Source,Notes" className="font-mono text-xs" />
        </div>
      )}
    </Dialog>
  );
}

export default function LeadsPage() {
  return (
    <Suspense>
      <LeadsInner />
    </Suspense>
  );
}
