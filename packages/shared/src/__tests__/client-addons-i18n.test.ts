import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGE_CODES } from '../i18n/languages';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const keys = [
  'Photos + video',
  'Lift',
  'Navigation',
  'No lift',
  'Image previews on this device',
  'Property access custom sound',
  'Save with missing details?',
  'These details are not filled. You can save now and update them later.',
  'Continue saving',
  'Edit details',
  'This saves the partial property only. Availability is not confirmed.',
  'Saved to Survey. You can add missing details later.',
  'Survey details saved on this device. They will sync automatically.',
  'Property details or access changed. Review the refreshed preview before sharing.',
  'Property access changed. Reopen this screen before sharing.',
  'Review each selected property before sharing.',
  'Property access expired. Select the property again.',
];
test('all thirteen languages supply the new partial-save, media and notification messages', () => {
  for (const lang of LANGUAGE_CODES) {
    const dict = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', lang + '.json'), 'utf8'));
    for (const key of keys) {
      assert.equal(typeof dict[key], 'string', lang + ':' + key);
      assert.ok(dict[key].trim().length);
      if (lang !== 'en') assert.notEqual(dict[key], key, lang + ': untranslated ' + key);
    }
  }
});
