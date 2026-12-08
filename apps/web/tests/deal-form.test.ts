import assert from 'node:assert/strict';
import test from 'node:test';
import { dealCommissionPayload } from '../src/lib/deal-form';

test('editing an agreed fixed commission preserves its amount without inventing a percentage', () => {
  assert.deepEqual(dealCommissionPayload({ mode: 'FIXED', dealValue: 31000, percentage: '', amount: 15500 }), { commissionPct: null, commissionAmount: 15500 });
  assert.deepEqual(dealCommissionPayload({ mode: 'FIXED', dealValue: 31000, percentage: '10', amount: '0' }), { commissionPct: null, commissionAmount: 0 });
});
test('percentage mode calculates agreed commission and blank remains unset', () => {
  assert.deepEqual(dealCommissionPayload({ mode: 'PERCENT', dealValue: '31000', percentage: '2.5', amount: '999' }), {
    commissionPct: 2.5,
    commissionAmount: 775,
  });
  assert.deepEqual(dealCommissionPayload({ mode: 'PERCENT', dealValue: '31000', percentage: '', amount: '999' }), {
    commissionPct: null,
    commissionAmount: null,
  });
});

test('a legacy percentage agreement keeps its explicit amount until calculation inputs change', () => {
  const old = { dealValue: 100000, commissionPct: 2, commissionAmount: 1250.5 };
  assert.equal(dealCommissionPayload({ mode: 'PERCENT', dealValue: '100000', percentage: '2', amount: '1250.5' }, old).commissionAmount, 1250.5);
  assert.equal(dealCommissionPayload({ mode: 'PERCENT', dealValue: '120000', percentage: '2', amount: '1250.5' }, old).commissionAmount, 2400);
});
