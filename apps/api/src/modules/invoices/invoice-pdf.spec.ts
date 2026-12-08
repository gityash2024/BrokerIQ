import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
function hasActualText(pdf: Buffer) {
  const body = pdf.toString('latin1');
  for (const match of body.matchAll(/stream\r?\n/g)) {
    const start = match.index! + match[0].length,
      end = body.indexOf('endstream', start);
    try {
      if (inflateSync(pdf.subarray(start, end)).toString('latin1').includes('/ActualText')) return true;
    } catch {}
  }
  return false;
}
function actualTextValues(pdf: Buffer) {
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
import { LANGUAGE_CODES } from '@brokeriq/shared';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { fontPath } from '../../common/pdf';
import { invoicePdfLanguage, invoiceVisualRuns, withInvoiceRunDirection, renderInvoicePdf, type InvoicePdfRecord } from './invoice-pdf';

// Isolated rendering fixture; never seeded into a workspace or sent to a provider.
export const invoicePdfFixture: InvoicePdfRecord = {
  number: 'REGRESSION-INVOICE-42',
  createdAt: new Date('2026-12-08T06:00:00Z'),
  dueDate: new Date('2026-12-12T00:00:00Z'),
  clientName: 'CLIENT-42 / ग्राहक / গ্রাহক / گاہک',
  clientPhone: '+919100000042',
  clientEmail: 'invoice-regression@e2e.test',
  items: [{ description: 'Brokerage / दलाली / দালালি / కమిషన్ / தரகு / દલાલી / ಕಮಿಷನ್ / കമ്മീഷൻ / ଦଲାଲି / ਦਲਾਲੀ / দালালি / دلالی', amount: 1000.25 }],
  gstPct: 18,
  subtotal: 1000.25,
  total: 1180.3,
  paidAmount: 800,
  status: 'SENT',
  paidAt: null,
  notes: 'REGRESSION ONLY / मूल तथ्य सुरक्षित / ৰাইজ / اصل ریکارڈ محفوظ',
  organization: {
    name: 'ISOLATED PDF REGRESSION',
    address: 'Sector 46 / सेक्टर 46 / সেক্টৰ ৪৬ / سیکٹر 46',
    phone: '+919100000043',
    email: 'firm-regression@e2e.test',
    gstNumber: 'REGRESSION-ONLY',
    reraNumber: null,
    upiId: null,
  },
};
it('keeps legacy English default and rejects unsupported or repeated language parameters', () => {
  expect(invoicePdfLanguage()).toBe('en');
  expect(invoicePdfLanguage('')).toBe('en');
  expect(invoicePdfLanguage('ur')).toBe('ur');
  expect(() => invoicePdfLanguage('unsupported')).toThrow();
  expect(() => invoicePdfLanguage(['hi', 'ur'] as unknown as string)).toThrow();
});
it('orders mixed Urdu and Latin number runs without reversing invoice numbers or removing script characters', () => {
  const runs = invoiceVisualRuns('رقم INV-42 مبلغ 1234');
  expect(runs.some((run) => run.text.includes('INV-42'))).toBe(true);
  expect(runs.some((run) => run.text.includes('1234'))).toBe(true);
  expect([...runs.map((run) => run.text).join('')].sort()).toEqual([...'رقم INV-42 مبلغ 1234'].sort());
});
it('shapes actual Urdu digit/date/currency glyphs left-to-right while retaining RTL word shaping', () => {
  const doc = new PDFDocument({ autoFirstPage: false });
  doc.registerFont('IR', fontPath('BrokerIQInvoice-Regular.ttf'));
  doc.font('IR');
  const font = (doc as any)._font.font;
  const samples = ['₹۱٬۰۰۰٫۲۵', '۱۲/۱۲/۲۰۲۶', 'Invoice INV-42 / ۱۲۳۴٫۵۶ روپے', 'اصل ریکارڈ: ۱۲۳۴ / CLIENT-42'];
  for (const text of samples)
    for (const run of invoiceVisualRuns(text)) {
      const visual = withInvoiceRunDirection(font, run, () =>
        font
          .layout(run.text, [])
          .glyphs.map((glyph: any) => String.fromCodePoint(...glyph.codePoints))
          .join(''),
      );
      if (run.level % 2 === 0) expect(visual).toBe(run.text);
    }
  const currency = invoiceVisualRuns(samples[0]);
  expect(currency).toHaveLength(1);
  expect(
    withInvoiceRunDirection(font, currency[0], () =>
      font
        .layout(currency[0].text, [])
        .glyphs.map((glyph: any) => String.fromCodePoint(...glyph.codePoints))
        .join(''),
    ),
  ).toBe('₹۱٬۰۰۰٫۲۵');
  // The override restores previous direction and never touches another font object/prototype.
  const separate = new PDFDocument({ autoFirstPage: false });
  separate.registerFont('IR', fontPath('BrokerIQInvoice-Regular.ttf'));
  separate.font('IR');
  expect((separate as any)._font.font).not.toBe(font);
  doc.destroy();
  separate.destroy();
});
it.each(LANGUAGE_CODES)('renders %s invoice labels and unchanged mixed-script facts with embedded licensed fonts', async (language) => {
  const original = JSON.stringify(invoicePdfFixture);
  const pdf = await renderInvoicePdf(invoicePdfFixture, language, null);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(10000);
  expect(hasActualText(pdf)).toBe(true);
  expect(JSON.stringify(invoicePdfFixture)).toBe(original);
  const directory = process.env.INVOICE_PDF_EVIDENCE_DIR;
  if (directory) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, `invoice-${language}.pdf`), pdf);
  }
});
it('rejects unsupported characters without silently dropping original user content', async () => {
  const input = { ...invoicePdfFixture, notes: 'Original unsupported character: \u{10FFFF}' };
  await expect(renderInvoicePdf(input, 'hi', null)).rejects.toThrow('original text is preserved');
  expect(input.notes).toContain('\u{10FFFF}');
});
it('preserves a long item description and multi-page notes', async () => {
  const input = { ...invoicePdfFixture, notes: 'মূল তথ্য محفوظ / मूल तथ्य सुरक्षित. '.repeat(90) };
  const pdf = await renderInvoicePdf(input, 'bn', null);
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
});

it('paginates the maximum supported item count, long descriptions, notes and QR without dropping facts', async () => {
  const items = Array.from({ length: 20 }, (_, index) => ({
    description: (`ROW-${String(index + 1).padStart(2, '0')} Brokerage / दलाली / دلالی / ` + 'property consultation '.repeat(8)).slice(0, 160),
    amount: 50,
  }));
  const input = {
    ...invoicePdfFixture,
    items,
    subtotal: 1000,
    total: 1180,
    notes: 'PAGINATION NOTE / मूल तथ्य सुरक्षित / اصل ریکارڈ محفوظ. '.repeat(30).slice(0, 1000),
    organization: { ...invoicePdfFixture.organization, upiId: 'regression@upi' },
  };
  const qr = await QRCode.toBuffer('upi://pay?pa=regression%40upi&am=380.00&cu=INR');
  const original = JSON.stringify(input),
    pdf = await renderInvoicePdf(input, 'ur', qr);
  expect(JSON.stringify(input)).toBe(original);
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  const directory = process.env.INVOICE_PDF_EVIDENCE_DIR;
  if (directory) writeFileSync(join(directory, 'invoice-pagination-ur.pdf'), pdf);
});

it('clearly labels cancellation and suppresses payment QR without altering invoice facts or history', async () => {
  const input = { ...invoicePdfFixture, status: 'CANCELLED', organization: { ...invoicePdfFixture.organization, upiId: 'regression@upi' } },
    original = JSON.stringify(input);
  const qr = await QRCode.toBuffer('upi://pay?pa=regression%40upi&am=380.30&cu=INR');
  const pdf = await renderInvoicePdf(input, 'en', qr),
    text = actualTextValues(pdf);
  expect(text).toContain('Cancelled');
  expect(text).toContain(input.number);
  expect(text).toContain(input.clientPhone!);
  expect(text).toContain('₹1,180.30');
  expect(text).toContain('₹800.00');
  expect(text).toContain('₹380.30');
  expect(pdf.toString('latin1')).not.toContain('/Subtype /Image');
  expect(text).not.toContain('Pay by UPI');
  expect(JSON.stringify(input)).toBe(original);
  const directory = process.env.INVOICE_PDF_EVIDENCE_DIR;
  if (directory) writeFileSync(join(directory, 'invoice-cancelled-en.pdf'), pdf);
});
