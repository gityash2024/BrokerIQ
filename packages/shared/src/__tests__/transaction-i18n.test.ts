import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TRANSACTION_UI_MESSAGES } from '../i18n/transaction-copy';
import { makeTranslator } from '../i18n/translate';

const languages = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'];
const technicalLabels = new Set(['GST', 'GST %', 'GST 18%', 'UPI ID', 'UPI']);

for (const language of languages) {
  test(`transaction copy covers review, recovery and financial states in ${language}`, () => {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8')) as Record<string, string>;
    const translate = makeTranslator(dictionary);
    for (const source of TRANSACTION_UI_MESSAGES) {
      const value = dictionary[source];
      assert.ok(value?.trim(), `${language}: missing ${source}`);
      // A missing translation must not be hidden by copying the English sentence.
      if (language !== 'en' && /^[A-Za-z]/.test(source) && !/[\u0900-\u097f]/.test(source) && !technicalLabels.has(source)) {
        assert.notEqual(value, source, `${language}: English fallback for ${source}`);
      }
      const expected = [...source.matchAll(/\{n\}/g)].map((_, i) => i + 1);
      let cursor = 0;
      const actual = [...value.matchAll(/\{(n|\d+)\}/g)].map((match) => (match[1] === 'n' ? ++cursor : Number(match[1]))).sort((a, b) => a - b);
      assert.deepEqual(actual, expected, `${language}: lost/repeated dynamic field in ${source}`);
    }
    // Dynamic invoice identities survive translation without translating record data.
    const invoiceNumber = 'BIQ-20261208-00317';
    const version = '27';
    assert.ok(translate(`${invoiceNumber} · Payments`).includes(invoiceNumber));
    assert.ok(translate(`Version ${version}`).includes(version));
    for (const [input, fact, englishSource] of [
      [`Edit invoice ${invoiceNumber}`, invoiceNumber, true],
      [`Cancel invoice ${invoiceNumber}?`, invoiceNumber, true],
      [`${invoiceNumber} — payment मिला`, invoiceNumber, false],
      ['UPI: broker123@upi · बदलें', 'broker123@upi', false],
      [' · due 08/12/2026', '08/12/2026', true],
    ] as const) {
      assert.ok(translate.has(input), `${language}: untranslated dynamic invoice label: ${input}`);
      const output = translate(input);
      assert.ok(output.includes(fact), `${language}: dynamic record fact changed: ${input}`);
      if (language !== 'en' && englishSource) assert.notEqual(output, input, `${language}: dynamic English fallback: ${input}`);
    }
    for (const data of ['BANK-UTR-671208', '+919812340987', 'https://example.test/pay/abc123', '₹31,000']) {
      assert.equal(translate(data), data);
    }
  });
}

test('transaction catalog is unique and includes the irreversible and uncertain outcomes', () => {
  assert.equal(new Set(TRANSACTION_UI_MESSAGES).size, TRANSACTION_UI_MESSAGES.length);
  for (const source of [
    'Discard unsaved payment details?',
    'Reverse this verified entry',
    'Delivery pending review',
    'Confirm not sent',
    'Provider accepted',
    'Saved draft is based on an older revision. Review the latest record before saving.',
    'Property details are restricted by the current access grant.',
  ])
    assert.ok((TRANSACTION_UI_MESSAGES as readonly string[]).includes(source), source);
});

test('visible transaction form/action literals have a dictionary entry in every supported language', () => {
  const paths = [
    'apps/mobile/app/deals.tsx',
    'apps/mobile/app/deals/[id].tsx',
    'apps/mobile/src/components/deal-editor.tsx',
    'apps/mobile/src/components/deal-documents.tsx',
    'apps/mobile/src/components/form-draft-notice.tsx',
    'apps/mobile/src/components/invoice-payments.tsx',
    'apps/mobile/src/components/invoice-reminders.tsx',
    'apps/mobile/app/invoices.tsx',
    'apps/mobile/app/invoices/new.tsx',
    'apps/web/src/components/broker/deals.tsx',
    'apps/web/src/components/broker/deal-documents.tsx',
    'apps/web/src/components/broker/form-draft-notice.tsx',
    'apps/web/src/components/broker/invoices.tsx',
    'apps/web/src/components/broker/invoice-payments.tsx',
    'apps/web/src/components/broker/invoice-reminders.tsx',
  ];
  const sources = new Set<string>();
  for (const path of paths) {
    const body = readFileSync(join(__dirname, '../../../../', path), 'utf8');
    for (const match of body.matchAll(/(?:title|label|hint|text|placeholder|alt|accessibilityLabel)=["']([^"'\n<>]+)["']/g)) sources.add(match[1]);
    for (const match of body.matchAll(/<(?:Txt|p|span|h[1-6]|Button|Field|Badge|Chip|label)(?:\s[^>]*)?>\s*([A-Z][^<>{}\n]+?)\s*</g)) sources.add(match[1]);
  }
  const technical = new Set(['₹', 'YYYY-MM-DD', 'PDF']);
  for (const language of languages) {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8')) as Record<string, string>;
    for (const source of sources) {
      if (technical.has(source)) continue;
      assert.ok(dictionary[source]?.trim(), `${language}: visible label missing: ${source}`);
    }
  }
});
