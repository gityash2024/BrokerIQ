import { test } from 'node:test';
import { Script } from 'node:vm';
import { strict as assert } from 'node:assert';
import { inventoryOverviewSectors, inventoryOverviewMapHtml, type InventoryOverview } from '../inventory-overview';
const data: InventoryOverview = {
  generatedAt: '2026-12-01T04:00:00Z',
  locations: [{ sector: 'Sector 45', latitude: 28.44, longitude: 77.07 }],
  cells: [
    { sector: '45', purpose: 'RENT', category: 'RESIDENTIAL', roomKind: 'BHK', bhk: 2, count: 3, minPrice: 25000, maxPrice: 40000 },
    { sector: 'Sector 45', purpose: 'SALE', category: 'RESIDENTIAL', roomKind: 'BHK', bhk: 2, count: 1, minPrice: 10000000, maxPrice: 10000000 },
    { sector: 'Sector 45', purpose: 'RENT', category: 'COMMERCIAL', roomKind: null, bhk: null, count: 2, minPrice: 50000, maxPrice: 70000 },
    { sector: 'Sector 57', purpose: 'RENT', category: 'RESIDENTIAL', roomKind: 'RK', bhk: null, count: 4, minPrice: 15000, maxPrice: 19000 },
  ],
};
test('sector overview keeps rent and sale ranges separate and merges sector aliases', () => {
  const s = inventoryOverviewSectors(data);
  assert.equal(s[0].count, 6);
  assert.equal(s[0].commercialCount, 2);
  assert.equal(s[0].latitude, 28.44);
  assert.equal(s[1].latitude, null);
  assert.deepEqual(s[0].prices, [
    { purpose: 'RENT', min: 25000, max: 70000 },
    { purpose: 'SALE', min: 10000000, max: 10000000 },
  ]);
});
test('overview filters compose without changing source totals', () => {
  const s = inventoryOverviewSectors(data, { purpose: 'RENT', category: 'RESIDENTIAL', bhk: '2 BHK', sector: '45' });
  assert.equal(s.length, 1);
  assert.equal(s[0].count, 3);
  assert.equal(s[0].saleCount, 0);
  assert.equal(data.cells.length, 4);
  assert.equal(inventoryOverviewSectors(data, { bhk: 'RK' })[0].count, 4);
  assert.deepEqual(inventoryOverviewSectors(data, { category: 'PLOT' }), []);
});
test('map embeds only mapped sector aggregates and escapes hostile labels', () => {
  const s = inventoryOverviewSectors(data);
  s[0].sector = '</script><script>alert(1)</script>';
  const html = inventoryOverviewMapHtml(s, 'https://brokeriq.example/');
  assert.ok(!html.includes('</script><script>alert'));
  assert.ok(html.includes('\\u003c'));
  assert.ok(html.includes('OpenStreetMap'));
  assert.ok(!html.includes('Sector 57'));
  assert.ok(!html.includes('ownerPhone'));
  assert.ok(!html.includes('10000000'));
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Script(script));
});
test('overview opens Available inventory with all chosen transaction/category/configuration filters', async () => {
  const { inventoryOverviewTarget } = await import('../inventory-overview');
  assert.deepEqual(inventoryOverviewTarget('Sector 45', { purpose: 'RENT', category: 'COMMERCIAL', bhk: '2 BHK' }), {
    folderMode: 'AVAILABLE',
    currentInventory: 'true',
    sector: 'Sector 45',
    purpose: 'RENT',
    category: 'COMMERCIAL',
    bhk: '2',
  });
  assert.equal(inventoryOverviewTarget('Sector 57', { bhk: 'RK' }).roomKinds, 'RK');
  assert.equal(inventoryOverviewTarget('Sector 57', { bhk: 'STUDIO' }).bhk, undefined);
});
test('sector multi-selection matches complete sector names and retains physical filters on drilldown', async () => {
  const { inventoryOverviewTarget, inventoryOverviewQuery } = await import('../inventory-overview');
  assert.deepEqual(
    inventoryOverviewSectors(data, { sectors: ['45', 'Sector 57'] }).map((sector) => sector.count),
    [6, 4],
  );
  assert.deepEqual(inventoryOverviewSectors(data, { sectors: ['Sector 4'] }), []);
  assert.deepEqual(
    inventoryOverviewQuery({ sectors: ['45'], propertyType: 'APARTMENT', furnishing: 'FULLY_FURNISHED', minArea: '800', maxArea: '1200', areaUnit: 'SQ_FT' }),
    { propertyType: 'APARTMENT', furnishing: 'FULLY_FURNISHED', minArea: '800', maxArea: '1200', areaUnit: 'SQ_FT' },
  );
  assert.equal(inventoryOverviewTarget('Sector 45', { floor: '1', minBudget: '30000', maxArea: '1200' }).floor, '1');
});
