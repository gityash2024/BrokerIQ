'use client';
import { useRouteState } from '@/lib/navigation';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Bot, Cloud, CreditCard, KeyRound, Map, Mail, MessageCircle, Radar, Search, ShieldCheck, Smartphone } from 'lucide-react';
import type { IntegrationDef } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { EmailDeliverySelector, ZohoAuthorization } from '@/components/panel/email-delivery';
import { PageHeader } from '@/components/panel/shell';
import { IntegrationCard, type IntegrationView } from '@/components/panel/integration-card';
import { Input } from '@/components/ui/field';
import { PageLoader } from '@/components/ui/misc';
import { ApiErrorState } from '@/components/ui/api-error';

const CATS: Record<string, { label: string; icon: React.ReactNode }> = {
  email: { label: 'Email & OTP', icon: <Mail className="size-5" /> },
  auth: { label: 'Login', icon: <ShieldCheck className="size-5" /> },
  storage: { label: 'Photos & files', icon: <Cloud className="size-5" /> },
  ai: { label: 'AI', icon: <Bot className="size-5" /> },
  payments: { label: 'Payments', icon: <CreditCard className="size-5" /> },
  messaging: { label: 'WhatsApp', icon: <MessageCircle className="size-5" /> },
  maps: { label: 'Maps', icon: <Map className="size-5" /> },
  push: { label: 'Push notifications', icon: <Smartphone className="size-5" /> },
  monitoring: { label: 'Monitoring', icon: <Radar className="size-5" /> },
  leads: { label: 'Leads', icon: <KeyRound className="size-5" /> },
};

function Inner() {
  const focus = useSearchParams().get('key');
  const [q, setQ] = useRouteState('integrations.q', '');
  const list = useQuery({ queryKey: ['admin-integrations'], queryFn: () => api<(IntegrationDef & { state: IntegrationView })[]>('/admin/integrations') });
  if (list.isLoading) return <PageLoader />;
  if (list.isError) return <ApiErrorState error={list.error} onRetry={() => list.refetch()} />;
  const items = (list.data ?? []).filter((i) => !q || `${i.name} ${i.description} ${i.usedFor.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const done = (list.data ?? []).filter((i) => i.state?.configured).length;
  const total = list.data?.length ?? 0;
  const cats = [...new Set(items.map((i) => i.category))];
  return (
    <>
      <PageHeader
        title="Credentials center"
        subtitle="सारी API keys यहीं — encrypted (AES-256) database में save होती हैं, code में कभी नहीं। हर integration के साथ हिंदी में step-by-step guide है।"
      />
      <EmailDeliverySelector />
      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-brand-950 to-brand-800 p-4 text-white">
          <div className="absolute -top-16 -right-10 size-56 rounded-full bg-brand-400/30 blur-3xl" />
          <p className="text-sm text-white/70">Setup progress</p>
          <p className="mt-1 font-display text-4xl font-semibold">
            {done}
            <span className="text-xl text-white/60"> / {total}</span>
          </p>
          <div className="mt-4 h-2.5 rounded-full bg-white/15">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${(done / Math.max(1, total)) * 100}%` }}
              transition={{ duration: 0.8 }}
              className="h-full rounded-full bg-gradient-to-r from-saffron-400 to-emerald-400"
            />
          </div>
          <p className="mt-3 text-sm text-white/70">
            Launch setup: Housing और WhatsApp credentials जोड़ें। OCR इसी server पर चलता है; optional AI केवल OpenRouter free models इस्तेमाल करता है। Provider
            messaging charges अलग हो सकते हैं।
          </p>
        </div>
        <div className="card flex flex-col justify-center gap-2 p-5 text-sm text-muted">
          <p className="font-semibold text-fg">Launch connections</p>
          <p>1. Housing → partner lead sync</p>
          <p>2. WhatsApp Cloud API → conversations और templates</p>
          <p>3. Selected email provider → password recovery और invitations</p>
          <p>4. OpenRouter free models → optional extraction assistance</p>
          <p>Media server पर encrypted है। Paid AI fallback बंद है।</p>
        </div>
      </div>
      <div className="mb-5 max-w-sm">
        <Input icon={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Integration खोजें…" className="h-10" />
      </div>
      <div className="space-y-6">
        {cats.map((c) => (
          <section key={c}>
            <p className="mb-3 text-xs font-semibold tracking-wider text-subtle uppercase">{CATS[c]?.label ?? c}</p>
            <div className="space-y-3">
              {items
                .filter((i) => i.category === c)
                .map((i) => (
                  <IntegrationCard
                    key={i.key}
                    extra={i.key === 'zoho_mail' ? <ZohoAuthorization /> : undefined}
                    def={i}
                    view={i.state}
                    apiBase="/admin/integrations"
                    invalidate={[['admin-integrations'], ['admin-dashboard'], ['email-delivery']]}
                    defaultOpen={focus === i.key}
                    icon={CATS[c]?.icon}
                  />
                ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Inner />
    </Suspense>
  );
}
