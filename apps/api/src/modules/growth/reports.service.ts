import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { invoiceMoney, invoiceOutstanding } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { invoicePdfCopy, invoicePdfLanguage } from '../invoices/invoice-pdf';
import { renderBusinessReportPdf } from './reports-pdf';

export type ReportKind = 'deals' | 'invoices' | 'gst' | 'agents';

const IST = 5.5 * 3600_000;
const monthOf = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 7);
const dateOf = (d: Date | null | undefined) => (d ? new Date(d.getTime() + IST).toISOString().slice(0, 10) : '');
const round = (n: number) => Math.round(n * 100) / 100;

/** Excel/Tally friendly CSV: quoted cells, BOM so Excel opens UTF-8 names correctly, formula injection neutralised. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? '' : String(v);
    if (/^[\s\u0000-\u001f\u007f-\u009f\uFEFF]*[=+\-@]/u.test(s) && typeof v === 'string') s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Broker business reports: deals, commission, invoices and GST for a date range (IST). */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Parses ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive, IST); default = this financial year so far. */
  range(from?: string, to?: string) {
    const now = new Date(Date.now() + IST);
    const fyStartYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    const calendarDate = (value: string | undefined, fallback: string) => {
      if (value === undefined) return fallback;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Date range गलत है');
      const parsed = new Date(`${value}T00:00:00Z`);
      if (!Number.isFinite(parsed.getTime()) || parsed.getUTCFullYear() < 1 || parsed.toISOString().slice(0, 10) !== value)
        throw new BadRequestException('Date range गलत है');
      return value;
    };
    const f = calendarDate(from, `${fyStartYear}-04-01`);
    const t = calendarDate(to, now.toISOString().slice(0, 10));
    const start = new Date(new Date(`${f}T00:00:00Z`).getTime() - IST);
    const end = new Date(new Date(`${t}T23:59:59.999Z`).getTime() - IST);
    if (!(start <= end)) throw new BadRequestException('Date range गलत है');
    if (end.getTime() - start.getTime() > 3 * 366 * 86_400_000) throw new BadRequestException('ज़्यादा से ज़्यादा 3 साल की report');
    return { start, end, from: f, to: t };
  }

  private async load(orgId: string, start: Date, end: Date) {
    return this.prisma.$transaction(
      async (db) => {
        const [deals, invoices, leads, visits, org] = await Promise.all([
          db.deal.findMany({
            where: { organizationId: orgId, status: 'CLOSED', closedAt: { gte: start, lte: end } },
            include: { agent: { select: { id: true, name: true } }, lead: { select: { name: true } }, listing: { select: { title: true, refNo: true } } },
            orderBy: { closedAt: 'asc' },
          }),
          db.clientInvoice.findMany({
            where: { organizationId: orgId, status: { in: ['SENT', 'PAID'] }, createdAt: { gte: start, lte: end } },
            orderBy: { createdAt: 'asc' },
          }),
          db.lead.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: start, lte: end } } }),
          db.siteVisit.count({ where: { organizationId: orgId, status: 'COMPLETED', scheduledAt: { gte: start, lte: end } } }),
          db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true, gstNumber: true, reraNumber: true } }),
        ]);
        // Normalize only the read projection. Explicit zero remains zero and no financial history is rewritten.
        return {
          deals: deals.map((deal) => ({
            ...deal,
            commissionAmount: deal.commissionAmount ?? (deal.commissionPct != null ? invoiceMoney((deal.dealValue * deal.commissionPct) / 100) : null),
          })),
          invoices,
          leads,
          visits,
          org,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async summary(orgId: string, from?: string, to?: string) {
    const r = this.range(from, to);
    return this.summarize(await this.load(orgId, r.start, r.end), r);
  }

  private summarize({ deals, invoices, leads, visits }: Awaited<ReturnType<ReportsService['load']>>, r: ReturnType<ReportsService['range']>) {
    const months = new Map<
      string,
      {
        month: string;
        deals: number;
        dealValue: number;
        commission: number;
        received: number;
        invoiced: number;
        gst: number;
        invoiceReceived: number;
        invoiceOutstanding: number;
      }
    >();
    const bucket = (m: string) => {
      if (!months.has(m))
        months.set(m, { month: m, deals: 0, dealValue: 0, commission: 0, received: 0, invoiced: 0, gst: 0, invoiceReceived: 0, invoiceOutstanding: 0 });
      return months.get(m)!;
    };
    for (const d of deals) {
      const b = bucket(monthOf(d.closedAt!));
      b.deals++;
      b.dealValue += d.dealValue;
      b.commission += d.commissionAmount ?? 0;
      b.received += d.commissionReceived;
    }
    for (const i of invoices) {
      const b = bucket(monthOf(i.createdAt));
      b.invoiced += i.total;
      b.gst += i.total - i.subtotal;
      b.invoiceReceived += i.paidAmount;
      b.invoiceOutstanding += invoiceOutstanding(i.total, i.paidAmount);
    }
    const agents = new Map<string, { id: string | null; agent: string; deals: number; commission: number }>();
    for (const d of deals) {
      const key = d.agent?.id ?? '-';
      const a = agents.get(key) ?? { id: d.agent?.id ?? null, agent: d.agent?.name ?? 'Unassigned', deals: 0, commission: 0 };
      a.deals++;
      a.commission += d.commissionAmount ?? 0;
      agents.set(key, a);
    }
    const sum = (f: (x: ReturnType<typeof bucket>) => number) => round([...months.values()].reduce((s, m) => s + f(m), 0));
    return {
      from: r.from,
      to: r.to,
      basis: { timezone: 'Asia/Kolkata', deals: 'closedAt', invoices: 'createdAt', balances: 'currentVerified' } as const,
      totals: {
        leads,
        visits,
        deals: deals.length,
        dealValue: sum((m) => m.dealValue),
        commission: sum((m) => m.commission),
        received: sum((m) => m.received),
        pending: round(sum((m) => m.commission) - sum((m) => m.received)),
        invoiced: sum((m) => m.invoiced),
        invoicesPaid: round(invoices.filter((i) => i.status === 'PAID').reduce((s, i) => s + i.total, 0)),
        invoiceReceived: sum((m) => m.invoiceReceived),
        invoiceOutstanding: sum((m) => m.invoiceOutstanding),
        gst: sum((m) => m.gst),
      },
      months: [...months.values()]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((m) => ({
          ...m,
          dealValue: round(m.dealValue),
          commission: round(m.commission),
          received: round(m.received),
          invoiced: round(m.invoiced),
          gst: round(m.gst),
          invoiceReceived: invoiceMoney(m.invoiceReceived),
          invoiceOutstanding: invoiceMoney(m.invoiceOutstanding),
        })),
      agents: [...agents.values()].sort((a, b) => b.commission - a.commission).map((a) => ({ ...a, commission: round(a.commission) })),
    };
  }

  async csv(orgId: string, kind: ReportKind, from?: string, to?: string, lang?: string): Promise<{ name: string; body: string }> {
    const t = invoicePdfCopy(invoicePdfLanguage(lang));
    const csv = (headers: string[], rows: (string | number | null | undefined)[][]) => toCsv(headers.map(t), rows);
    const r = this.range(from, to);
    const suffix = `${r.from}_to_${r.to}`;
    if (kind === 'agents' || kind === 'gst') {
      const s = await this.summary(orgId, r.from, r.to);
      if (kind === 'agents')
        return {
          name: `agents_${suffix}.csv`,
          body: csv(
            ['Agent', 'Deals', 'Commission'],
            s.agents.map((a) => [a.agent, a.deals, a.commission]),
          ),
        };
      return {
        name: `gst-summary_${suffix}.csv`,
        body: csv(
          ['Month', 'Invoiced (incl. GST)', 'Taxable value', 'GST', 'Deals', 'Commission', 'Received', 'Verified invoice receipts', 'Invoice outstanding'],
          s.months.map((m) => [
            m.month,
            m.invoiced,
            round(m.invoiced - m.gst),
            m.gst,
            m.deals,
            m.commission,
            m.received,
            m.invoiceReceived,
            m.invoiceOutstanding,
          ]),
        ),
      };
    }
    const { deals, invoices } = await this.load(orgId, r.start, r.end);
    if (kind === 'deals')
      return {
        name: `deals_${suffix}.csv`,
        body: csv(
          ['Closed on', 'Deal', 'Client', 'Property', 'Agent', 'Deal value', 'Commission %', 'Commission', 'Received', 'Pending'],
          deals.map((d) => [
            dateOf(d.closedAt),
            d.title,
            d.lead?.name,
            d.listing ? `#${d.listing.refNo} ${d.listing.title}` : '',
            d.agent?.name,
            d.dealValue,
            d.commissionPct,
            d.commissionAmount,
            d.commissionReceived,
            round((d.commissionAmount ?? 0) - d.commissionReceived),
          ]),
        ),
      };
    if (kind === 'invoices')
      return {
        name: `invoices_${suffix}.csv`,
        body: csv(
          [
            'Date',
            'Invoice no',
            'Client',
            'Phone',
            'Taxable value',
            'GST %',
            'GST',
            'Total',
            'Status',
            'Paid on',
            'Mode',
            'Reference',
            'Verified received',
            'Outstanding',
          ],
          invoices.map((i) => [
            dateOf(i.createdAt),
            i.number,
            i.clientName,
            i.clientPhone,
            i.subtotal,
            i.gstPct,
            round(i.total - i.subtotal),
            i.total,
            i.status,
            dateOf(i.paidAt),
            i.paidMode,
            i.paidRef,
            i.paidAmount,
            invoiceOutstanding(i.total, i.paidAmount),
          ]),
        ),
      };
    throw new BadRequestException('Report type गलत है');
  }

  async pdf(orgId: string, from?: string, to?: string, lang?: string) {
    const language = invoicePdfLanguage(lang);
    const r = this.range(from, to);
    const data = await this.load(orgId, r.start, r.end);
    return renderBusinessReportPdf(this.summarize(data, r), data.org, data.deals, language);
  }
}
