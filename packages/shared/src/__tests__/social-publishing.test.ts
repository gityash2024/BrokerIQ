import test from 'node:test';
import assert from 'node:assert/strict';
import { socialDraftSchema, socialProviderState } from '../social-publishing';
import { normalizeNativeIntent } from '../notification-links';
import { getIntegration, settingsPathFor } from '../integrations/registry';
const draft = {
  clientMutationId: '2ccbc372-e967-4d39-9421-bb2c4a11632e',
  brandId: 'verified-channel',
  listingId: 'current-listing',
  title: 'Reviewed announcement',
  text: 'Public caption',
  networks: ['facebook'],
  mediaIds: [],
};
test('social drafts reject caller URLs, provider IDs and duplicate channels', () => {
  assert.equal(socialDraftSchema.safeParse({ ...draft, mediaUrls: ['https://untrusted.example'] }).success, false);
  assert.equal(socialDraftSchema.safeParse({ ...draft, remoteId: 'other-provider-post' }).success, false);
  assert.equal(socialDraftSchema.safeParse({ ...draft, networks: ['facebook', 'facebook'] }).success, false);
});
test('scheduled social drafts require a valid timezone and offset-aware time', () => {
  assert.equal(socialDraftSchema.safeParse({ ...draft, scheduledAt: '2026-12-20T10:30' }).success, false);
  assert.equal(socialDraftSchema.safeParse({ ...draft, timezone: 'not-a-timezone' }).success, false);
  assert.equal(socialDraftSchema.safeParse({ ...draft, scheduledAt: '2026-12-20T10:30:00+05:30', timezone: 'Asia/Kolkata' }).success, true);
});
test('accepted, pending and manual provider states never claim a published post', () => {
  assert.equal(socialProviderState([{ status: 'PENDING' }]), 'SCHEDULED');
  assert.equal(socialProviderState([{ status: 'AWAITING_CONFIRMATION' }]), 'AWAITING_CONFIRMATION');
  assert.equal(socialProviderState([{ status: 'PUBLISHED' }, { status: 'ERROR' }]), 'PARTIAL');
  assert.equal(socialProviderState([{ status: 'PUBLISHED' }]), 'PUBLISHED');
  assert.equal(socialProviderState([]), 'NEEDS_REVIEW');
});
test('social deep links normalize only the registered module route', () => {
  assert.equal(normalizeNativeIntent('brokeriq://social'), '/social');
  assert.equal(normalizeNativeIntent('/broker/social'), '/social');
  assert.equal(normalizeNativeIntent('brokeriq://social/unknown'), '/');
  assert.equal(normalizeNativeIntent('https://evil.example/social'), '/');
});
test('Buffer setup is free-plan aware and keeps the app secret platform-only', () => {
  const d = getIntegration('buffer_oauth')!;
  assert.equal(d.scope, 'platform');
  assert.ok(d.freeTier.includes('3'));
  assert.ok(d.fields.find((f) => f.key === 'clientSecret')?.secret);
  assert.ok(!d.fields.some((f) => f.public));
  assert.equal(settingsPathFor(getIntegration('buffer')!), '/broker/social');
});
