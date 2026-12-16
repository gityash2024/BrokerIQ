'use client';
import { useRouteState } from '@/lib/navigation';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  BadgeCheck,
  Building2,
  Camera,
  Clock,
  ContactRound,
  ExternalLink,
  Globe,
  ImagePlus,
  MessageSquareText,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { api, compressImage, errorMessage, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { patch, useApiMutation } from '@/lib/hooks';
import { cn, img, SITE_URL } from '@/lib/utils';
import { PageHeader } from '@/components/panel/shell';
import { KycCard, ProfileForm } from '@/components/panel/profile-form';
import { CopyField } from '@/components/panel/integration-card';
import { Button } from '@/components/ui/button';
import { Chip, Field, Input, Textarea } from '@/components/ui/field';
import { Avatar, Badge, PageLoader, Switch } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';
import { BrandingSettings, VisitingCardPanel } from '@/components/broker/growth-tools';
import { useConfig, useFlag, useFreeMode } from '@/lib/config';
import { hasDelegatedAccess, moduleAllowed, type LocalityListItem, type MicrositeShare } from '@brokeriq/shared';

const DAYS = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];

export default function SettingsPage() {
  const { user } = useAuth();
  const { modules } = useConfig();
  const cardOn = useFlag('visiting_card');
  if (user?.role === 'BROKER_AGENT' || user?.role === 'SUB_BROKER_ADMIN')
    return (
      <>
        <PageHeader
          title="My account"
          subtitle="Your personal profile and account settings"
          actions={
            user.role === 'SUB_BROKER_ADMIN' && (
              <Button href="/broker/kyc?view=mine" size="sm" variant="secondary">
                <ShieldCheck className="size-4" /> My KYC
              </Button>
            )
          }
        />
        <ProfileForm />
        {user.role === 'BROKER_AGENT' &&
          user.organization?.slug &&
          cardOn &&
          moduleAllowed(modules, 'visiting_card', user.role) &&
          hasDelegatedAccess(user, 'visiting_card', 'view') && (
            <section aria-label="Visiting card" className="mt-6 space-y-3">
              <h2 className="font-display text-xl font-semibold">Visiting card</h2>
              <VisitingCardPanel slug={user.organization.slug} />
            </section>
          )}
      </>
    );
  return <FirmSettingsPage />;
}

function FirmSettingsPage() {
  const { user } = useAuth();
  const [tab, setTab] = useRouteState<'firm' | 'hours' | 'branding' | 'card' | 'verify' | 'me' | 'workflow'>(
    'settings.tab',
    user?.role === 'BROKER_AGENT' ? 'me' : 'firm',
  );
  const cardOn = useFlag('visiting_card');
  const q = useQuery({ queryKey: ['broker-profile', user?.id, user?.organizationId], queryFn: () => api<any>('/broker/profile'), enabled: !!user });
  if (!user || q.isLoading) return <PageLoader />;
  if (q.isError) return <ApiErrorState error={q.error} onRetry={() => q.refetch()} />;
  const org = q.data;
  const microsite = `${typeof window !== 'undefined' ? window.location.origin : SITE_URL}/brokers/${org.slug}`;
  const tabs: { value: typeof tab; label: string; icon: LucideIcon }[] = [
    { value: 'firm', label: 'Firm profile', icon: Building2 },
    { value: 'hours', label: 'Business hours', icon: Clock },
    { value: 'branding', label: 'Photos & social', icon: ImagePlus },
    ...(user.role === 'BROKER_ADMIN' ? [{ value: 'workflow' as const, label: 'Messaging & Owner', icon: MessageSquareText }] : []),
    ...(cardOn ? [{ value: 'card' as const, label: 'Visiting card', icon: ContactRound }] : []),
    { value: 'verify', label: 'Verification', icon: ShieldCheck },
    { value: 'me', label: 'मेरा account', icon: UserCog },
  ];
  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Firm profile, microsite, business hours और verification"
        actions={
          <>
            <Button size="sm" variant="secondary" href="/broker/team">
              <Users className="size-4" /> Team & sub-agents
            </Button>
            <Button size="sm" variant="secondary" href={`/brokers/${org.slug}`} external>
              <Globe className="size-4" /> Microsite देखें <ExternalLink className="size-3.5" />
            </Button>
          </>
        }
      />
      <nav aria-label="Settings sections" className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {tabs.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={tab === item.value}
            onClick={() => setTab(item.value)}
            className={cn(
              'flex min-h-14 items-center gap-2.5 rounded-xl border px-3 text-left text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
              tab === item.value
                ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-500/15 dark:text-brand-300'
                : 'border-line bg-surface text-muted hover:border-brand-200 hover:bg-surface-2 hover:text-fg',
            )}
          >
            <item.icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      {tab === 'firm' && <FirmForm org={org} microsite={microsite} onSaved={() => q.refetch()} />}
      {tab === 'hours' && <Hours org={org} />}
      {tab === 'workflow' && <FirmWorkflowSettings key={user.id} userId={user.id} />}
      {tab === 'branding' && <BrandingSettings isAdmin={user?.role === 'BROKER_ADMIN'} />}
      {tab === 'card' && <VisitingCardPanel slug={org.slug} />}
      {tab === 'verify' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
          <div className="card p-4">
            <div className="flex items-center gap-3">
              <span
                className={cn(
                  'grid size-12 place-items-center rounded-2xl',
                  org.verification === 'VERIFIED' ? 'bg-emerald-600 text-white' : 'bg-surface-2 text-muted',
                )}
              >
                <BadgeCheck className="size-6" />
              </span>
              <div>
                <p className="font-display text-lg font-semibold">Verified broker badge</p>
                <Badge tone={org.verification === 'VERIFIED' ? 'success' : org.verification === 'PENDING' ? 'warning' : 'neutral'}>{org.verification}</Badge>
              </div>
            </div>
            <ul className="mt-5 space-y-2 text-sm text-muted">
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-4 text-emerald-500" /> Search और microsite पर ✔ Verified badge
              </li>
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-4 text-emerald-500" /> Brokers directory में ऊपर ranking
              </li>
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-4 text-emerald-500" /> Buyers का ज़्यादा भरोसा = ज़्यादा enquiries
              </li>
            </ul>
            <p className="mt-4 text-xs text-subtle">HRERA agent certificate (और GST, अगर है) upload करें — admin 24–48 घंटे में verify करेगा।</p>
          </div>
          <KycCard broker />
        </div>
      )}
      {tab === 'me' && <ProfileForm />}
    </>
  );
}

function FirmForm({ org, microsite, onSaved }: { org: any; microsite: string; onSaved: () => void }) {
  const { user, setSession } = useAuth();
  const freeMode = useFreeMode();
  const { data: locs } = useQuery({
    queryKey: ['localities-all'],
    queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }),
    staleTime: 600_000,
  });
  const [f, setF] = useState<any>(null);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setF({
      firmName: org.name ?? '',
      phone: org.phone ?? '',
      whatsapp: org.whatsapp ?? '',
      reraNumber: org.reraNumber ?? '',
      gstNumber: org.gstNumber ?? '',
      about: org.about ?? '',
      address: org.address ?? '',
      website: org.website ?? '',
      experienceYears: org.experienceYears ?? '',
      logoUrl: org.logoUrl ?? '',
      coverUrl: org.coverUrl ?? '',
      localityIds: (org.localities ?? []).map((l: any) => l.id),
    });
  }, [org]);
  if (!f) return null;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const upload = async (file: File | undefined, key: 'logoUrl' | 'coverUrl') => {
    if (!file) return;
    try {
      const { url } = await uploadFile(await compressImage(file, key === 'logoUrl' ? 600 : 1800), key === 'logoUrl' ? 'logo' : 'cover');
      setF((x: any) => ({ ...x, [key]: url }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await api<any>('/broker/onboarding', {
        method: 'POST',
        body: {
          ...f,
          experienceYears: f.experienceYears === '' ? null : Number(f.experienceYears),
          logoUrl: f.logoUrl || null,
          coverUrl: f.coverUrl || null,
          whatsapp: f.whatsapp || null,
          reraNumber: f.reraNumber || null,
          gstNumber: f.gstNumber || null,
        },
      });
      setSession(r);
      toast.success('Firm profile saved');
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const toggle = (id: string) =>
    setF((x: any) => ({ ...x, localityIds: x.localityIds.includes(id) ? x.localityIds.filter((y: string) => y !== id) : [...x.localityIds, id].slice(0, 30) }));
  return (
    <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
      <div className="firm-profile-card card overflow-hidden">
        <label className={cn('firm-cover group relative block cursor-pointer bg-brand-600', f.coverUrl ? 'h-40' : 'firm-cover-empty')}>
          {f.coverUrl && <img src={img(f.coverUrl, 1200)} alt="" className="h-full w-full object-cover" />}
          <span
            className={cn(
              'absolute inset-0 flex items-center justify-end px-4 text-sm font-semibold text-white transition',
              f.coverUrl ? 'bg-black/30 opacity-0 group-hover:opacity-100' : 'opacity-100',
            )}
          >
            <span className="flex items-center gap-2">
              <ImagePlus className="size-4" /> {f.coverUrl ? 'Cover photo बदलें' : 'Add cover photo'}
            </span>
          </span>
          <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0], 'coverUrl')} />
        </label>
        <div className="p-4 pt-0">
          <label className="firm-profile-logo group relative -mt-10 inline-block cursor-pointer rounded-full ring-4 ring-surface">
            <Avatar name={f.firmName} src={f.logoUrl} size={84} />
            <span className="absolute inset-0 grid place-items-center rounded-full bg-black/40 text-white opacity-0 transition group-hover:opacity-100">
              <Camera className="size-5" />
            </span>
            <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0], 'logoUrl')} />
          </label>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Firm name" required>
              <Input value={f.firmName} onChange={set('firmName')} />
            </Field>
            <Field label="Business phone" required>
              <Input value={f.phone} onChange={set('phone')} />
            </Field>
            <Field label="WhatsApp">
              <Input value={f.whatsapp} onChange={set('whatsapp')} />
            </Field>
            <Field label="Experience (years)">
              <Input inputMode="numeric" value={f.experienceYears} onChange={(e) => setF({ ...f, experienceYears: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label="HRERA agent no.">
              <Input value={f.reraNumber} onChange={set('reraNumber')} />
            </Field>
            <Field label="GSTIN">
              <Input value={f.gstNumber} onChange={set('gstNumber')} />
            </Field>
            <Field label="Website" className="sm:col-span-2">
              <Input icon={<Globe className="size-4" />} value={f.website} onChange={set('website')} placeholder="https://" />
            </Field>
            <Field label="Office address" className="sm:col-span-2">
              <Input value={f.address} onChange={set('address')} />
            </Field>
            <Field label="About" className="sm:col-span-2">
              <Textarea rows={4} value={f.about} onChange={set('about')} />
            </Field>
          </div>
          <p className="mt-6 text-sm font-semibold">Expertise localities ({f.localityIds.length}/30)</p>
          <Input className="mt-2" placeholder="Sector खोजें…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="mt-3 flex max-h-48 flex-wrap gap-2 overflow-y-auto">
            {(locs ?? [])
              .filter((l) => f.localityIds.includes(l.id) || !q || l.name.toLowerCase().includes(q.toLowerCase()))
              .slice(0, 80)
              .map((l) => (
                <Chip key={l.id} active={f.localityIds.includes(l.id)} onClick={() => toggle(l.id)}>
                  {l.name}
                </Chip>
              ))}
          </div>
          <Button className="mt-6" onClick={save} loading={saving} disabled={!f.firmName || !f.phone}>
            <Building2 className="size-4" /> Save profile
          </Button>
        </div>
      </div>
      <div className="space-y-5">
        <div className="card space-y-3 p-5">
          <p className="font-display font-semibold">आपकी microsite</p>
          <p className="text-sm text-muted">
            Listings, reviews और WhatsApp button के साथ आपकी अपनी website। इसे Instagram bio, visiting card और WhatsApp status पर लगाएँ — इससे आने वाली हर
            enquiry सीधे आपके CRM में आएगी।
          </p>
          <CopyField label="Microsite link" value={microsite} />
          {user?.role === 'BROKER_ADMIN' && <MicrositeQr key={`${user.id}:${org.id}`} organizationId={org.id} />}
          <Button size="sm" variant="whatsapp" external href={`https://wa.me/?text=${encodeURIComponent(`हमारी सारी properties यहाँ देखें: ${microsite}`)}`}>
            WhatsApp पर share करें
          </Button>
        </div>
        {!freeMode && (
          <div className="card p-5 text-sm">
            <p className="font-display font-semibold">Plan usage</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-surface-2 p-3">
                <p className="text-xs text-muted">Agents</p>
                <p className="font-semibold">
                  {org.usage.agents} / {org.plan.limits.agents}
                </p>
              </div>
              <div className="rounded-xl bg-surface-2 p-3">
                <p className="text-xs text-muted">Active listings</p>
                <p className="font-semibold">
                  {org.usage.activeListings} / {org.plan.limits.activeListings}
                </p>
              </div>
              <div className="rounded-xl bg-surface-2 p-3">
                <p className="text-xs text-muted">AI credits</p>
                <p className="font-semibold">
                  {org.usage.aiThisMonth} / {org.plan.limits.aiCredits}
                </p>
              </div>
              <div className="rounded-xl bg-surface-2 p-3">
                <p className="text-xs text-muted">Plan</p>
                <p className="font-semibold">{org.plan.plan}</p>
              </div>
            </div>
            <Button size="sm" variant="link" href="/broker/billing" className="mt-3">
              Upgrade →
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function MicrositeQr({ organizationId }: { organizationId: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['microsite-qr', user?.id, organizationId],
    queryFn: () => api<MicrositeShare>('/broker/profile/microsite-qr'),
    enabled: open && user?.role === 'BROKER_ADMIN' && user.organizationId === organizationId,
  });
  if (user?.role !== 'BROKER_ADMIN' || user.organizationId !== organizationId) return null;
  return (
    <div className="space-y-3">
      <Button type="button" size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide QR' : 'Microsite QR'}
      </Button>
      {open && query.isPending && <PageLoader />}
      {open && query.isError && <ApiErrorState error={query.error} onRetry={() => query.refetch()} compact />}
      {open && query.data && (
        <div className="space-y-3">
          <img alt="Microsite QR" src={query.data.qrPngDataUrl} width={192} height={192} className="rounded-lg border border-line bg-white" />
          <CopyField label="Share microsite link" value={query.data.url} />
          <a href={query.data.qrPngDataUrl} download="BrokerIQ-microsite-qr.png" className="text-sm font-semibold text-brand">
            Download QR
          </a>
        </div>
      )}
    </div>
  );
}

function Hours({ org }: { org: any }) {
  const bh = org.businessHours ?? { enabled: true, start: '09:00', end: '20:00', days: [1, 2, 3, 4, 5, 6] };
  const [h, setH] = useState(bh);
  const save = useApiMutation(() => patch('/broker/business-hours', h), { success: 'Business hours saved', invalidate: [['broker-profile']] });
  return (
    <div className="settings-compact-panel card">
      <div className="flex items-start gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15">
          <Clock className="size-5" />
        </span>
        <div className="flex-1">
          <p className="font-display font-semibold">Business hours (IST)</p>
          <p className="text-sm text-muted">
            &ldquo;Business hours में भेजें&rdquo; वाली automations रात में message नहीं भेजेंगी — अगले working समय पर भेजेंगी।
          </p>
        </div>
        <Switch aria-label="Business hours" checked={h.enabled} onCheckedChange={(v) => setH({ ...h, enabled: v })} />
      </div>
      <div className={cn('mt-6 space-y-5', !h.enabled && 'pointer-events-none opacity-50')}>
        <div>
          <p className="mb-2 text-sm font-semibold">Working days</p>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => (
              <Chip
                key={i}
                active={h.days.includes(i)}
                onClick={() => setH({ ...h, days: h.days.includes(i) ? h.days.filter((x: number) => x !== i) : [...h.days, i].sort() })}
              >
                {d}
              </Chip>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start">
            <Input type="time" value={h.start} onChange={(e) => setH({ ...h, start: e.target.value })} />
          </Field>
          <Field label="End">
            <Input type="time" value={h.end} onChange={(e) => setH({ ...h, end: e.target.value })} />
          </Field>
        </div>
      </div>
      <Button className="mt-6" onClick={() => save.mutate(undefined)} loading={save.isPending}>
        <UserCog className="size-4" /> Save
      </Button>
    </div>
  );
}

function FirmWorkflowSettings({ userId }: { userId: string }) {
  const query = useQuery({
    queryKey: ['firm-workflow', userId],
    queryFn: () => api<{ freeOnly: boolean; ownerAuto: boolean }>('/messaging/workflow'),
  });
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  async function save(changes: { freeOnly?: boolean; ownerAuto?: boolean; confirmCharges?: boolean }) {
    setSaving(true);
    try {
      await patch('/messaging/workflow', changes);
      setConfirm(false);
      await query.refetch();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  if (query.isLoading) return <PageLoader />;
  if (!query.data) return <ApiErrorState error={query.error} onRetry={() => query.refetch()} />;
  return (
    <div className="settings-compact-panel settings-workflow-panel card">
      <div className="space-y-2">
        <label className="flex items-center justify-between gap-4">
          <span className="font-semibold">Free-only messaging</span>
          <Switch checked={query.data.freeOnly} disabled={saving} onCheckedChange={(enabled) => (enabled ? void save({ freeOnly: true }) : setConfirm(true))} />
        </label>
        <p className="text-sm text-muted">
          Applies to firm messages, campaigns and automations. WhatsApp and SMS API sends require verified zero cost. WhatsApp Business can open the draft for
          manual sending.
        </p>
        {confirm && (
          <div className="space-y-2 rounded-xl border border-line p-3">
            <p className="text-sm">Your providers may charge for customer messages when Free-only is off.</p>
            <div className="flex gap-2">
              <Button type="button" size="sm" disabled={saving} onClick={() => void save({ freeOnly: false, confirmCharges: true })}>
                Allow provider charges
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
      <div className="space-y-2 border-t border-line pt-4">
        <label className="flex items-center justify-between gap-4">
          <span className="font-semibold">Automatically apply matched Owner updates</span>
          <Switch checked={query.data.ownerAuto} disabled={saving} onCheckedChange={(ownerAuto) => void save({ ownerAuto })} />
        </label>
        <p className="text-sm text-muted">Applies eligible updates to existing linked properties. New Owner properties still require your acceptance.</p>
      </div>
    </div>
  );
}
