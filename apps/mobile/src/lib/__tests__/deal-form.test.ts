import type { AuthUser } from '@brokeriq/shared';
import { dealCommission, dealEditorRoute, dealForm, dealInvoiceRoute, dealPermissions, prepareDealBody, type DealRecord } from '../deal-form';

const original: DealRecord = {
  id: 'deal-a',
  leadId: 'lead-a',
  title: 'Agreed brokerage',
  dealValue: 100000,
  commissionPct: null,
  commissionAmount: 1250.5,
  agentSharePct: 25,
  commissionReceived: 100,
  listingId: 'listing-a',
  status: 'OPEN',
  notes: 'Existing agreed terms',
  lead: { id: 'lead-a', name: 'Client' },
};
it('preserves an existing fixed commission, property and collection when only notes change', () => {
  const form = { ...dealForm(original), notes: 'Corrected note' };
  const result = prepareDealBody(form, original);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  expect(result.body).toMatchObject({
    commissionAmount: 1250.5,
    commissionPct: null,
    listingId: 'listing-a',
    commissionReceived: 100,
    notes: 'Corrected note',
  });
  expect(result.body).not.toHaveProperty('leadId');
  expect(result.body).not.toHaveProperty('closedAt');
});
it('does not silently recalculate a legacy agreed override while editing unrelated fields', () => {
  const legacy = { ...original, commissionPct: 2, commissionAmount: 1250.5 };
  const result = prepareDealBody({ ...dealForm(legacy), title: 'Revised title' }, legacy);
  expect(result.ok && result.body.commissionAmount).toBe(1250.5);
  expect(dealCommission(legacy)).toBe(1250.5);
});
it('recalculates a percentage only after its value or rate changes, preserving an explicit zero', () => {
  const legacy = { ...original, commissionPct: 2, commissionAmount: 1250.5 };
  const changed = prepareDealBody({ ...dealForm(legacy), dealValue: '120000' }, legacy);
  expect(changed.ok && changed.body.commissionAmount).toBe(2400);
  const zero = prepareDealBody({ ...dealForm(legacy), commissionPct: '0' }, legacy);
  expect(zero.ok && zero.body.commissionAmount).toBe(0);
  const fixedZero = prepareDealBody({ ...dealForm(original), commissionAmount: '0' }, original);
  expect(fixedZero.ok && fixedZero.body.commissionAmount).toBe(0);
});
it('uses the existing closedAt create contract and the existing status update contract', () => {
  const form = { ...dealForm(), leadId: 'lead-a', title: 'New agreement', dealValue: '10000', status: 'CLOSED' as const, commissionPct: '1' };
  const create = prepareDealBody(form, undefined, '2026-12-08T08:00:00.000Z');
  expect(create.ok && create.body).toMatchObject({ leadId: 'lead-a', closedAt: '2026-12-08T08:00:00.000Z', commissionAmount: 100 });
  expect(create.ok && create.body).not.toHaveProperty('status');
  const update = prepareDealBody({ ...dealForm(original), status: 'CLOSED' }, original);
  expect(update.ok && update.body).toMatchObject({ status: 'CLOSED' });
  expect(update.ok && update.body).not.toHaveProperty('closedAt');
});
it.each([
  { leadId: '' },
  { title: ' ' },
  { dealValue: '0' },
  { dealValue: '-1' },
  { dealValue: 'Infinity' },
  { commissionPct: '101', commissionMode: 'PERCENT' as const },
  { agentSharePct: '-1' },
  { commissionReceived: '-1' },
  { commissionAmount: 'NaN', commissionMode: 'FIXED' as const },
  { notes: 'x'.repeat(2001) },
])('rejects invalid input before a financial save: %j', (change) => {
  expect(prepareDealBody({ ...dealForm(original), ...change }).ok).toBe(false);
});
it('requires explicit delegated create/edit/delete grants and a broker identity', () => {
  expect(dealPermissions(null)).toEqual({ create: false, edit: false, delete: false });
  expect(dealPermissions({ role: 'USER' } as AuthUser)).toEqual({ create: false, edit: false, delete: false });
  expect(dealPermissions({ role: 'BROKER_ADMIN' } as AuthUser)).toEqual({ create: true, edit: true, delete: true });
  expect(dealPermissions({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['deals:view', 'deals:edit'] } as AuthUser)).toEqual({
    create: false,
    edit: true,
    delete: false,
  });
});
it('retains linked invoice and editor destinations without allowing identifiers to alter the query', () => {
  expect(dealEditorRoute('deal &?')).toBe('/deals/deal%20%26%3F');
  expect(dealInvoiceRoute('deal &?')).toBe('/invoices/new?deal=deal%20%26%3F');
});

it('sends the original server revision so stale financial edits cannot overwrite new collections', () => {
  const originalWithRevision = { ...original, updatedAt: '2026-12-08T05:00:00.000Z' };
  const result = prepareDealBody({ ...dealForm(originalWithRevision), notes: 'Reviewed note' }, originalWithRevision);
  expect(result.ok && result.body).toMatchObject({ expectedUpdatedAt: originalWithRevision.updatedAt });
});
it('keeps optional CRM inventory independent from the existing published listing link', () => {
  const linked = { ...original, inventoryId: 'inventory-a' };
  const untouched = prepareDealBody({ ...dealForm(linked), notes: 'Reviewed' }, linked);
  expect(untouched.ok && untouched.body).toMatchObject({ listingId: 'listing-a', inventoryId: 'inventory-a' });
  const clearInventory = prepareDealBody({ ...dealForm(linked), inventoryId: '' }, linked);
  expect(clearInventory.ok && clearInventory.body).toMatchObject({ listingId: 'listing-a', inventoryId: null });
  const clearListing = prepareDealBody({ ...dealForm(linked), listingId: '' }, linked);
  expect(clearListing.ok && clearListing.body).toMatchObject({ listingId: null, inventoryId: 'inventory-a' });
});

it('leaves hidden property text out of restricted financial edits', () => {
  const restricted = { ...original, privacyRestricted: true, title: 'Safe property reference', notes: null };
  const result = prepareDealBody({ ...dealForm(restricted), commissionReceived: '200' }, restricted);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  expect(result.body).not.toHaveProperty('title');
  expect(result.body).not.toHaveProperty('notes');
  expect(result.body.commissionReceived).toBe(200);
});
