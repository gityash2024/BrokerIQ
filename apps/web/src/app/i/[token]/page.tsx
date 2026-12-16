'use client';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { use, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { formatINR } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { cn, formatDate, img } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge, Logo } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/field';
import { ApiErrorState } from '@/components/ui/api-error';
import { OtpConfirm } from '@/components/site/otp-confirm';

const TONE: Record<string, string> = { GOOD: 'text-emerald-600', OK: 'text-sky-600', DAMAGED: 'text-amber-600', MISSING: 'text-rose-600' };

/** Public move-in / move-out checklist: landlord and tenant review it and confirm with an OTP. */
export default function InspectionPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [party, setParty] = useState<'TENANT' | 'LANDLORD'>('TENANT');
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['inspection', token], queryFn: () => api<any>(`/public/inspections/${token}`, { auth: false }) });
  const v = q.data;
  const disputeList = Object.entries(v?.disputes ?? {}) as ['LANDLORD' | 'TENANT', { reason: string; at: string }][];
  const hasDispute = disputeList.length > 0;
  const ownDispute = v?.disputes?.[party];
  const ownConfirmedAt = party === 'TENANT' ? v?.tenantConfirmedAt : v?.landlordConfirmedAt;
  const showOtp = disputing ? reason.trim().length >= 3 : !hasDispute || Boolean(ownConfirmedAt);
  const prev = (room: string, item: string) => v?.moveIn?.rooms?.find((r: any) => r.name === room)?.items.find((x: any) => x.name === item)?.condition;
  return (
    <main className="min-h-screen bg-surface-2 px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-4">
        {q.isError ? (
          <ApiErrorState error={q.error} />
        ) : !v ? (
          <LoadingArtwork className="h-96" />
        ) : (
          <>
            <div className="card p-5">
              <p className="text-xs text-muted">
                {v.kind === 'MOVE_IN' ? 'Move-in' : 'Move-out'} checklist · Version {v.version}
              </p>
              <h1 className="font-display text-xl font-semibold" data-no-i18n>
                {v.property}
              </h1>
              <p className="text-sm text-muted">
                Landlord: <span data-no-i18n>{v.landlord.name}</span> · Tenant: <span data-no-i18n>{v.tenant.name}</span> · <span data-no-i18n>{v.firm}</span>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge tone={v.landlordConfirmedAt ? 'success' : 'warning'}>
                  Landlord {v.disputes?.LANDLORD ? 'disputed' : v.landlordConfirmedAt ? '✓' : 'pending'}
                </Badge>
                <Badge tone={v.tenantConfirmedAt ? 'success' : 'warning'}>
                  Tenant {v.disputes?.TENANT ? 'disputed' : v.tenantConfirmedAt ? '✓' : 'pending'}
                </Badge>
                <Button size="xs" variant="secondary" href={v.pdfUrl} external>
                  <FileDown className="size-3.5" /> PDF
                </Button>
              </div>
            </div>
            {v.rooms.map((r: any) => (
              <div key={r.name} className="card p-4">
                <p className="mb-2 font-semibold" data-no-i18n>
                  {r.name}
                </p>
                <ul className="divide-y divide-line text-sm">
                  {r.items.map((it: any) => (
                    <li key={it.name} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="flex-1" data-no-i18n>
                        {it.name}
                        {it.note && <span className="block text-xs text-muted">{it.note}</span>}
                      </span>
                      {v.moveIn && <span className="text-xs text-muted">पहले: {prev(r.name, it.name) ?? '-'}</span>}
                      <span className={cn('font-semibold', TONE[it.condition])}>{it.condition}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {v.photos?.length > 0 && (
              <div className="card p-4">
                <p className="mb-2 font-semibold">Photos ({v.photos.length})</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {v.photos.map((u: string) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer" className="block aspect-[4/3] overflow-hidden rounded-xl bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img(u, 320)} alt="" loading="lazy" className="size-full object-cover" />
                    </a>
                  ))}
                </div>
              </div>
            )}
            <div className="card space-y-1 p-4 text-sm">
              {Object.entries(v.meters ?? {}).map(([k, val]) => (
                <p key={k}>
                  {k} meter: <b>{String(val)}</b>
                  {v.moveIn?.meters?.[k] ? <span className="text-muted"> (move-in: {v.moveIn.meters[k]})</span> : null}
                </p>
              ))}
              {v.keys != null && (
                <p>
                  चाबियाँ: <b>{v.keys}</b>
                </p>
              )}
              {v.notes && <p data-no-i18n>{v.notes}</p>}
              {v.kind === 'MOVE_OUT' && v.depositAmount != null && (
                <div className="mt-2 rounded-xl bg-surface-2 p-3">
                  <p>Security deposit: {formatINR(v.depositAmount)}</p>
                  {(v.deductions ?? []).map((d: any) => (
                    <p key={d.reason} className="text-rose-600">
                      − <span data-no-i18n>{d.reason}</span>: {formatINR(d.amount)}
                    </p>
                  ))}
                  <p className="font-semibold">Refund: {formatINR(v.refundAmount ?? 0)}</p>
                </div>
              )}
              <p className="text-xs text-muted">आख़िरी बदलाव: {formatDate(v.updatedAt)}</p>
            </div>
            <div className="card space-y-3 p-4">
              {disputeList.map(([side, dispute]) => (
                <div key={side} className="rounded-xl bg-surface-2 p-3 text-sm">
                  <p className="font-semibold">{side === 'LANDLORD' ? 'Landlord' : 'Tenant'} raised an issue</p>
                  <p className="break-words" data-no-i18n>
                    {dispute.reason}
                  </p>
                </div>
              ))}
              {hasDispute && <p className="text-sm text-muted">The broker can resolve the issue and save a new version for confirmation.</p>}
              <Segmented
                value={party}
                onChange={(side) => {
                  setParty(side);
                  setDisputing(false);
                  setReason('');
                }}
                options={[
                  { value: 'TENANT', label: 'मैं tenant हूँ' },
                  { value: 'LANDLORD', label: 'मैं landlord हूँ' },
                ]}
              />
              {!ownDispute && (
                <>
                  {!ownConfirmedAt && (
                    <Button size="sm" variant="secondary" onClick={() => setDisputing(!disputing)}>
                      {disputing ? 'Cancel issue' : 'Raise an issue'}
                    </Button>
                  )}
                  {disputing && (
                    <Textarea
                      aria-label="Describe the issue"
                      placeholder="Describe the issue"
                      maxLength={1000}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  )}
                  {showOtp && (
                    <OtpConfirm
                      key={`${party}-${v.version}-${disputing}`}
                      label={
                        disputing
                          ? 'Verify your issue with an OTP'
                          : `${party === 'TENANT' ? v.tenant.name : v.landlord.name} — ऊपर की बातें सही हैं, confirm करें`
                      }
                      done={!!ownConfirmedAt}
                      doneText={`Confirmed — ${formatDate(ownConfirmedAt)}`}
                      requestPath={`/public/inspections/${token}/otp`}
                      confirmPath={`/public/inspections/${token}/${disputing ? 'dispute' : 'confirm'}`}
                      body={{ party, version: v.version, ...(disputing ? { reason } : {}) }}
                      onDone={() => {
                        setDisputing(false);
                        setReason('');
                        void q.refetch();
                      }}
                    />
                  )}
                </>
              )}
            </div>
            <p className="flex items-center justify-center gap-2 text-xs text-muted">
              Powered by <Logo className="h-4" />
            </p>
          </>
        )}
      </div>
    </main>
  );
}
