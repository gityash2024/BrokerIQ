'use client';
import { BackButton } from '@/components/ui/back-button';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { LEAD_SOURCE_LABELS, PROPERTY_TYPE_LABELS, type LocalityListItem } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { post, useApiMutation } from '@/lib/hooks';
import { hasDelegatedAccess } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { PageHeader } from '@/components/panel/shell';
import { Button } from '../ui/button';
import { Chip, Field, Input, Select, Textarea } from '../ui/field';
import { useAssignees } from './bits';

const MANUAL_SOURCES = ['MANUAL', 'CALL', 'WALK_IN', 'REFERRAL', 'HOUSING', 'ACRES99', 'MAGICBRICKS', 'NOBROKER', 'FACEBOOK', 'INSTAGRAM', 'WHATSAPP'] as const;

export function AddLeadPage() {
  const router = useRouter();
  const requirementMutationId = useRef<string | null>(null);
  const { user } = useAuth();
  const team = useAssignees();
  const { data: locs } = useQuery({
    queryKey: ['localities-all'],
    queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }),
    staleTime: 600_000,
  });
  const [f, setF] = useState({
    name: '',
    phone: '',
    email: '',
    source: 'MANUAL',
    assignedToId: '',
    notes: '',
    purpose: 'RENT',
    types: [] as string[],
    localityIds: [] as string[],
    minBudget: '',
    maxBudget: '',
    bedrooms: [] as number[],
  });
  const m = useApiMutation(
    async () => {
      const hasRequirement = !!(f.types.length || f.localityIds.length || f.bedrooms.length || f.minBudget || f.maxBudget);
      if (hasRequirement && !f.localityIds.length) throw new Error('Purpose and preferred locality required');
      const lead = await post<any>('/leads', {
        name: f.name,
        phone: f.phone,
        email: f.email || null,
        source: f.source,
        notes: f.notes || null,
        ...(user?.role !== 'SUB_BROKER_ADMIN' || f.assignedToId ? { assignedToId: f.assignedToId || null } : {}),
      });
      if (hasRequirement) {
        requirementMutationId.current ??= crypto.randomUUID();
        await post('/broker-requirements', {
          clientMutationId: requirementMutationId.current,
          leadId: lead.id,
          contactName: f.name,
          contactPhone: f.phone,
          purpose: f.purpose,
          propertyTypes: f.types,
          localityNames: f.localityIds.map((id) => locs?.find((l) => l.id === id)?.name).filter(Boolean),
          minBudget: f.minBudget ? Number(f.minBudget) : null,
          maxBudget: f.maxBudget ? Number(f.maxBudget) : null,
          bedrooms: f.bedrooms,
          roomKind: f.bedrooms.length ? 'BHK' : null,
          status: 'OPEN',
        });
      }
      return lead;
    },
    {
      success: 'Lead add हो गई',
      invalidate: [['leads'], ['broker-dashboard'], ['kanban']],
      onSuccess: (l) => {
        requirementMutationId.current = null;
        setF({ ...f, name: '', phone: '', email: '', notes: '' });
        router.replace(`/broker/leads/${l.id}`);
      },
    },
  );
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Add lead"
        actions={
          <BackButton href="/broker/leads" variant="secondary">
            Back to leads
          </BackButton>
        }
      />
      <section className="workspace-editor-panel card space-y-4 p-4 sm:p-4">
        <div className="workspace-field-grid">
          <Field label="नाम" required>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Mobile" required>
            <Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Source">
            <Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
              {MANUAL_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {LEAD_SOURCE_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          {
            <Field label="Assign to">
              <Select
                disabled={!(user?.role === 'BROKER_ADMIN' || (user?.role === 'SUB_BROKER_ADMIN' && hasDelegatedAccess(user, 'leads', 'assign')))}
                value={f.assignedToId}
                onChange={(e) => setF({ ...f, assignedToId: e.target.value })}
              >
                <option value="">Unassigned (automation decide करेगा)</option>
                {team.data?.members
                  .filter((m: any) => !m.status || m.status === 'ACTIVE')
                  .map((m: any) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </Select>
            </Field>
          }
        </div>
        <div className="compact-form-group space-y-3">
          <p className="text-sm font-semibold">Requirement</p>
          <div className="workspace-field-grid">
            <Field label="Transaction">
              <Select aria-label="Requirement transaction" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
                <option value="RENT">Rent</option>
                <option value="SALE">Sale</option>
              </Select>
            </Field>
            <div>
              <p className="mb-2 text-xs font-medium">Property types</p>
              <div className="flex flex-wrap gap-2">
                {['APARTMENT', 'BUILDER_FLOOR', 'VILLA', 'PG', 'OFFICE', 'SHOP'].map((t) => (
                  <Chip key={t} active={f.types.includes(t)} onClick={() => setF({ ...f, types: toggle(f.types, t) })}>
                    {PROPERTY_TYPE_LABELS[t as keyof typeof PROPERTY_TYPE_LABELS]}
                  </Chip>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium">Room counts</p>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map((b) => (
                  <Chip key={b} active={f.bedrooms.includes(b)} onClick={() => setF({ ...f, bedrooms: toggle(f.bedrooms, b) })}>
                    {b} BHK
                  </Chip>
                ))}
              </div>
            </div>
          </div>
          <div className="workspace-field-grid">
            <div className="sm:col-span-2">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  budget
                  budgetPurpose={f.purpose}
                  inputMode="numeric"
                  placeholder="Min budget (₹)"
                  value={f.minBudget}
                  onChange={(e) => setF({ ...f, minBudget: e.target.value.replace(/\D/g, '') })}
                />
                <Input
                  budget
                  budgetPurpose={f.purpose}
                  inputMode="numeric"
                  placeholder="Max budget (₹)"
                  value={f.maxBudget}
                  onChange={(e) => setF({ ...f, maxBudget: e.target.value.replace(/\D/g, '') })}
                />
              </div>
            </div>
            <Field label="Preferred locality">
              <Select
                aria-label="Add preferred locality"
                value=""
                onChange={(e) => e.target.value && setF({ ...f, localityIds: toggle(f.localityIds, e.target.value) })}
              >
                <option value="">+ Preferred locality जोड़ें</option>
                {locs?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {f.localityIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {f.localityIds.map((id) => (
                <Chip key={id} active onClick={() => setF({ ...f, localityIds: toggle(f.localityIds, id) })}>
                  {locs?.find((l) => l.id === id)?.name} ✕
                </Chip>
              ))}
            </div>
          )}
          <Textarea aria-label="Lead notes" placeholder="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </div>
        <div className="flex justify-end">
          <Button onClick={() => m.mutate(undefined)} loading={m.isPending} disabled={!f.name || !f.phone}>
            Save lead
          </Button>
        </div>
      </section>
    </div>
  );
}
