import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { LANGUAGE_CODES } from '@brokeriq/shared';
import { invoicePdfCopy } from '../invoices/invoice-pdf';
import { renderBusinessReportPdf, type ReportPdfDeal, type ReportPdfSummary } from './reports-pdf';

function actualText(pdf: Buffer) {
  const values: string[] = [],
    body = pdf.toString('latin1');
  for (const match of body.matchAll(/stream\r?\n/g)) {
    const start = match.index! + match[0].length,
      end = body.indexOf('endstream', start);
    try {
      const stream = inflateSync(pdf.subarray(start, end)).toString('latin1');
      for (const value of stream.matchAll(/\/ActualText\s*(?:<([a-fA-F0-9]+)>|\(((?:\\[\s\S]|[^\\)])*)\))/g)) {
        const literal = value[2]?.replace(/\\([0-7]{1,3}|[\s\S])/g, (_match, escaped: string) =>
          /^[0-7]+$/.test(escaped)
            ? String.fromCharCode(parseInt(escaped, 8))
            : (({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' } as Record<string, string>)[escaped] ?? escaped),
        );
        const bytes = value[1] ? Buffer.from(value[1], 'hex') : Buffer.from(literal ?? '', 'latin1');
        values.push(
          bytes.length >= 2 && bytes.readUInt16BE(0) === 0xfeff ? Buffer.from(bytes.subarray(2)).swap16().toString('utf16le') : bytes.toString('utf8'),
        );
      }
    } catch {}
  }
  return values.join('\n');
}
const month = {
  month: '2026-12',
  deals: 2,
  dealValue: 31000.25,
  commission: 30000,
  received: 12345.67,
  invoiced: 35400,
  gst: 5400,
  invoiceReceived: 1250.5,
  invoiceOutstanding: 34149.5,
};
const summary: ReportPdfSummary = {
  from: '2026-12-01',
  to: '2026-12-11',
  totals: { ...month, leads: 4, visits: 3, pending: 17654.33, invoicesPaid: 590 },
  months: [month],
  agents: [{ agent: 'अशोक / অরুণ / علی', deals: 2, commission: 30000 }],
};
const org = { name: 'BrokerIQ / व्यापार / ব্যবসা / کاروبار', gstNumber: '06ABCDE1234F1Z5', reraNumber: 'GGM-2026-813' };
const deals: ReportPdfDeal[] = [
  {
    title: 'Property 813 / घर / گھر',
    closedAt: new Date('2026-12-05T12:00:00Z'),
    dealValue: 31000.25,
    commissionAmount: 30000,
    commissionReceived: 12345.67,
    lead: { name: 'Client / समीक्षा / فاطمہ' },
    agent: { name: 'अशोक / অরুণ / علی' },
  },
];

jest.setTimeout(90000);
it.each(LANGUAGE_CODES)('renders %s report labels and mixed-script facts without stripping data', async (language) => {
  const original = JSON.stringify({ summary, org, deals });
  const pdf = await renderBusinessReportPdf(summary, org, deals, language);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const content = actualText(pdf);
  expect(content).toContain(invoicePdfCopy(language)('Business report'));
  for (const fact of ['BrokerIQ', 'व्यापार', 'ব্যবসা', 'کاروبار', 'अशोक', 'অরুণ', 'علی', 'समीक्षा', 'فاطمہ', 'GGM-2026-813']) expect(content).toContain(fact);
  expect(JSON.stringify({ summary, org, deals })).toBe(original);
  const directory = process.env.REPORT_PDF_EVIDENCE_DIR;
  if (directory) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, `report-${language}.pdf`), pdf);
  }
});
it('repeats table headers and preserves every long row across page breaks', async () => {
  const rows = Array.from({ length: 18 }, (_, index) => ({ ...deals[0], title: `ROW-${index + 1} ` + 'मूल तथ्य محفوظ / '.repeat(index === 0 ? 220 : 8) }));
  const pdf = await renderBusinessReportPdf(summary, org, rows, 'ur');
  const content = actualText(pdf),
    pages = pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
  expect(pages).toBeGreaterThan(3);
  for (let i = 1; i <= rows.length; i++) expect(content).toContain(`ROW-${i}`);
  expect(content.split(invoicePdfCopy('ur')('Details')).length).toBeGreaterThan(3);
  const directory = process.env.REPORT_PDF_EVIDENCE_DIR;
  if (directory) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'report-ur-pagination.pdf'), pdf);
  }
});
it('rejects unsupported characters while preserving original record content', async () => {
  const original = 'Original unsupported character \u{10FFFF}';
  await expect(renderBusinessReportPdf(summary, { ...org, name: original }, deals, 'hi')).rejects.toThrow('original text is preserved');
  expect(original).toContain('\u{10FFFF}');
});
