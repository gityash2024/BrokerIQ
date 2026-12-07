import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHARING_UI_MESSAGES } from '../i18n/sharing-copy';
import { makeTranslator } from '../i18n/translate';

const languages = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'];
for (const language of languages) {
  test(`sharing copy is complete and keeps dynamic values in ${language}`, () => {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8')) as Record<string, string>;
    const translate = makeTranslator(dictionary);
    for (const source of SHARING_UI_MESSAGES) {
      const value = dictionary[source];
      assert.ok(value?.trim(), `${language}: missing ${source}`);
      const count = (source.match(/\{n\}/g) ?? []).length;
      const placeholders = [...value.matchAll(/\{(n|\d+)\}/g)].map((match) => match[1]);
      assert.equal(placeholders.length, count, `${language}: lost dynamic field in ${source}`);
      let cursor = 0;
      const positions = placeholders.map((field) => (field === 'n' ? ++cursor : Number(field))).sort((a, b) => a - b);
      assert.deepEqual(
        positions,
        Array.from({ length: count }, (_, index) => index + 1),
        `${language}: duplicate or invalid field in ${source}`,
      );
      let next = 0;
      const values = Array.from({ length: count }, (_, index) => `8732${index}XYZ`);
      const rendered = translate(source.replace(/\{n\}/g, () => values[next++]));
      for (const field of values) assert.ok(rendered.includes(field), `${language}: changed value ${field}`);
      assert.ok(!/\{(?:n|\d+)\}/.test(rendered), `${language}: unresolved placeholder`);
    }
    // Property facts, account IDs and URLs are data, never catalog entries.
    for (const data of ['BIQ-000001', '46', '₹30,000', '+919812340987', 'https://example.test/property/813']) {
      assert.equal(translate(data), data);
    }
  });
}
