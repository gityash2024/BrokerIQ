import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inventoryHighlights, inventoryShareFingerprint, clientPropertyShare } from '../inventory-presentation';
import type { LedgerItem } from '../inventory';
const photo = 'https://brokeriq.example/api/media/f/listing/org/202612/aaaaaaaaaaaaaaaaaaaa';
const video = 'https://brokeriq.example/api/media/f/listing/org/202612/bbbbbbbbbbbbbbbbbbbb';
test('authorized photo/video combinations and recorded lift/tenant facts remain distinct', () => {
  assert.deepEqual(inventoryHighlights({ photoUrls: [photo] }), [{ key: 'media', label: 'Photos' }]);
  assert.deepEqual(inventoryHighlights({ videoUrls: [video] }), [{ key: 'media', label: 'Video' }]);
  assert.deepEqual(inventoryHighlights({ photoUrls: [photo], videoUrls: [video], amenities: ['LIFT'], details: { tenantTypes: ['FAMILY', 'BACHELORS'] } }), [
    { key: 'media', label: 'Photos + video' },
    { key: 'lift', label: 'Lift' },
    { key: 'tenant', label: 'Family · Bachelors' },
  ]);
  assert.deepEqual(
    inventoryHighlights({ photoUrls: ['https://x.example/api/media/f/private/a'], amenities: [], details: { lift: 'yes', tenantType: 'PRIVATE CONTACT' } }),
    [],
  );
  assert.deepEqual(inventoryHighlights({ details: { lift: false } }), [{ key: 'lift', label: 'No lift' }]);
});
test('client share adds media and lift highlights without internal tenant facts, dates or hidden address/contact fields', () => {
  const text = clientPropertyShare({
    houseNo: 'SECRET-HOUSE',
    sector: 'Sector 46',
    details: { tenantTypes: ['FAMILY'], possessionDate: '2026-12-01' },
    createdAt: '2026-12-01',
    amenities: ['LIFT'],
    photoUrls: [photo],
    videoUrls: [video],
  });
  assert.match(text, /Media: Photos \+ video/);
  assert.match(text, /Lift: Yes/);
  assert.doesNotMatch(text, /Allowed tenants|Family|SECRET|2026|Created|Possession/);
});
function half(approvalId: string, exp: number) {
  const body = Buffer.from(JSON.stringify({ approvalId, agentId: 'agent', exp })).toString('base64url');
  return `https://brokeriq.example/api/media/property-half/${body}.${'a'.repeat(43)}.webp`;
}
test('share comparison ignores only signed Half token rotation while current grant and content changes require review', () => {
  const item = {
    id: 'one',
    revision: 2,
    detailAccess: 'APPROVED',
    detailAccessMode: 'HALF',
    detailAccessExpiresAt: '2026-12-12T00:00:00Z',
    photoUrls: [half('approval1', 10)],
    videoUrls: [],
    purpose: 'RENT',
    monthlyRent: 12000,
  } as Partial<LedgerItem>;
  const before = inventoryShareFingerprint(item);
  assert.equal(before, inventoryShareFingerprint({ ...item, photoUrls: [half('approval1', 20)] }));
  for (const patch of [
    { photoUrls: [half('approval2', 20)] },
    { photoUrls: [] },
    { detailAccessMode: 'FULL' as const },
    { detailAccessExpiresAt: '2026-12-13T00:00:00Z' },
    { revision: 3 },
    { monthlyRent: 13000 },
  ])
    assert.notEqual(before, inventoryShareFingerprint({ ...item, ...patch }));
});
