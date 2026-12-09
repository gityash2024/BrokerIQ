import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BILLING_UI_MESSAGES } from '../i18n/billing-copy';
for (const language of ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'])
  test(`Billing strings and placeholders cover ${language}`, () => {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8')) as Record<string, string>;
    for (const key of BILLING_UI_MESSAGES) {
      assert.ok(dictionary[key]?.trim(), `Missing ${key}`);
      assert.equal(dictionary[key].split('{n}').length, key.split('{n}').length, `Changed placeholder: ${key}`);
    }
  });
