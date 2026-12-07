import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { isPropertyGalleryToken } from '../property-gallery-token';
import { normalizeNativeIntent, notificationPath } from '../notification-links';
import { propertyGalleryDraft } from '../inventory';

test('legacy and bounded signed galleries work across sharing and native deep links', () => {
  for (const token of ['a'.repeat(48), 'h.' + 'b'.repeat(4000) + '.' + 'c'.repeat(43)]) {
    assert.equal(isPropertyGalleryToken(token), true);
    const path = '/photos/' + token;
    assert.equal(normalizeNativeIntent('brokeriq:/' + path), path);
    assert.ok(propertyGalleryDraft('Property', 'https://brokeriq.example' + path).includes(path));
  }
});

test('gallery shape checks reject extra segments, excessive length and credentials', () => {
  for (const token of ['', 'a'.repeat(47), 'h.abc.short', 'h.abc.' + 'c'.repeat(43) + '.extra', 'h.' + 'b'.repeat(9000) + '.' + 'c'.repeat(43)]) {
    assert.equal(isPropertyGalleryToken(token), false);
    assert.throws(() => propertyGalleryDraft('Property', 'https://brokeriq.example/photos/' + token));
  }
  assert.throws(() => propertyGalleryDraft('Property', 'https://user:password@brokeriq.example/photos/' + 'a'.repeat(48)));
  assert.equal(notificationPath('/lead/' + 'a'.repeat(3000)), null);
  assert.equal(normalizeNativeIntent('brokeriq://photos/h.abc.' + 'c'.repeat(43) + '/other'), '/');
});
