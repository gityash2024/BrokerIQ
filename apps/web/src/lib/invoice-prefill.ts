export type InvoiceAutoFields = { clientName: string; clientPhone: string; items: { description: string; amount: string }[] };
export const emptyInvoiceAutoFields = (): InvoiceAutoFields => ({ clientName: '', clientPhone: '', items: [{ description: 'Brokerage', amount: '' }] });
/** Only replace fields still owned by the previous autofill; user edits are never discarded. */
export function nextInvoiceAutoFields(
  current: InvoiceAutoFields,
  previous: InvoiceAutoFields,
  deal?: {
    title: string;
    commissionAmount?: number | null;
    commissionPct?: number | null;
    dealValue: number;
    lead?: { name?: string | null; phone?: string | null };
  },
) {
  const next: InvoiceAutoFields = deal
    ? {
        clientName: deal.lead?.name ?? '',
        clientPhone: deal.lead?.phone ?? '',
        items: [{ description: `Brokerage — ${deal.title}`, amount: String(deal.commissionAmount ?? (deal.dealValue * (deal.commissionPct ?? 0)) / 100) }],
      }
    : emptyInvoiceAutoFields();
  return {
    next,
    fields: {
      clientName: current.clientName === previous.clientName ? next.clientName : current.clientName,
      clientPhone: current.clientPhone === previous.clientPhone ? next.clientPhone : current.clientPhone,
      items: JSON.stringify(current.items) === JSON.stringify(previous.items) ? next.items : current.items,
    },
  };
}

/** Validate every entered line; blank/invalid amounts must not be silently dropped or replaced by zero. */
export function validInvoiceCreate(
  fields: { dealId: string; clientName: string; clientPhone: string; clientEmail: string; gstPct: string; dueDate: string; notes: string },
  items: { description: string; amount: string }[],
  linkedDealAvailable: boolean,
) {
  const money = (text: string) => /^\d+(?:\.\d{1,2})?$/.test(text) && Number.isSafeInteger(Math.round(Number(text) * 100));
  return (
    fields.clientName.trim().length > 0 &&
    fields.clientName.trim().length <= 80 &&
    items.length >= 1 &&
    items.length <= 20 &&
    items.every((item) => item.description.trim().length >= 2 && item.description.trim().length <= 160 && money(item.amount)) &&
    fields.gstPct.trim() !== '' &&
    Number.isFinite(Number(fields.gstPct)) &&
    Number(fields.gstPct) >= 0 &&
    Number(fields.gstPct) <= 28 &&
    validInvoiceDueDate(fields.dueDate) &&
    fields.notes.length <= 1000 &&
    (!fields.dealId || linkedDealAvailable) &&
    (!fields.clientEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.clientEmail))
  );
}
export const validInvoiceDueDate = (date: string) =>
  !date || (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date);
