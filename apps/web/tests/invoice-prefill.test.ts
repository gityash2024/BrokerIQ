import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyInvoiceAutoFields, nextInvoiceAutoFields } from '../src/lib/invoice-prefill';
const a = { title: 'Agreement A', dealValue: 31000, commissionAmount: 15500.25, lead: { name: 'Client A', phone: 'original-a' } };
const b = { title: 'Agreement B', dealValue: 40000, commissionAmount: 20000, lead: { name: 'Client B', phone: 'original-b' } };
test('switching a linked deal replaces old derived client and exact decimal commission', () => {
  const first = nextInvoiceAutoFields(emptyInvoiceAutoFields(), emptyInvoiceAutoFields(), a);
  const second = nextInvoiceAutoFields(first.fields, first.next, b);
  assert.equal(first.fields.items[0].amount, '15500.25');
  assert.equal(second.fields.clientName, 'Client B');
  assert.equal(second.fields.clientPhone, 'original-b');
  assert.equal(second.fields.items[0].amount, '20000');
});
test('changing the link preserves manually edited client, phone and line items', () => {
  const previous = nextInvoiceAutoFields(emptyInvoiceAutoFields(), emptyInvoiceAutoFields(), a).next;
  const custom = { clientName: 'Manually reviewed billing party', clientPhone: 'manual', items: [{ description: 'Negotiated fee', amount: '1250.50' }] };
  assert.deepEqual(nextInvoiceAutoFields(custom, previous, b).fields, custom);
});
test('unlinking clears only derived data, leaving manual notes and amounts outside autofill', () => {
  const previous = nextInvoiceAutoFields(emptyInvoiceAutoFields(), emptyInvoiceAutoFields(), a).next;
  assert.deepEqual(nextInvoiceAutoFields(previous, previous).fields, emptyInvoiceAutoFields());
});

test('a deliberately cleared phone stays cleared when the linked deal changes', () => {
  const previous = nextInvoiceAutoFields(emptyInvoiceAutoFields(), emptyInvoiceAutoFields(), a).next;
  assert.equal(nextInvoiceAutoFields({ ...previous, clientPhone: '' }, previous, b).fields.clientPhone, '');
});

test('rejects every invalid invoice line instead of filtering it or silently converting it to zero', async () => {
  const { validInvoiceCreate } = await import('../src/lib/invoice-prefill');
  const fields = { dealId: '', clientName: 'Actual client', clientPhone: '', clientEmail: '', gstPct: '0', dueDate: '', notes: '' };
  const item = { description: 'Brokerage', amount: '1250.50' };
  assert.equal(validInvoiceCreate(fields, [item], false), true);
  for (const amount of ['', '-1', 'NaN', 'Infinity', '1e5', '1.234', '9007199254740992'])
    assert.equal(validInvoiceCreate(fields, [item, { description: 'Other item', amount }], false), false);
  assert.equal(validInvoiceCreate({ ...fields, gstPct: 'NaN' }, [item], false), false);
  assert.equal(validInvoiceCreate({ ...fields, dueDate: '2026-02-30' }, [item], false), false);
  assert.equal(validInvoiceCreate({ ...fields, dealId: 'unavailable' }, [item], false), false);
  assert.equal(validInvoiceCreate({ ...fields, dealId: 'scoped-deal' }, [item], true), true);
  assert.equal(validInvoiceCreate(fields, [{ description: 'Brokerage', amount: '0' }], false), true);
});
