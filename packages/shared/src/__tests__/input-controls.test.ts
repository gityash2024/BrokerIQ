import { conversationMessageTime } from '../utils';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  displayCalendarDate,
  parseCalendarInput,
  budgetScale,
  budgetSliderAmount,
  areaScale,
  areaSliderAmount,
  formatUiDate,
  formatUiDateTime,
} from '../input-controls';
import { shareInventoryFilterQuery } from '../share-inventory-filters';
test('day/month/year entry roundtrips without timezone conversion and rejects invalid calendar days', () => {
  assert.equal(displayCalendarDate('2026-12-02'), '02/12/2026');
  assert.equal(parseCalendarInput('02/12/2026'), '2026-12-02');
  assert.equal(parseCalendarInput('29/02/2024'), '2024-02-29');
  for (const value of ['29/02/2026', '31/04/2026', '02/13/2026', '00/12/2026']) assert.equal(parseCalendarInput(value), null);
  assert.equal(parseCalendarInput(''), '');
  assert.equal(parseCalendarInput('02/12/2026 23:59', 'datetime-local'), '2026-12-02T23:59');
  assert.equal(parseCalendarInput('02/12/2026 24:01', 'datetime-local'), null);
  assert.equal(parseCalendarInput('12/2026', 'month'), '2026-12');
});
test('budget slider uses approved Rent and Sale limits and steps', () => {
  assert.deepEqual(budgetScale('RENT'), { max: 500000, step: 500, label: 'Rent / month' });
  assert.equal(budgetScale('SALE').max, 1000000000);
  assert.equal(budgetScale('SALE').step, 100000);
  assert.equal(budgetSliderAmount(0.001, 'RENT'), 500);
  assert.equal(budgetSliderAmount(2, 'RENT'), 500000);
  assert.equal(budgetSliderAmount(-1, 'SALE'), 0);
});
test('area sliders use unit-specific steps, clamp gestures and avoid floating-point artifacts', () => {
  for (const [unit, step] of [
    ['SQ_FT', 50],
    ['SQ_YD', 10],
    ['SQ_M', 5],
    ['ACRE', 0.1],
    ['HECTARE', 0.1],
  ] as const)
    assert.equal(areaScale(unit).step, step);
  assert.equal(areaSliderAmount(0.003, 'ACRE'), 0.3);
  assert.equal(areaSliderAmount(2, 'SQ_FT'), 50000);
  assert.equal(areaSliderAmount(-1, 'SQ_YD'), 0);
  assert.equal(areaSliderAmount(Number.NaN, 'SQ_M'), 0);
});
test('share filters preserve multiple selections and physical filters in server query', () => {
  assert.deepEqual(
    shareInventoryFilterQuery({
      sectors: ['Sector 27', 'Sector 28'],
      purposes: ['RENT', 'SALE'],
      configurations: ['2', 'RK'],
      furnishings: ['FULLY_FURNISHED'],
      floor: '1',
      minBudget: '500',
      maxBudget: '100000',
      minArea: '100',
      maxArea: '500',
      areaUnit: 'SQ_FT',
    }),
    {
      purposes: 'RENT,SALE',
      configurations: '2,RK',
      furnishings: 'FULLY_FURNISHED',
      selectedSectors: 'Sector 27,Sector 28',
      floor: '1',
      minBudget: '500',
      maxBudget: '100000',
      minArea: '100',
      maxArea: '500',
      areaUnit: 'SQ_FT',
    },
  );
});

test('all displayed dates use day/month/year with calendar month/year and IST rollover retained', () => {
  assert.equal(formatUiDate('2026-12-02T08:15:00Z', { day: 'numeric', month: 'short' }), '02/12/2026');
  assert.equal(formatUiDate('2026-12-02T08:15:00Z', { month: 'long', year: '2-digit' }), '12/2026');
  assert.equal(formatUiDate('2026-12-02T08:15:00Z', { hour: '2-digit', minute: '2-digit' }), '02/12/2026, 13:45');
  assert.equal(formatUiDateTime('2026-12-02T08:15:00Z'), '02/12/2026, 13:45');
  const now = new Date('2026-12-02T01:00:00Z');
  assert.match(conversationMessageTime('2026-12-01T09:00:00Z', now), /^01\/12\/2026 · /);
  assert.doesNotMatch(conversationMessageTime('2026-12-01T20:00:00Z', now), /\//);
  assert.equal(formatUiDate('invalid'), '—');
});
