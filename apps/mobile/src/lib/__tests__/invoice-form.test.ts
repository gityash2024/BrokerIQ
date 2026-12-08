import {
  applyInvoiceAutofill,
  invoiceDraftBody,
  invoiceDraftDirty,
  invoiceFormState,
  selectInvoiceDeal,
  validInvoiceDraft,
  type InvoiceDeal,
} from '../invoice-form';

const a: InvoiceDeal = {
  id: 'deal-a',
  title: 'First agreement',
  commissionAmount: 1250.5,
  dealValue: 100000,
  lead: { name: 'First client', phone: '9811111111' },
};
const b: InvoiceDeal = { id: 'deal-b', title: 'Second agreement', commissionPct: 1, dealValue: 100000, lead: { name: 'Second client', phone: '9822222222' } };
it('does not call automatic deal prefilling an unsaved manual change', () => {
  const state = applyInvoiceAutofill(invoiceFormState(a.id), a);
  expect(invoiceDraftDirty(state)).toBe(false);
  expect(invoiceDraftBody(state.draft)).toMatchObject({
    dealId: a.id,
    clientName: 'First client',
    clientPhone: '9811111111',
    items: [{ description: 'Brokerage — First agreement', amount: 1250.5 }],
  });
});
it.each([
  { gstPct: '18' },
  { dealId: 'another-deal' },
  { clientName: 'Manual client' },
  { clientPhone: '9898989898' },
  { clientEmail: 'client@example.test' },
  { dueDate: '2026-12-15' },
  { notes: 'Reviewed terms' },
  { items: [{ description: 'Changed description only', amount: '' }] },
  {
    items: [
      { description: 'Brokerage', amount: '' },
      { description: '', amount: '' },
    ],
  },
])('protects every manual draft change, even before amount entry: %j', (change) => {
  const state = invoiceFormState();
  expect(invoiceDraftDirty({ ...state, draft: { ...state.draft, ...change } })).toBe(true);
});
it('replaces only auto-owned client and line-item facts when switching deals', () => {
  const state = applyInvoiceAutofill(invoiceFormState(a.id), a);
  const next = selectInvoiceDeal(state, b);
  expect(next.draft).toMatchObject({
    dealId: b.id,
    clientName: 'Second client',
    clientPhone: '9822222222',
    items: [{ description: 'Brokerage — Second agreement', amount: '1000' }],
  });
  expect(invoiceDraftDirty(next)).toBe(true);
});
it('preserves deliberate manual overrides, including clearing a field, during a deal switch', () => {
  const initial = applyInvoiceAutofill(invoiceFormState(a.id), a);
  const state = {
    ...initial,
    draft: {
      ...initial.draft,
      clientName: 'Custom recipient',
      clientPhone: '',
      clientEmail: 'billing@example.test',
      items: [{ description: 'Reviewed line', amount: '999.99' }],
    },
  };
  const next = selectInvoiceDeal(state, b);
  expect(next.draft).toMatchObject({
    dealId: b.id,
    clientName: 'Custom recipient',
    clientPhone: '',
    clientEmail: 'billing@example.test',
    items: [{ description: 'Reviewed line', amount: '999.99' }],
  });
});
it('clears stale auto-derived facts when unlinking while preserving manually written notes', () => {
  const initial = applyInvoiceAutofill(invoiceFormState(a.id), a);
  const next = selectInvoiceDeal({ ...initial, draft: { ...initial.draft, notes: 'Retain my note' } }, null);
  expect(next.draft).toMatchObject({ dealId: '', clientName: '', clientPhone: '', notes: 'Retain my note', items: [{ description: 'Brokerage', amount: '' }] });
  expect(invoiceDraftDirty(next)).toBe(true);
});
it('does not overwrite manual typing when a delayed deal lookup finishes', () => {
  const initial = invoiceFormState(a.id);
  const next = applyInvoiceAutofill(
    { ...initial, draft: { ...initial.draft, clientName: 'Already typed', items: [{ description: 'Manual description', amount: '200' }] } },
    a,
  );
  expect(next.draft.clientName).toBe('Already typed');
  expect(next.draft.items).toEqual([{ description: 'Manual description', amount: '200' }]);
  expect(invoiceDraftDirty(next)).toBe(true);
});
it('rounds a percentage prefill to invoice paise instead of creating an invalid long-decimal input', () => {
  const next = selectInvoiceDeal(invoiceFormState(), { ...b, dealValue: 33333.33, commissionPct: 1 });
  expect(next.draft.items[0].amount).toBe('333.33');
  expect(validInvoiceDraft(next.draft, true)).toBe(true);
});
it('requires a current linked deal, valid dates, bounded items and finite monetary values', () => {
  const { draft } = applyInvoiceAutofill(invoiceFormState(a.id), a);
  expect(validInvoiceDraft(draft, false)).toBe(false);
  expect(validInvoiceDraft({ ...draft, dueDate: '2026-02-30' }, true)).toBe(false);
  expect(validInvoiceDraft({ ...draft, items: [] }, true)).toBe(false);
  for (const amount of ['-1', 'NaN', 'Infinity', '1.001'])
    expect(validInvoiceDraft({ ...draft, items: [{ description: 'Brokerage', amount }] }, true)).toBe(false);
});

it('sends explicit empty contacts without silently falling back to the linked lead', () => {
  const initial = applyInvoiceAutofill(invoiceFormState(a.id), a);
  const body = invoiceDraftBody({ ...initial.draft, clientPhone: '', clientEmail: '' });
  expect(body).toMatchObject({ useLeadContactDefaults: false, clientPhone: null, clientEmail: null });
});
