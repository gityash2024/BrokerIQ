import { type LanguageCode } from '@brokeriq/shared';
import { renderPdf, type Pdf } from '../../common/pdf';
import { invoicePdfCopy, invoiceText, invoiceVisualRuns, registerInvoiceFonts, withInvoiceRunDirection } from '../invoices/invoice-pdf';

export type ReportPdfSummary = {
  from: string;
  to: string;
  totals: {
    leads: number;
    visits: number;
    deals: number;
    dealValue: number;
    commission: number;
    received: number;
    pending: number;
    invoiced: number;
    gst: number;
    invoiceReceived: number;
    invoiceOutstanding: number;
    invoicesPaid: number;
  };
  months: {
    month: string;
    deals: number;
    dealValue: number;
    commission: number;
    received: number;
    invoiced: number;
    gst: number;
    invoiceReceived: number;
    invoiceOutstanding: number;
  }[];
  agents: { agent: string; deals: number; commission: number }[];
};
export type ReportPdfDeal = {
  title: string;
  closedAt: Date | null;
  dealValue: number;
  commissionAmount: number | null;
  commissionReceived: number;
  lead: { name: string } | null;
  agent: { name: string } | null;
};

/** Measure the same shaped script runs as invoiceText so rows paginate before any cell is drawn. */
function wrappedLines(doc: Pdf, text: string, available: number, bold: boolean, size: number) {
  doc.font(bold ? 'IB' : 'IR').fontSize(size);
  const font = (doc as unknown as { _font: { font: Parameters<typeof withInvoiceRunDirection>[0] } })._font.font;
  const width = (value: string) =>
    invoiceVisualRuns(value).reduce((sum, run) => sum + withInvoiceRunDirection(font, run, () => doc.widthOfString(run.text, { features: [] })), 0);
  const output: string[] = [];
  for (const paragraph of text.split(/\r?\n/u)) {
    let line = '';
    for (const token of paragraph.split(/(\s+)/u)) {
      if (width(line + token) <= available) {
        line += token;
        continue;
      }
      if (line) {
        output.push(line);
        line = '';
      }
      if (width(token) <= available) {
        line = token;
        continue;
      }
      for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(token)) {
        if (line && width(line + segment) > available) {
          output.push(line);
          line = '';
        }
        line += segment;
      }
    }
    output.push(line);
  }
  return output;
}

/** Reports use the existing 13-script invoice font/shaping pipeline without stripping factual names. */
export function renderBusinessReportPdf(
  summary: ReportPdfSummary,
  org: { name: string; gstNumber: string | null; reraNumber: string | null },
  deals: ReportPdfDeal[],
  language: LanguageCode,
) {
  return renderPdf(
    (doc) => {
      registerInvoiceFonts(doc);
      const t = invoicePdfCopy(language),
        left = 44,
        width = doc.page.width - 88,
        bottom = () => doc.page.height - 82;
      const text = (value: string, options: Parameters<typeof invoiceText>[2] = {}) => invoiceText(doc, value, { width, ...options });
      const money = (value: number | null) =>
        value == null
          ? '-'
          : new Intl.NumberFormat(`${language}-IN`, { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
      const number = (value: number) => new Intl.NumberFormat(`${language}-IN`).format(value);
      const date = (value: Date) => new Intl.DateTimeFormat(`${language}-IN`, { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(value);
      const newPage = () => {
        doc.addPage();
        text(`BrokerIQ | ${t('Business report')}`, { y: 30, size: 8, color: '#64748b' });
        doc
          .moveTo(left, 52)
          .lineTo(left + width, 52)
          .strokeColor('#ddd6fe')
          .stroke();
        doc.y = 66;
      };
      const heading = (label: string, reserve = 65) => {
        if (doc.y + reserve > bottom()) newPage();
        doc.y += 12;
        text(label, { bold: true, size: 11, color: '#4f2998' });
        doc.y += 5;
      };
      const table = (headers: string[], rows: string[][], weights = headers.map(() => 1)) => {
        if (language === 'ur') {
          headers = [...headers].reverse();
          rows = rows.map((row) => [...row].reverse());
          weights = [...weights].reverse();
        }
        const cols = weights.map((w) => (w / weights.reduce((a, b) => a + b, 0)) * width),
          size = 9,
          lineHeight = size * 1.6,
          padding = 7;
        const prepare = (cells: string[], bold: boolean) => cells.map((value, i) => wrappedLines(doc, value || '-', cols[i] - padding * 2, bold, size));
        const height = (lines: string[][]) => Math.max(1, ...lines.map((cell) => cell.length)) * lineHeight + padding * 2;
        const header = prepare(headers, true),
          headerHeight = height(header);
        const draw = (lines: string[][], bold: boolean, shade: boolean) => {
          const y = doc.y,
            h = height(lines);
          if (shade) doc.rect(left, y, width, h).fill(bold ? '#ede9fe' : '#f8fafc');
          let x = left;
          for (let i = 0; i < lines.length; i++) {
            text(lines[i].join('\n'), {
              x: x + padding,
              y: y + padding,
              width: cols[i] - padding * 2,
              size,
              bold,
              align: language === 'ur' ? 'right' : 'left',
            });
            x += cols[i];
          }
          doc
            .moveTo(left, y + h)
            .lineTo(left + width, y + h)
            .strokeColor('#e2e8f0')
            .lineWidth(0.5)
            .stroke();
          doc.y = y + h;
        };
        if (doc.y + headerHeight + lineHeight + padding * 2 > bottom()) newPage();
        draw(header, true, true);
        rows.forEach((row, index) => {
          const cells = prepare(row, false),
            max = Math.max(...cells.map((cell) => cell.length));
          let offset = 0;
          while (offset < max) {
            let available = Math.floor((bottom() - doc.y - padding * 2) / lineHeight);
            if (available < 1 || (height(cells) <= bottom() - 66 - headerHeight && doc.y + height(cells) > bottom() && offset === 0)) {
              newPage();
              draw(header, true, true);
              available = Math.floor((bottom() - doc.y - padding * 2) / lineHeight);
            }
            const count = Math.min(available, max - offset);
            draw(
              cells.map((cell) => cell.slice(offset, offset + count)),
              false,
              index % 2 === 1,
            );
            offset += count;
            if (offset < max) {
              newPage();
              draw(header, true, true);
            }
          }
        });
        doc.y += 5;
      };
      text(org.name || t('Business report'), { y: 42, bold: true, size: 18, color: '#4f2998' });
      text(t('Business report'), { bold: true, size: 13 });
      text(`${date(new Date(`${summary.from}T12:00:00Z`))} - ${date(new Date(`${summary.to}T12:00:00Z`))} | IST`, { size: 9, color: '#475569' });
      const registration = [org.gstNumber ? `GSTIN ${org.gstNumber}` : '', org.reraNumber ? `RERA ${org.reraNumber}` : ''].filter(Boolean).join(' | ');
      if (registration) text(registration, { size: 8, color: '#475569' });
      doc.y += 9;
      text(t('IST · Deals by close date, invoices by creation date. Balances reflect verified payments as of now.'), { size: 8, color: '#475569' });
      heading(t('Summary'));
      const totals = summary.totals;
      table(
        [t('Metric'), t('Amount')],
        [
          [t('New leads'), number(totals.leads)],
          [t('Visits done'), number(totals.visits)],
          [t('Deals closed'), number(totals.deals)],
          [t('Deal value'), money(totals.dealValue)],
          [t('Commission'), money(totals.commission)],
          [t('Commission received'), money(totals.received)],
          [t('Commission pending'), money(totals.pending)],
          [t('Invoiced'), money(totals.invoiced)],
          [t('GST'), money(totals.gst)],
          [t('Verified receipts'), money(totals.invoiceReceived)],
          [t('Invoice outstanding'), money(totals.invoiceOutstanding)],
          [t('Fully paid invoices'), money(totals.invoicesPaid)],
        ],
        [3, 2],
      );
      heading(t('Monthly report'), 110);
      for (const month of summary.months) {
        heading(
          new Intl.DateTimeFormat(`${language}-IN`, { timeZone: 'Asia/Kolkata', month: 'long', year: 'numeric' }).format(
            new Date(`${month.month}-01T12:00:00Z`),
          ),
          120,
        );
        table(
          [t('Metric'), t('Amount'), t('Metric'), t('Amount')],
          [
            [t('Deals'), number(month.deals), t('Deal value'), money(month.dealValue)],
            [t('Commission'), money(month.commission), t('Commission received'), money(month.received)],
            [t('Invoiced'), money(month.invoiced), t('GST'), money(month.gst)],
            [t('Verified receipts'), money(month.invoiceReceived), t('Invoice outstanding'), money(month.invoiceOutstanding)],
          ],
          [3, 2, 3, 2],
        );
      }
      if (!summary.months.length) text(t('No closed deals or invoices in this period'), { size: 9, color: '#64748b' });
      if (summary.agents.length) {
        heading(t('Agent performance'));
        table(
          [t('Agent'), t('Deals'), t('Commission')],
          summary.agents.map((agent) => [agent.agent, number(agent.deals), money(agent.commission)]),
          [3, 1, 2],
        );
      }
      if (deals.length) {
        heading(t('Closed deals'));
        table(
          [t('Deal'), t('Details')],
          deals.map((deal) => [
            [deal.closedAt ? date(deal.closedAt) : '-', deal.title].join('\n'),
            [
              `${t('Client')}: ${deal.lead?.name ?? '-'}`,
              `${t('Agent')}: ${deal.agent?.name ?? '-'}`,
              `${t('Deal value')}: ${money(deal.dealValue)}`,
              `${t('Commission')}: ${money(deal.commissionAmount)}`,
              `${t('Commission received')}: ${money(deal.commissionReceived)}`,
            ].join('\n'),
          ]),
          [2, 3],
        );
      }
      if (doc.y + 65 > bottom()) newPage();
      doc.y += 12;
      text(t('Figures come from BrokerIQ records. Reconcile with your accountant before filing.'), { size: 8, color: '#64748b' });
      const pages = doc.bufferedPageRange();
      for (let i = pages.start; i < pages.start + pages.count; i++) {
        doc.switchToPage(i);
        text(`${t('Page')} ${number(i + 1)} / ${number(pages.count)}`, {
          y: doc.page.height - 62,
          size: 8,
          color: '#64748b',
          align: language === 'ur' ? 'right' : 'left',
        });
      }
    },
    { lang: `${language}-IN` },
  );
}

export function renderOperationalReportPdf(
  report: {
    firm: { name: string };
    title: string;
    basis: string;
    headers: string[];
    rows: (string | number)[][];
    footer: (string | number)[];
    moneyColumns: number[];
  },
  range: { from: string; to: string },
  language: LanguageCode,
) {
  return renderPdf(
    (doc) => {
      registerInvoiceFonts(doc);
      const copy = invoicePdfCopy(language);
      const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const rtl = language === 'ur';
      const number = new Intl.NumberFormat(language + '-IN');
      const money = new Intl.NumberFormat(language + '-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const dates = new Intl.DateTimeFormat(language + '-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
      const title = copy(report.title);
      invoiceText(doc, report.firm.name, { width, y: 42, bold: true, size: 18, color: '#4f2998' });
      invoiceText(doc, title, { width, bold: true, size: 13 });
      invoiceText(doc, dates.format(new Date(range.from + 'T12:00:00Z')) + ' – ' + dates.format(new Date(range.to + 'T12:00:00Z')) + ' · IST', {
        width,
        size: 9,
      });
      invoiceText(doc, copy(report.basis), { width, size: 8, color: '#475569' });
      doc.y += 9;
      const column = width / report.headers.length;
      const draw = (raw: string[], bold: boolean) => {
        const cells = (rtl ? [...raw].reverse() : raw).map((value) => wrappedLines(doc, value, column - 12, bold, 8));
        const y = doc.y;
        const height = Math.max(1, ...cells.map((cell) => cell.length)) * 13 + 12;
        if (bold) doc.rect(doc.page.margins.left, y, width, height).fill('#ede9fe');
        cells.forEach((cell, index) =>
          invoiceText(doc, cell.join('\n'), {
            x: doc.page.margins.left + index * column + 6,
            y: y + 6,
            width: column - 12,
            size: 8,
            bold,
            align: rtl ? 'right' : 'left',
          }),
        );
        doc.y = y + height;
      };
      const headers = report.headers.map(copy);
      draw(headers, true);
      const display = (value: string | number, index: number) =>
        typeof value === 'number' ? (report.moneyColumns.includes(index) ? money : number).format(value) : copy(value.replace(/_/g, ' '));
      for (const row of [...report.rows, report.footer]) {
        if (doc.y + 52 > doc.page.height - doc.page.margins.bottom) {
          doc.addPage();
          invoiceText(doc, title, { width, bold: true, size: 11 });
          draw(headers, true);
        }
        draw(row.map(display), row === report.footer);
      }
    },
    { lang: language + '-IN' },
  );
}
