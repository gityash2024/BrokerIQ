import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { invoicePaymentClaimSchema, invoicePaymentReasonSchema, invoiceOutstanding, invoiceCommissionRecognized } from '../invoice-payments';

test('payment claims reject invalid money and unrecognized financial state updates', () => {
  const valid = { amount: 0.29, mode: 'UPI', idempotencyKey: 'receipt-123' };
  assert.equal(invoicePaymentClaimSchema.safeParse(valid).success, true);
  for (const amount of [0, -1, Infinity, NaN, 1.001, 1000000001]) assert.equal(invoicePaymentClaimSchema.safeParse({ ...valid, amount }).success, false);
  assert.equal(invoicePaymentClaimSchema.safeParse({ ...valid, status: 'VERIFIED' }).success, false);
  assert.equal(invoicePaymentReasonSchema.safeParse({ reason: '  ' }).success, false);
});

test('outstanding and proportional pretax receipts use cents without tax-as-commission', () => {
  assert.equal(invoiceOutstanding(0.3, 0.1), 0.2);
  assert.equal(invoiceOutstanding(100, 120), 0);
  assert.equal(invoiceCommissionRecognized(1000, 1180, 590), 500);
  assert.equal(invoiceCommissionRecognized(1000, 1180, 1180), 1000);
  assert.equal(invoiceCommissionRecognized(100, 0, 0), 0);
});
