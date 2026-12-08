import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { canonicalInventorySector, surveySectors } from '../inventory-folders';

test('numeric sector identities absorb legacy repeated prefixes without rewriting source records', () => {
  for (const label of ['46', 'Sector 46', 'Sector sector 46', 'Sec. Sector 046', ' sector  sec-sector   46 ', 'SectorSector46']) {
    assert.equal(canonicalInventorySector(label), 'Sector 46', label);
  }
  assert.equal(canonicalInventorySector('Sector Sec. 046a'), 'Sector 46A');
  assert.equal(canonicalInventorySector('Sector Sector 046 / Part 02'), 'Sector 46/2');
});

test('locality names and out-of-range numbers remain distinct', () => {
  for (const label of ['Sector Heights', 'Sector 46 Road', 'Sector 1000', 'Sector sector 1000', 'DLF Phase 4', '46-123']) {
    assert.equal(canonicalInventorySector(label), label);
  }
  assert.equal(canonicalInventorySector('  Sector   Heights '), 'Sector Heights');
});

test('Survey master sectors deduplicate canonical numeric aliases and retain numeric ordering', () => {
  assert.deepEqual(surveySectors(['Sector 69', 'Sector sector 46', 'Sector 46', 'Sec 045', 'Sector Heights']), [
    'Sector 27',
    'Sector 45',
    'Sector 46',
    'Sector 69',
    'Sector Heights',
  ]);
});
