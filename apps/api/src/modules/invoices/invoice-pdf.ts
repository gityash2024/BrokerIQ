import PDFDocument from 'pdfkit';
import { BadRequestException } from '@nestjs/common';
import { LANGUAGE_CODES, invoiceOutstanding, type LanguageCode } from '@brokeriq/shared';
import { fontPath, type Pdf } from '../../common/pdf';

const bidi: {
  getEmbeddingLevels(text: string, base?: 'ltr' | 'rtl'): { levels: Uint8Array };
} = require('bidi-js')();
const dictionaries = new Map<string, Record<string, string>>();
export function invoicePdfLanguage(value?: string): LanguageCode {
  if (!value) return 'en';
  if (!LANGUAGE_CODES.includes(value as LanguageCode)) throw new BadRequestException('Unsupported invoice PDF language');
  return value as LanguageCode;
}
export function invoicePdfCopy(language: LanguageCode) {
  let dictionary = dictionaries.get(language);
  if (!dictionary) {
    dictionary = require(`@brokeriq/shared/dist/i18n/locales/${language}.json`) as Record<string, string>;
    dictionaries.set(language, dictionary);
  }
  return (source: string) => dictionary![source] || source;
}

/** Script boundaries preserve shaping when a factual name contains several Indian scripts. */
function script(character: string) {
  const cp = character.codePointAt(0)!;
  for (const [name, low, high] of [
    ['arabic', 0x600, 0x8ff],
    ['devanagari', 0x900, 0x97f],
    ['bengali', 0x980, 0x9ff],
    ['gurmukhi', 0xa00, 0xa7f],
    ['gujarati', 0xa80, 0xaff],
    ['odia', 0xb00, 0xb7f],
    ['tamil', 0xb80, 0xbff],
    ['telugu', 0xc00, 0xc7f],
    ['kannada', 0xc80, 0xcff],
    ['malayalam', 0xd00, 0xd7f],
  ] as const)
    if (cp >= low && cp <= high) return name;
  return /\p{Letter}/u.test(character) ? 'latin' : null;
}
const direction = (text: string) => {
  for (const char of text) {
    const found = script(char);
    if (found) return found === 'arabic' ? ('rtl' as const) : ('ltr' as const);
  }
  return 'ltr' as const;
};
type Run = { text: string; level: number; script: string | null };
/** UAX #9 orders runs; fontkit keeps each logical Arabic/Indic run intact for GSUB/GPOS shaping. */
export function invoiceVisualRuns(text: string, base = direction(text)): Run[] {
  if (!text) return [];
  const { levels } = bidi.getEmbeddingLevels(text, base);
  const runs: Run[] = [];
  let offset = 0;
  for (const char of text) {
    const level = levels[offset],
      found = script(char),
      previous = runs[runs.length - 1];
    if (previous && previous.level === level && (!found || !previous.script || previous.script === found)) {
      previous.text += char;
      previous.script ||= found;
    } else runs.push({ text: char, level, script: found });
    offset += char.length;
  }
  const odd = runs.filter((run) => run.level % 2).map((run) => run.level);
  if (odd.length)
    for (let level = Math.max(...runs.map((run) => run.level)); level >= Math.min(...odd); level--) {
      let start = 0;
      while (start < runs.length) {
        if (runs[start].level < level) {
          start++;
          continue;
        }
        let end = start + 1;
        while (end < runs.length && runs[end].level >= level) end++;
        runs.splice(start, end - start, ...runs.slice(start, end).reverse());
        start = end;
      }
    }
  return runs;
}
type InvoiceFont = { layout: (...args: any[]) => any };
const invoiceFontDirections = new WeakMap<InvoiceFont, { current?: 'ltr' | 'rtl' }>();
/** UAX #9 resolves direction per run, whereas fontkit guesses it from script. Arabic
 * digits have an even embedding level and MUST remain left-to-right. Each wrapper
 * belongs only to this invoice's font instance, and is restored between runs.
 */
export function withInvoiceRunDirection<T>(font: InvoiceFont, run: Run, render: () => T): T {
  let state = invoiceFontDirections.get(font);
  if (!state) {
    state = {};
    const original = font.layout;
    const scoped = state;
    font.layout = function (text, features, script, language, direction) {
      return original.call(this, text, features, script, language, scoped.current ?? direction);
    };
    invoiceFontDirections.set(font, state);
  }
  const previous = state.current;
  state.current = run.level % 2 ? 'rtl' : 'ltr';
  try {
    return render();
  } finally {
    state.current = previous;
  }
}
function runDirection<T>(doc: Pdf, run: Run, render: () => T) {
  const font = (doc as unknown as { _font: { font: InvoiceFont } })._font.font;
  return withInvoiceRunDirection(font, run, render);
}
function runWidth(doc: Pdf, run: Run) {
  return runDirection(doc, run, () => doc.widthOfString(run.text, { features: [] }));
}
function width(doc: Pdf, text: string) {
  return invoiceVisualRuns(text).reduce((total, run) => total + runWidth(doc, run), 0);
}
function lines(doc: Pdf, text: string, available: number) {
  const result: string[] = [];
  for (const paragraph of text.split(/\r?\n/u)) {
    let line = '';
    for (const token of paragraph.split(/(\s+)/u)) {
      if (width(doc, line + token) <= available) {
        line += token;
        continue;
      }
      if (line) {
        result.push(line);
        line = '';
      }
      if (width(doc, token) <= available) {
        line = token;
        continue;
      }
      // Grapheme clusters keep vowel marks, conjuncts and ZWJ sequences together.
      for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(token)) {
        if (line && width(doc, line + segment) > available) {
          result.push(line);
          line = '';
        }
        line += segment;
      }
    }
    result.push(line);
  }
  return result;
}
/** fontkit 2.0.4 dereferences a valid OpenType NULL mark/base anchor. Scope the
 * compatibility guard to these two invoice font instances; never patch shared prototypes.
 * A NULL anchor means this mark has no attachment at that base, so positioning is skipped.
 */
function guardInvoiceAnchors(doc: Pdf) {
  const font = (
    doc as unknown as { _font: { font: { _layoutEngine: { engine?: { GPOSProcessor?: { applyAnchor: (mark: any, base: any, index: number) => unknown } } } } } }
  )._font.font;
  const processor = font._layoutEngine.engine?.GPOSProcessor;
  if (processor) {
    const apply = processor.applyAnchor;
    processor.applyAnchor = function (mark, base, index) {
      if (!base || !mark?.markAnchor) return;
      return apply.call(this, mark, base, index);
    };
  }
}
function assertGlyphs(doc: Pdf, text: string) {
  const font = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(cp: number): boolean } } })._font.font;
  if (Array.from(text).some((char) => !/[\s\u200c\u200d]/u.test(char) && !font.hasGlyphForCodePoint(char.codePointAt(0)!)))
    throw new BadRequestException('This invoice contains characters unsupported by the bundled PDF fonts. The original text is preserved.');
}
export function invoiceText(
  doc: Pdf,
  text: string,
  options: { x?: number; y?: number; width?: number; align?: 'left' | 'right'; size?: number; bold?: boolean; color?: string } = {},
) {
  const x = options.x ?? 44,
    available = options.width ?? 507;
  doc
    .font(options.bold ? 'IB' : 'IR')
    .fontSize(options.size ?? 10)
    .fillColor(options.color ?? '#0f172a');
  assertGlyphs(doc, text);
  let y = options.y ?? doc.y;
  const height = (options.size ?? 10) * 1.6;
  for (const line of lines(doc, text, available)) {
    if (y + height > doc.page.height - 44) {
      doc.addPage();
      y = 44;
    }
    const runs = invoiceVisualRuns(line),
      lineWidth = width(doc, line);
    let cursor = x + ((options.align ?? (direction(line) === 'rtl' ? 'right' : 'left')) === 'right' ? Math.max(0, available - lineWidth) : 0);
    doc.markContent('Span', { actual: line });
    for (const run of runs) {
      const advance = runWidth(doc, run);
      // features:[] bypasses PDFKit's direction-agnostic layout cache; shaping uses this run's resolved direction.
      runDirection(doc, run, () => doc.text(run.text, cursor, y, { lineBreak: false, features: [] }));
      cursor += advance;
    }
    doc.endMarkedContent();
    y += height;
  }
  doc.x = x;
  doc.y = y;
  return y;
}
/** Reuse the existing script shaping and scoped font compatibility in platform billing PDFs. */
export function registerInvoiceFonts(doc: Pdf) {
  doc.registerFont('IR', fontPath('BrokerIQInvoice-Regular.ttf'));
  doc.registerFont('IB', fontPath('BrokerIQInvoice-Bold.ttf'));
  doc.font('IR');
  guardInvoiceAnchors(doc);
  doc.font('IB');
  guardInvoiceAnchors(doc);
  doc.font('IR');
}

export type InvoicePdfRecord = {
  number: string;
  createdAt: Date;
  dueDate: Date | null;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  items: unknown;
  gstPct: number;
  subtotal: number;
  total: number;
  paidAmount: number;
  status: string;
  paidAt: Date | null;
  notes: string | null;
  organization: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    gstNumber: string | null;
    reraNumber: string | null;
    upiId: string | null;
  };
};
export function renderInvoicePdf(inv: InvoicePdfRecord, language: LanguageCode, qr: Buffer | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44, lang: `${language}-IN` });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      doc.registerFont('IR', fontPath('BrokerIQInvoice-Regular.ttf'));
      doc.registerFont('IB', fontPath('BrokerIQInvoice-Bold.ttf'));
      doc.font('IR');
      guardInvoiceAnchors(doc);
      doc.font('IB');
      guardInvoiceAnchors(doc);
      const t = invoicePdfCopy(language),
        org = inv.organization;
      const money = (amount: number) =>
        new Intl.NumberFormat(`${language}-IN`, { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
      const date = (value: Date) => new Intl.DateTimeFormat(`${language}-IN`, { timeZone: 'Asia/Kolkata' }).format(value);
      const text = (value: string, options: Parameters<typeof invoiceText>[2] = {}) => invoiceText(doc, value, options);
      const gap = (amount = 10) => {
        doc.y += amount;
      };
      const row = (label: string, value: string, bold = false) => {
        doc.font(bold ? 'IB' : 'IR').fontSize(10);
        const needed = Math.max(lines(doc, label, 330).length, lines(doc, value, 160).length) * 16;
        if (doc.y + needed > doc.page.height - 44) doc.addPage();
        const y = doc.y;
        const labelY = text(label, { x: language === 'ur' ? 218 : 44, y, width: 330, bold, align: language === 'ur' ? 'right' : 'left' });
        const valueY = text(value, { x: language === 'ur' ? 44 : 391, y, width: 160, bold, align: language === 'ur' ? 'left' : 'right' });
        doc.y = Math.max(labelY, valueY);
        doc.x = 44;
      };
      text(org.name, { size: 20, bold: true, color: '#4F46E5' });
      for (const detail of [
        org.address,
        org.phone,
        org.email,
        org.gstNumber ? `GSTIN: ${org.gstNumber}` : null,
        org.reraNumber ? `RERA: ${org.reraNumber}` : null,
      ])
        if (detail) text(detail, { size: 9, color: '#475569' });
      gap(14);
      text(t(inv.gstPct > 0 ? 'TAX INVOICE' : 'INVOICE'), { size: 16, bold: true, align: 'right' });
      gap(6);
      if (inv.status === 'CANCELLED') {
        text(t('Cancelled'), { size: 13, bold: true, color: '#b91c1c', align: 'right' });
        gap(6);
      }
      row(t('Invoice #'), inv.number);
      row(t('Date'), date(inv.createdAt));
      if (inv.dueDate) row(t('Due'), date(inv.dueDate));
      gap(12);
      text(t('Billed to'), { bold: true });
      text(inv.clientName);
      if (inv.clientPhone) text(inv.clientPhone);
      if (inv.clientEmail) text(inv.clientEmail);
      gap(18);
      for (const item of inv.items as { description: string; amount: number }[]) row(item.description, money(item.amount));
      gap(8);
      if (inv.gstPct > 0) {
        row(t('Subtotal'), money(inv.subtotal));
        row(t('GST'), `${inv.gstPct}% · ${money(inv.total - inv.subtotal)}`);
      }
      row(t('Total'), money(inv.total), true);
      if (inv.paidAmount > 0) {
        row(t('Verified receipts'), money(inv.paidAmount));
        row(t('Outstanding'), money(invoiceOutstanding(inv.total, inv.paidAmount)), true);
      }
      gap();
      if (inv.status === 'PAID') {
        text(t('PAID'), { size: 14, bold: true, color: '#059669' });
        if (inv.paidAt) row(t('Paid on'), date(inv.paidAt));
      }
      if (inv.status === 'SENT' && qr && org.upiId) {
        if (doc.y + 190 > doc.page.height - 44) doc.addPage();
        text(t('Pay by UPI (any app):'), { bold: true });
        doc.image(qr, 44, doc.y + 4, { width: 128 });
        doc.y += 140;
        row(t('UPI ID'), org.upiId);
      }
      if (inv.notes) {
        gap();
        text(inv.notes, { size: 9, color: '#475569' });
      }
      gap(18);
      text(t('Payment goes directly to the broker. Generated with BrokerIQ.'), { size: 8, color: '#64748b' });
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}
