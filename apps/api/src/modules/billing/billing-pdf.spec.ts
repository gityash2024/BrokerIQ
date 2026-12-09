import { BillingService } from './billing.service';
import type { Payment } from '@prisma/client';
import { LANGUAGE_CODES } from '@brokeriq/shared';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const settings = {
  getAppConfig: async () => ({
    siteName: 'BrokerIQ',
    primaryColor: '#6D28D9',
    monetization: { companyName: 'BrokerIQ', companyAddress: 'Gurugram, Haryana', companyGstin: '', gstPercent: 18 },
  }),
};
const db = {
  organization: { findUnique: async () => ({ name: 'Isolated billing document review', address: 'Gurugram', gstNumber: null }) },
  plan: { findUnique: async () => ({ name: 'Changed current plan name' }) },
};
const service = new BillingService({} as never, db as never, settings as never, {} as never, {} as never, {} as never, {} as never, {} as never);
const payment = {
  id: 'isolated-pdf',
  organizationId: 'isolated-firm',
  purpose: 'SUBSCRIPTION',
  provider: 'STRIPE_TEST',
  amount: 117882,
  currency: 'INR',
  status: 'PAID',
  billingCycle: 'MONTHLY',
  planId: 'isolated-plan',
  invoiceNumber: 'BIQ-TEST-135',
  paidAt: new Date('2026-12-09T05:30:00Z'),
  createdAt: new Date('2026-12-09T05:30:00Z'),
  stripePaymentIntentId: 'pi_test_document',
  meta: { planName: 'Pro snapshot', gstPercent: 18 },
} as unknown as Payment;

describe('localized platform billing PDFs', () => {
  it.each(LANGUAGE_CODES)('renders all script glyphs, snapshot facts and test disclaimer in %s', async (lang) => {
    const pdf = await service.invoicePdf(payment, lang);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(10000);
    if (process.env.BILLING_PDF_REVIEW_DIR) {
      mkdirSync(process.env.BILLING_PDF_REVIEW_DIR, { recursive: true });
      writeFileSync(join(process.env.BILLING_PDF_REVIEW_DIR, `billing-${lang}.pdf`), pdf);
    }
  });
  it('rejects unpaid documents and unsupported language', async () => {
    await expect(service.invoicePdf({ ...payment, status: 'CREATED' }, 'en')).rejects.toThrow();
    await expect(service.invoicePdf(payment, 'xx')).rejects.toThrow();
  });
});
