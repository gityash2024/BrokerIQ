import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTranslator } from '../i18n/translate';

const languages = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur'];
const required = [
  'Business report',
  'Metric',
  'Visits done',
  'Fully paid invoices',
  'Taxable value',
  'Invoice no',
  'Best source',
  'Weekly report',
  'enquiries',
  'Analytics & reports',
  'Performance, collections and the records behind every total.',
  'Conversion of leads created in this period',
  'Current stage of leads created in this period',
  'Current stage of leads created in the period',
  'Current visible inventory · date and lead filters do not apply',
  'Current snapshot · period, source and stage filters do not apply',
  'Collections & outstanding',
  'Invoices created in the period; verified receipts as of now',
  'Invoices created in the selected period; current verified balances',
  'Issued invoices created in this period. Verified payments and balances as of now.',
  'IST · Deals by close date, invoices by creation date. Balances reflect verified payments as of now.',
  'Both dates are inclusive in India time.',
  'Choose valid dates in order, up to 3 years.',
  'Pending payment proofs are excluded.',
  'Figures come from BrokerIQ records. Reconcile with your accountant before filing.',
  'Only records permitted for your role and workspace are included.',
  'Records matching the selected filters and your current access.',
  'Report link is invalid. Refresh and try again.',
  'Reports permission is required',
  'Detailed reports require deals, leads and inventory view permissions',
  'Invalid calendar date',
  'Invalid timestamp',
  'Invalid record status',
  'Use a calendar date or an ISO timestamp with timezone',
  'Select an ordered date range of at most three years',
  'Lead view permission is required for these filters',
  'Only your own records are available',
  'Team view permission is required',
  'Record viewing permission is required',
  'Select a member of this workspace',
  'Business PDF',
  'Deals CSV',
  'Invoices CSV',
  'Agents CSV',
  '7 days',
  '30 days',
  '90 days',
  '1 year',
];

for (const language of languages) {
  test(`analytics accounting basis, filters and access messages cover ${language}`, () => {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8')) as Record<string, string>;
    const translate = makeTranslator(dictionary);
    for (const key of required) {
      assert.ok(dictionary[key]?.trim(), `${language}: missing ${key}`);
      if (language !== 'en') assert.notEqual(dictionary[key], key, `${language}: English fallback for ${key}`);
    }
    // User-entered facts must never be replaced by financial UI translations.
    for (const raw of ['BIQ-000347', 'Jane Example · 813', '₹31,000', 'BANK-UTR-1211', '+919812340987', 'https://example.test/property/813'])
      assert.equal(translate(raw), raw, `${language}: altered record fact ${raw}`);
  });
}

test('actual Analytics and Reports screen literals have all 13 dictionaries', () => {
  const files = [
    'apps/web/src/app/broker/analytics/page.tsx',
    'apps/web/src/app/broker/reports/page.tsx',
    'apps/mobile/app/analytics.tsx',
    'apps/mobile/app/reports.tsx',
  ];
  const keys = new Set<string>();
  for (const file of files) {
    const source = readFileSync(join(__dirname, '../../../../', file), 'utf8');
    for (const match of source.matchAll(/\bt\('([^'\n]+)'\)/g)) keys.add(match[1]);
    for (const match of source.matchAll(/(?:title|label|hint|subtitle|placeholder|accessibilityLabel)="([^"\n<>]+)"/g)) keys.add(match[1]);
    for (const match of source.matchAll(/<(?:Txt|p|span|h[1-6])(?:\s[^>]*)?>\s*([A-Z][^<>{}\n]+?)\s*</g)) keys.add(match[1]);
  }
  const technical = new Set(['DD/MM/YYYY', 'IST', 'PDF', 'CSV', 'GST', 'GST CSV']);
  for (const language of languages) {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8')) as Record<string, string>;
    for (const key of keys) {
      if (technical.has(key)) continue;
      assert.ok(dictionary[key]?.trim(), `${language}: untranslated screen literal ${key}`);
    }
  }
});
