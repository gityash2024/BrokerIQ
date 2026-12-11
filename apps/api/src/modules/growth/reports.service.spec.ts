import { BadRequestException } from '@nestjs/common';
import { ReportsService, toCsv } from './reports.service';
import { LANGUAGE_CODES } from '@brokeriq/shared';
import { invoicePdfCopy } from '../invoices/invoice-pdf';
import * as reportPdf from './reports-pdf';

function fixture() {
  const deal = {
    id: 'd',
    closedAt: new Date('2026-12-05T12:00:00Z'),
    dealValue: 60000,
    commissionAmount: 30000,
    commissionReceived: 10000,
    agent: { id: 'a', name: 'Agent' },
  };
  const invoice = (status: string, total: number, paidAmount: number, createdAt = '2026-12-05T12:00:00Z') => ({
    status,
    total,
    paidAmount,
    subtotal: total / 1.18,
    createdAt: new Date(createdAt),
  });
  const db = {
    deal: { findMany: jest.fn().mockResolvedValue([deal]) },
    clientInvoice: { findMany: jest.fn().mockResolvedValue([invoice('SENT', 1180, 250.5), invoice('PAID', 590, 590, '2026-11-30T19:00:00Z')]) },
    lead: { count: jest.fn().mockResolvedValue(2) },
    siteVisit: { count: jest.fn().mockResolvedValue(1) },
    organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'Firm' }) },
  };
  return { db, service: new ReportsService({ ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db) } as any) };
}

describe('Reports date and accounting basis', () => {
  it.each(['bad', '', '2026-2-01', '2026-02-29', '2026-04-31', '2026-13-01', '0000-01-01', '2026-12-01T00:00:00Z'])(
    'rejects an invalid calendar input %s instead of falling back or normalizing it',
    (value) => expect(() => fixture().service.range(value, '2026-12-31')).toThrow(BadRequestException),
  );
  it('keeps leap day and exact inclusive IST day boundaries', () => {
    const r = fixture().service.range('2024-02-29', '2024-02-29');
    expect(r.start.toISOString()).toBe('2024-02-28T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2024-02-29T18:29:59.999Z');
  });
  it('rejects reversed and over-three-year windows', () => {
    const { service } = fixture();
    expect(() => service.range('2026-12-31', '2026-12-01')).toThrow(BadRequestException);
    expect(() => service.range('2020-01-01', '2026-12-01')).toThrow(BadRequestException);
  });
  it('counts verified partial receipts without changing historic paid-invoice and commission fields', async () => {
    const { service, db } = fixture();
    const s = await service.summary('org-1', '2026-12-01', '2026-12-31');
    expect(s.totals).toMatchObject({
      commission: 30000,
      received: 10000,
      pending: 20000,
      invoiced: 1770,
      invoicesPaid: 590,
      invoiceReceived: 840.5,
      invoiceOutstanding: 929.5,
    });
    expect(s.months).toHaveLength(1); // Nov 30 UTC is Dec 1 IST.
    expect(s.months[0]).toMatchObject({ month: '2026-12', invoiced: 1770, invoiceReceived: 840.5, invoiceOutstanding: 929.5 });
    expect(s.basis).toEqual({ timezone: 'Asia/Kolkata', deals: 'closedAt', invoices: 'createdAt', balances: 'currentVerified' });
    expect(db.clientInvoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1', status: { in: ['SENT', 'PAID'] } }) }),
    );
  });
  it('keeps the invoice export old columns and adds verified receipts/outstanding at the end', async () => {
    const { service } = fixture();
    const report = await service.csv('org-1', 'invoices', '2026-12-01', '2026-12-31');
    expect(report.body.split('\r\n')[0]).toContain('Paid on,Mode,Reference,Verified received,Outstanding');
    expect(report.body).toContain('250.5,929.5');
  });
});

it('uses percentage-only legacy commission with payment-ledger rounding, preserving explicit zero across summary, CSV and PDF', async () => {
  const { service, db } = fixture();
  const base = { closedAt: new Date('2026-12-05T12:00:00Z'), commissionReceived: 0, agent: { id: 'a', name: 'Agent' }, lead: null, listing: null };
  const rows = [
    { ...base, id: 'legacy', title: 'Legacy percent', dealValue: 1000.24, commissionPct: 2.5, commissionAmount: null },
    { ...base, id: 'zero', title: 'Explicit zero', dealValue: 1000, commissionPct: 2.5, commissionAmount: 0 },
    { ...base, id: 'absent', title: 'No commission', dealValue: 200, commissionPct: null, commissionAmount: null },
  ];
  db.deal.findMany.mockResolvedValue(rows);
  const summary = await service.summary('org-1', '2026-12-01', '2026-12-31');
  expect(summary.totals).toMatchObject({ deals: 3, commission: 25.01, received: 0, pending: 25.01 });
  expect(summary.months[0].commission).toBe(25.01);
  expect(summary.agents[0].commission).toBe(25.01);
  const csv = await service.csv('org-1', 'deals', '2026-12-01', '2026-12-31');
  expect(csv.body).toContain('1000.24,2.5,25.01,0,25.01');
  expect(csv.body).toContain('1000,2.5,0,0,0');
  const render = jest.spyOn(reportPdf, 'renderBusinessReportPdf').mockResolvedValue(Buffer.from('%PDF-verified'));
  try {
    await service.pdf('org-1', '2026-12-01', '2026-12-31', 'en');
    expect(render.mock.calls[0][0].totals.commission).toBe(25.01);
    expect(render.mock.calls[0][2].map((deal) => deal.commissionAmount)).toEqual([25.01, 0, null]);
    expect(rows.map((deal) => deal.commissionAmount)).toEqual([null, 0, null]);
  } finally {
    render.mockRestore();
  }
});

describe('Reports CSV', () => {
  it.each(LANGUAGE_CODES)('localizes %s headers while retaining numeric and date values', async (language) => {
    const { service } = fixture();
    const report = await service.csv('org-1', 'invoices', '2026-12-01', '2026-12-31', language);
    expect(report.body.split('\r\n')[0]).toContain(invoicePdfCopy(language)('Invoice no'));
    expect(report.body).toContain('2026-12-05');
    expect(report.body).toContain('250.5,929.5');
    expect(report.name).toBe('invoices_2026-12-01_to_2026-12-31.csv');
  });
  it('rejects an unsupported export language before accessing records', async () => {
    const { service, db } = fixture();
    await expect(service.csv('org-1', 'invoices', undefined, undefined, 'ja')).rejects.toBeInstanceOf(BadRequestException);
    expect(db.clientInvoice.findMany).not.toHaveBeenCalled();
    await expect(service.pdf('org-1', undefined, undefined, 'ja')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('neutralizes formula prefixes after whitespace or control characters without altering numeric values', () => {
    const csv = toCsv(
      ['Text', 'Amount'],
      [
        [' \t=HYPERLINK("https://example.invalid")', -2],
        ['\r@SUM(1)', 3],
        ['\u0000+1', 4],
      ],
    );
    expect(csv).toContain("' \t=HYPERLINK");
    expect(csv).toContain("'\r@SUM(1)");
    expect(csv).toContain("'\u0000+1");
    expect(csv).toContain(',-2\r\n');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });
  it('quotes carriage returns, linefeeds, commas and embedded quotes', () => {
    expect(toCsv(['Value'], [['one\rtwo'], ['one\ntwo'], ['a,b'], ['a"b']])).toBe('\ufeffValue\r\n"one\rtwo"\r\n"one\ntwo"\r\n"a,b"\r\n"a""b"\r\n');
  });
});
