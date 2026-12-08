import { invoiceMoney } from '@brokeriq/shared';

export type InvoiceItemDraft = { description: string; amount: string };
export type InvoiceDraft = {
  dealId: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  gstPct: string;
  dueDate: string;
  notes: string;
  items: InvoiceItemDraft[];
};
export type InvoiceDeal = {
  id: string;
  title: string;
  commissionAmount?: number | null;
  dealValue: number;
  commissionPct?: number | null;
  lead?: { name?: string | null; phone?: string | null; email?: string | null } | null;
};
type Autofill = Pick<InvoiceDraft, 'clientName' | 'clientPhone' | 'clientEmail' | 'items'>;
export type InvoiceFormState = { draft: InvoiceDraft; baseline: InvoiceDraft; autofill: Autofill | null };
const emptyItems = (): InvoiceItemDraft[] => [{ description: 'Brokerage', amount: '' }];
export function invoiceFormState(dealId = ''): InvoiceFormState {
  const draft: InvoiceDraft = { dealId, clientName: '', clientPhone: '', clientEmail: '', gstPct: '0', dueDate: '', notes: '', items: emptyItems() };
  return { draft, baseline: { ...draft, items: emptyItems() }, autofill: null };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const invoiceDraftDirty = (state: InvoiceFormState) => !same(state.draft, state.baseline);
function derived(deal: InvoiceDeal | null): Autofill | null {
  return deal
    ? {
        clientName: deal.lead?.name ?? '',
        clientPhone: deal.lead?.phone ?? '',
        clientEmail: deal.lead?.email ?? '',
        items: [
          {
            description: `Brokerage — ${deal.title}`,
            amount: String(invoiceMoney(deal.commissionAmount ?? (deal.dealValue * (deal.commissionPct ?? 0)) / 100)),
          },
        ],
      }
    : null;
}
/** Change only untouched auto-derived values; manual recipient and line-item edits stay intact. */
export function applyInvoiceAutofill(state: InvoiceFormState, deal: InvoiceDeal | null): InvoiceFormState {
  const next = derived(deal);
  const update = (draft: InvoiceDraft) => {
    const result = { ...draft };
    for (const key of ['clientName', 'clientPhone', 'clientEmail'] as const) {
      if (state.autofill ? draft[key] === state.autofill[key] : !draft[key]) result[key] = next?.[key] ?? '';
    }
    if (same(draft.items, state.autofill?.items ?? emptyItems())) result.items = next?.items ?? emptyItems();
    return result;
  };
  return { draft: update(state.draft), baseline: update(state.baseline), autofill: next };
}
export function selectInvoiceDeal(state: InvoiceFormState, deal: InvoiceDeal | null) {
  return applyInvoiceAutofill({ ...state, draft: { ...state.draft, dealId: deal?.id ?? '' } }, deal);
}
export const validInvoiceDate = (date: string) =>
  !date || (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date);
export function validInvoiceDraft(draft: InvoiceDraft, linkedDealAvailable: boolean) {
  return (
    draft.clientName.trim().length > 0 &&
    draft.clientName.trim().length <= 80 &&
    draft.items.length >= 1 &&
    draft.items.length <= 20 &&
    draft.items.every(
      (item) =>
        item.description.trim().length >= 2 &&
        item.description.trim().length <= 160 &&
        /^\d+(?:\.\d{1,2})?$/.test(item.amount) &&
        Number.isFinite(Number(item.amount)),
    ) &&
    Number.isFinite(Number(draft.gstPct)) &&
    Number(draft.gstPct) >= 0 &&
    Number(draft.gstPct) <= 28 &&
    validInvoiceDate(draft.dueDate) &&
    draft.notes.length <= 1000 &&
    (!draft.dealId || linkedDealAvailable)
  );
}
export function invoiceDraftBody(draft: InvoiceDraft) {
  return {
    dealId: draft.dealId || undefined,
    clientName: draft.clientName.trim(),
    useLeadContactDefaults: false,
    clientPhone: draft.clientPhone || null,
    clientEmail: draft.clientEmail || null,
    items: draft.items.map((item) => ({ description: item.description.trim(), amount: Number(item.amount) })),
    gstPct: Number(draft.gstPct),
    dueDate: draft.dueDate || undefined,
    notes: draft.notes || undefined,
  };
}
