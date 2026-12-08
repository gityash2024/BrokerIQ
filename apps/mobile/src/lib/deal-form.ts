import { dealInputSchema, hasDelegatedAccess, type AuthUser } from '@brokeriq/shared';

export type DealStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';
export type DealRecord = {
  id: string;
  updatedAt?: string;
  privacyRestricted?: boolean;
  title: string;
  leadId: string;
  listingId?: string | null;
  inventoryId?: string | null;
  inventory?: import('@brokeriq/shared').DealInventoryOption | null;
  dealValue: number;
  commissionPct?: number | null;
  commissionAmount?: number | null;
  agentSharePct?: number | null;
  commissionReceived?: number | null;
  notes?: string | null;
  status: DealStatus;
  lead: { id: string; name?: string | null; phone?: string };
  listing?: { id: string; title: string; slug?: string } | null;
  agent?: { id: string; name: string } | null;
};
export type DealForm = {
  title: string;
  leadId: string;
  listingId: string;
  inventoryId: string;
  dealValue: string;
  commissionMode: 'PERCENT' | 'FIXED';
  commissionPct: string;
  commissionAmount: string;
  agentSharePct: string;
  commissionReceived: string;
  status: DealStatus;
  notes: string;
};
const text = (value?: number | null) => (value == null ? '' : String(value));
export function dealForm(record?: DealRecord): DealForm {
  return {
    title: record?.title ?? '',
    leadId: record?.leadId ?? record?.lead.id ?? '',
    listingId: record?.listingId ?? '',
    inventoryId: record?.inventoryId ?? '',
    dealValue: text(record?.dealValue),
    commissionMode: record?.commissionPct == null && record?.commissionAmount != null ? 'FIXED' : 'PERCENT',
    commissionPct: text(record?.commissionPct),
    commissionAmount: text(record?.commissionAmount),
    agentSharePct: text(record?.agentSharePct),
    commissionReceived: text(record?.commissionReceived ?? 0),
    status: record?.status ?? 'OPEN',
    notes: record?.notes ?? '',
  };
}
const optionalNumber = (value: string) => (value.trim() === '' ? null : Number(value));
export function dealCommission(record: Pick<DealRecord, 'dealValue' | 'commissionAmount' | 'commissionPct'>) {
  return record.commissionAmount ?? (record.commissionPct ? (record.dealValue * record.commissionPct) / 100 : 0);
}
/** Preserve an existing agreed amount until its calculation inputs are actually edited. */
export function dealFormCommission(form: DealForm, original?: DealRecord) {
  const initial = dealForm(original);
  const unchangedCommission =
    !!original &&
    form.commissionMode === initial.commissionMode &&
    form.dealValue === initial.dealValue &&
    form.commissionPct === initial.commissionPct &&
    form.commissionAmount === initial.commissionAmount;
  const pct = form.commissionMode === 'PERCENT' ? optionalNumber(form.commissionPct) : null;
  const amount = unchangedCommission
    ? original.commissionAmount
    : form.commissionMode === 'FIXED'
      ? optionalNumber(form.commissionAmount)
      : pct == null
        ? null
        : (Number(form.dealValue) * pct) / 100;
  return { pct, amount };
}
export function prepareDealBody(form: DealForm, original?: DealRecord, now = new Date().toISOString()) {
  const { pct, amount } = dealFormCommission(form, original);
  const parsed = dealInputSchema.safeParse({
    leadId: form.leadId,
    listingId: form.listingId || null,
    inventoryId: form.inventoryId || null,
    title: form.title,
    dealValue: Number(form.dealValue),
    commissionPct: pct,
    commissionAmount: amount,
    agentSharePct: optionalNumber(form.agentSharePct),
    commissionReceived: optionalNumber(form.commissionReceived) ?? 0,
    notes: form.notes || null,
  });
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Check the deal details.' };
  if (!form.leadId.trim()) return { ok: false as const, error: 'Select a CRM lead.' };
  if (!original && form.status === 'CANCELLED') return { ok: false as const, error: 'Create an Open or Closed deal.' };
  if (original) {
    const { leadId, ...parsedBody } = parsed.data;
    const { title: _hiddenTitle, notes: _hiddenNotes, ...restrictedBody } = parsedBody;
    const body = original.privacyRestricted ? restrictedBody : parsedBody;
    return { ok: true as const, body: { ...body, status: form.status, ...(original.updatedAt ? { expectedUpdatedAt: original.updatedAt } : {}) } };
  }
  return { ok: true as const, body: { ...parsed.data, closedAt: form.status === 'CLOSED' ? now : null } };
}
export function dealPermissions(user: AuthUser | null) {
  const broker = !!user && ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role);
  return {
    create: broker && hasDelegatedAccess(user, 'deals', 'view', 'create'),
    edit: broker && hasDelegatedAccess(user, 'deals', 'view', 'edit'),
    delete: broker && hasDelegatedAccess(user, 'deals', 'view', 'delete'),
  };
}
export const dealEditorRoute = (id: string) => `/deals/${encodeURIComponent(id)}` as const;
export const dealInvoiceRoute = (id: string) => `/invoices/new?deal=${encodeURIComponent(id)}` as const;
