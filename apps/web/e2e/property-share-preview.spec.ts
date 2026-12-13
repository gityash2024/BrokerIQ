import { expect, test } from '@playwright/test';
import { API, createBrokerFixture } from './fixtures';

test('video-only shared property crawler metadata includes an image endpoint and client-safe details', async ({ request }) => {
  const { session } = await createBrokerFixture(request);
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const property = await request.post(API + '/inventory', {
    headers,
    data: {
      sector: 'Sector 46',
      houseNo: 'PRIVATE-UNIT-PREVIEW',
      purpose: 'RENT',
      propertyType: 'BUILDER_FLOOR',
      monthlyRent: 32000,
      bhk: 2,
      roomKind: 'BHK',
      furnishing: 'SEMI_FURNISHED',
      videoUrls: ['https://res.cloudinary.com/gallery-test/video/upload/room.mp4'],
      details: { tenantTypes: ['FAMILY'], possessionDate: '2026-12-01' },
    },
  });
  expect(property.status()).toBe(201);
  const id = (await property.json()).id;
  // Use the pre-existing no-mediaMode contract to verify old-client compatibility.
  const gallery = await request.post(API + `/inventory/${id}/photo-gallery`, { headers, data: { includeVideos: true } });
  expect(gallery.status(), await gallery.text()).toBe(201);
  const value = await gallery.json(),
    pathname = new URL(value.url).pathname;
  const response = await request.get(pathname, { headers: { 'User-Agent': 'WhatsApp/2.24' } });
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('property="og:image"');
  expect(html).toContain('/preview.jpg');
  expect(html).toContain('2 BHK');
  const metadataDescription = html.match(/<meta[^>]*property="og:description"[^>]*>/)?.[0] ?? '';
  expect(metadataDescription).toContain('32,000');
  expect(metadataDescription).not.toMatch(/PRIVATE-UNIT|Allowed tenants|Family|Possession|Created/);
  // Actual photo/video bytes and expiry/revocation are verified against encrypted local storage in the API HTTP suite.
});
