'use client';
import { BackButton } from '@/components/ui/back-button';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, ExternalLink, FileSignature, PenLine, Plus, MessageCircle } from 'lucide-react';
import {
  agreementPartyLabel,
  agreementDigitalLabel,
  formatINR,
  rentAgreementForm,
  rentAgreementLeasePrefill,
  rentAgreementPayload,
  type LeaseRecord,
  type RentAgreementField,
  type RentAgreementRecord,
} from '@brokeriq/shared';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Button } from '../ui/button';
import { Field, Input, Select, Textarea } from '../ui/field';
import { Dialog } from '../ui/dialog';
import { ApiErrorState } from '../ui/api-error';
import { Badge, Empty } from '../ui/misc';
import { PageHeader } from '@/components/panel/shell';
import { useFlag } from '@/lib/config';

const STEPS = [
  [
    'Haryana e-stamp paper',
    'egrashry.nic.in पर "e-Stamp" से stamp duty भरें और e-stamp paper निकलवाएँ (11 महीने के agreement पर आम तौर पर कम duty लगती है)।',
    'https://egrashry.nic.in',
  ],
  ['Print और sign', 'नीचे वाला draft e-stamp paper पर print करें। दोनों पक्ष और 2 गवाह हर page पर sign करें।', null],
  ['Police verification', 'Tenant की police verification Haryana Police की Harsamay service से online करवाएँ।', 'https://harsamay.gov.in'],
] as const;

/** Draft 11-month rent agreement → PDF, plus the Haryana e-stamp / police verification steps. */
export function Agreements() {
  const q = useQuery({ queryKey: ['agreements'], queryFn: () => api<RentAgreementRecord[]>('/agreements') });
  const pathname = usePathname();
  const [sign, setSign] = useState<RentAgreementRecord | null>(null);
  const [digital, setDigital] = useState<RentAgreementRecord | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const esignOn = useFlag('agreement_esign');
  const provider = useQuery({
    queryKey: ['agreement-digital-config'],
    queryFn: () => api<{ available: boolean }>('/agreements/digital-signing/config'),
    enabled: esignOn,
  });
  const refreshDigital = async (id: string) => {
    setRefreshing(id);
    try {
      await api(`/agreements/${id}/digital-sign/refresh`, { method: 'POST' });
      await q.refetch();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setRefreshing(null);
    }
  };
  const download = async (id: string) => {
    try {
      const { url } = await api<{ url: string }>(`/agreements/${id}/link`, { method: 'POST' });
      window.location.href = url; // attachment download — stays on this page
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <>
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {STEPS.map(([t, d, link], i) => (
          <div key={t} className="card p-4 text-sm">
            <p className="font-semibold">
              {i + 1}. {t}
            </p>
            <p className="mt-1 text-muted">{d}</p>
            {link && (
              <a href={link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
                खोलें <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        ))}
      </div>
      <div className="mb-4 flex justify-end">
        <Button href={`${pathname}/new`}>
          <Plus className="size-4" /> नया agreement
        </Button>
      </div>
      {q.isLoading ? (
        <LoadingArtwork className="h-32" />
      ) : q.isError ? (
        <ApiErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <Empty
          icon={<FileSignature className="size-6" />}
          title="अभी कोई agreement नहीं"
          text="Details भरें — 11 महीने का draft PDF तुरंत बनेगा।"
          action={<Button href={`${pathname}/new`}>Agreement बनाएँ</Button>}
        />
      ) : (
        <div className="space-y-3">
          {q.data.map((a) => {
            const digitalPending = a.digitalSigning?.status === 'STARTING' || a.digitalSigning?.status === 'SENT';
            return (
              <div key={a.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words font-semibold" data-no-i18n>
                      {a.landlordName} → {a.tenantName}
                    </p>
                    <Badge>Version {a.version}</Badge>
                    <Badge tone={a.signStatus === 'SIGNED' ? 'success' : 'neutral'}>
                      {agreementDigitalLabel(a) ??
                        (a.signStatus === 'SIGNED'
                          ? 'Confirmed'
                          : a.signStatus === 'SIGNING'
                            ? 'Awaiting confirmation'
                            : a.signStatus === 'SUPERSEDED'
                              ? 'Invitations closed'
                              : a.isLatest
                                ? 'Draft'
                                : 'Previous version')}
                    </Badge>
                  </div>
                  <p className="truncate text-sm text-muted">
                    <span data-no-i18n>{a.propertyAddress}</span> · {formatINR(a.rent)}/month · {formatDate(a.startDate)} से {a.months} महीने
                  </p>
                  {(a.signStatus === 'SIGNING' || a.signStatus === 'SIGNED') && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(a.signatures ?? []).map((s) => (
                        <Badge key={s.party} tone={s.signedAt ? 'success' : 'warning'}>
                          {s.party === 'LANDLORD' ? 'Landlord' : 'Tenant'} · {agreementPartyLabel(s)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {a.isLatest && (
                    <Button size="sm" variant="secondary" href={`${pathname}/new?revise=${encodeURIComponent(a.id)}`}>
                      <PenLine className="size-4" /> New version
                    </Button>
                  )}
                  {esignOn && a.isLatest && a.signStatus !== 'SIGNED' && !digitalPending && (
                    <Button size="sm" onClick={() => setSign(a)}>
                      <PenLine className="size-4" /> {a.signStatus === 'SIGNING' ? 'दोबारा भेजें' : 'OTP से sign करवाएँ'}
                    </Button>
                  )}
                  {esignOn && a.isLatest && a.signStatus === 'DRAFT' && !a.digitalSigning && provider.data?.available && (
                    <Button size="sm" variant="secondary" onClick={() => setDigital(a)}>
                      <FileSignature className="size-4" /> Digital signature
                    </Button>
                  )}
                  {esignOn && digitalPending && (
                    <Button size="sm" loading={refreshing === a.id} onClick={() => refreshDigital(a.id)}>
                      Refresh signing status
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => download(a.id)}>
                    <Download className="size-4" /> PDF
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-6 text-xs text-subtle">यह एक standard template है, legal सलाह नहीं। ज़रूरत हो तो किसी वकील से जाँच करवाएँ।</p>
      <SignDialog key={sign?.id ?? 'closed'} agreement={sign} onClose={() => setSign(null)} onSent={() => q.refetch()} />
      {digital && <DigitalSignDialog agreement={digital} onClose={() => setDigital(null)} onSent={() => q.refetch()} />}
    </>
  );
}

function DigitalSignDialog({ agreement, onClose, onSent }: { agreement: RentAgreementRecord; onClose: () => void; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Digital signature"
    >
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          setBusy(true);
          try {
            await api(`/agreements/${agreement.id}/digital-sign`, {
              method: 'POST',
              body: { landlordEmail: fields.get('landlord'), tenantEmail: fields.get('tenant'), consentToSendAgreement: fields.has('consent') },
            });
            toast.success('Digital signature request recorded');
            onClose();
          } catch (error) {
            toast.error(errorMessage(error));
          } finally {
            onSent();
            setBusy(false);
          }
        }}
      >
        <Field label={`Landlord email · ${agreement.landlordName}`}>
          <Input name="landlord" type="email" required />
        </Field>
        <Field label={`Tenant email · ${agreement.tenantName}`}>
          <Input name="tenant" type="email" required />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input name="consent" type="checkbox" required className="mt-1" />
          <span>I have permission to send this agreement and the signer emails to eMudhra for digital signing.</span>
        </label>
        <Button type="submit" loading={busy}>
          Send for digital signing
        </Button>
      </form>
    </Dialog>
  );
}

export function AgreementCreatePage() {
  return (
    <Suspense fallback={<LoadingArtwork className="h-32" />}>
      <AgreementFormRoute />
    </Suspense>
  );
}

function AgreementFormRoute() {
  const params = useSearchParams();
  const version = params.get('revise');
  const leaseId = version ? null : params.get('lease');
  const query = useQuery({
    queryKey: ['agreement', version],
    queryFn: () => api<RentAgreementRecord>('/agreements/' + encodeURIComponent(version!)),
    enabled: !!version,
  });
  const lease = useQuery({
    queryKey: ['agreement-prefill-lease', leaseId],
    queryFn: () => api<LeaseRecord>('/broker/tenancies/' + encodeURIComponent(leaseId!)),
    enabled: !!leaseId,
  });
  if ((version && query.isPending) || (leaseId && lease.isPending)) return <LoadingArtwork className="h-32" />;
  if (query.isError) return <ApiErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (lease.isError) return <ApiErrorState error={lease.error} onRetry={() => lease.refetch()} />;
  return <AgreementForm key={version ?? leaseId ?? 'new'} source={query.data} lease={lease.data} />;
}

function AgreementForm({ source, lease }: { source?: RentAgreementRecord; lease?: LeaseRecord }) {
  const router = useRouter();
  const path = usePathname();
  const back = path.replace(/\/new$/, '');
  const client = useQueryClient();
  const [f, setF] = useState(() => rentAgreementForm(source ?? (lease && rentAgreementLeasePrefill(lease))));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const a = await api<RentAgreementRecord>(source ? '/agreements/' + source.id + '/revisions' : '/agreements', {
        method: 'POST',
        body: { ...rentAgreementPayload(f), listingId: lease?.listingId },
      });
      toast.success(source ? 'New version saved' : 'Agreement बन गया');
      await client.invalidateQueries({ queryKey: ['agreements'] });
      router.replace(back);
      try {
        const { url } = await api<{ url: string }>(`/agreements/${a.id}/link`, { method: 'POST' });
        window.location.assign(url);
      } catch (error) {
        toast.error(errorMessage(error));
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const inp = (k: RentAgreementField, label: string, props: Record<string, any> = {}) => (
    <Field label={label}>
      <Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} />
    </Field>
  );
  return (
    <div className="space-y-5">
      <PageHeader
        title={source ? 'Revise rent agreement' : 'New rent agreement'}
        subtitle={
          source?.signStatus === 'SIGNING'
            ? 'Saving a new version closes the existing OTP invitations. The previous version stays in the agreement list.'
            : source
              ? 'Edits are saved as a new version. Earlier versions remain in the agreement list.'
              : undefined
        }
        actions={
          <BackButton href={back} variant="secondary">
            Back to agreements
          </BackButton>
        }
      />
      <section className="card mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          {inp('landlordName', 'Owner (Licensor) का नाम')}
          {inp('landlordPhone', 'Owner mobile')}
          <div className="sm:col-span-2">{inp('landlordAddress', 'Owner का पता')}</div>
          {inp('tenantName', 'Tenant (Licensee) का नाम')}
          {inp('tenantPhone', 'Tenant mobile')}
          <div className="sm:col-span-2">{inp('tenantAddress', 'Tenant का स्थायी पता')}</div>
          <div className="sm:col-span-2">{inp('propertyAddress', 'Property का पूरा पता')}</div>
          {inp('rent', 'Rent (₹/month)', { inputMode: 'numeric' })}
          {inp('deposit', 'Security deposit (₹)', { inputMode: 'numeric' })}
          {inp('maintenance', 'Maintenance (₹/month)', { inputMode: 'numeric' })}
          {inp('startDate', 'Start date', { type: 'date' })}
          {inp('months', 'Agreement duration (months)', { inputMode: 'numeric' })}
          {inp('lockInMonths', 'Lock-in (महीने)', { inputMode: 'numeric' })}
          {inp('noticeMonths', 'Notice period (महीने)', { inputMode: 'numeric' })}
          {inp('escalationPct', 'Renewal पर बढ़ोतरी (%)', { inputMode: 'numeric' })}
          <Field label="Furnishing">
            <Select value={f.furnishing} onChange={(e) => setF({ ...f, furnishing: e.target.value })}>
              <option value="">—</option>
              <option value="FULLY_FURNISHED">Fully furnished</option>
              <option value="SEMI_FURNISHED">Semi-furnished</option>
              <option value="UNFURNISHED">Unfurnished</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="और शर्तें (हर line एक)">
              <Textarea rows={3} value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} />
            </Field>
          </div>
        </div>
        <Button onClick={save} loading={busy} disabled={!f.landlordName || !f.tenantName || !f.propertyAddress || !f.rent || !f.startDate}>
          {source ? 'Save new version and PDF' : 'PDF बनाएँ'}
        </Button>
      </section>
    </div>
  );
}

/** Sends both parties a link to read the agreement and confirm it with an OTP (email, or the firm's own WhatsApp when there is no email). */
function SignDialog({ agreement, onClose, onSent }: { agreement: RentAgreementRecord | null; onClose: () => void; onSent: () => void }) {
  const [f, setF] = useState({
    landlordEmail: agreement?.signatures?.find((party) => party.party === 'LANDLORD')?.email ?? '',
    tenantEmail: agreement?.signatures?.find((party) => party.party === 'TENANT')?.email ?? '',
  });
  const [busy, setBusy] = useState(false);
  const reachable = (email: string, phone?: string | null) => !!email.trim() || !!phone;
  // Parties the firm's WhatsApp couldn't reach (24h window): forwarded from the broker's own WhatsApp.
  const [manual, setManual] = useState<{ party: string; name: string; waLink: string }[]>([]);
  const send = async () => {
    if (!agreement) return;
    setBusy(true);
    try {
      const r = await api<{ manual?: { party: string; name: string; waLink: string }[]; failed?: string[] }>(`/agreements/${agreement.id}/sign`, {
        method: 'POST',
        body: f,
      });
      onSent();
      setManual(r.manual ?? []);
      if (r.failed?.length) {
        toast.error(`Invitation delivery failed: ${r.failed.map((side) => (side === 'LANDLORD' ? 'Landlord' : 'Tenant')).join(', ')}`);
        return;
      }
      if (r.manual?.length) {
        toast.success('Link तैयार — नीचे के button से अपने WhatsApp से भेजें');
        return;
      }
      toast.success('Confirmation invitations sent');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={!!agreement}
      onOpenChange={(v) => !v && (setManual([]), onClose())}
      title="OTP से sign करवाएँ"
      description="Landlord और tenant को link जाएगा — agreement पढ़कर OTP से confirm करेंगे। Email न हो तो link और OTP आपकी firm के अपने WhatsApp से जाएँगे। Final PDF में confirmation certificate (समय, IP, SHA-256) जुड़ जाता है।"
      footer={
        <Button
          onClick={send}
          loading={busy}
          disabled={!agreement || !reachable(f.landlordEmail, agreement.landlordPhone) || !reachable(f.tenantEmail, agreement.tenantPhone)}
        >
          Link भेजें
        </Button>
      }
    >
      <div className="space-y-3">
        {manual.length > 0 && (
          <div className="space-y-2 rounded-xl bg-emerald-50 p-3 text-sm dark:bg-emerald-500/10">
            <p>इन्होंने पिछले 24 घंटे में आपके business WhatsApp पर message नहीं किया, इसलिए link अपने WhatsApp से भेजें:</p>
            <div className="flex flex-wrap gap-2">
              {manual.map((m) => (
                <Button key={m.party} size="sm" variant="whatsapp" external href={m.waLink}>
                  <MessageCircle className="size-4" /> <span data-no-i18n>{m.name}</span>
                </Button>
              ))}
            </div>
          </div>
        )}
        <Field
          label={`Landlord email${agreement ? ` (${agreement.landlordName})` : ''}`}
          hint={agreement?.landlordPhone ? `खाली छोड़ें तो WhatsApp ${agreement.landlordPhone} पर जाएगा` : undefined}
          required={!agreement?.landlordPhone}
        >
          <Input type="email" value={f.landlordEmail} onChange={(e) => setF({ ...f, landlordEmail: e.target.value })} data-no-i18n />
        </Field>
        <Field
          label={`Tenant email${agreement ? ` (${agreement.tenantName})` : ''}`}
          hint={agreement?.tenantPhone ? `खाली छोड़ें तो WhatsApp ${agreement.tenantPhone} पर जाएगा` : undefined}
          required={!agreement?.tenantPhone}
        >
          <Input type="email" value={f.tenantEmail} onChange={(e) => setF({ ...f, tenantEmail: e.target.value })} data-no-i18n />
        </Field>
        <p className="text-xs text-muted">Electronic confirmation सहमति का सबूत है; stamp duty / registration की जगह नहीं लेता।</p>
      </div>
    </Dialog>
  );
}
