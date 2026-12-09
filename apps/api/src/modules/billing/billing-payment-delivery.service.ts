import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Job, Prisma } from '@prisma/client';
import { ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { z } from 'zod';
import { DEFAULT_TEMPLATES } from '../../core/mail/default-templates';
import { invoicePdfCopy, invoicePdfLanguage } from '../invoices/invoice-pdf';
import { JobsService } from '../../core/jobs/jobs.service';
import { MailService } from '../../core/mail/mail.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';

const receiptPayload = z.object({ paymentId: z.string().min(1).max(200), orgId: z.string().min(1).max(200).nullable() });
const notificationPayload = z.object({ notificationId: z.string().min(1).max(200), orgId: z.string().min(1).max(200) });

/** The settlement transaction stores these jobs; providers are contacted only after commit. */
@Injectable()
export class BillingPaymentDeliveryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.jobs.register('billing.payment.receipt', (payload, job) => this.receipt(payload, job));
    this.jobs.register('billing.payment.notification', (payload, job) => this.notification(payload, job));
  }

  private singleAttempt(job: Job, type: string) {
    if (job.type !== type || job.maxAttempts !== 1 || job.attempts !== 1)
      throw new Error('Billing delivery requires one reviewed attempt; inspect prior provider status before retrying.');
  }

  private billingRecipient(orgId: string): Prisma.UserWhereInput {
    return {
      organizationId: orgId,
      role: 'BROKER_ADMIN',
      OR: [{ NOT: { delegatedPermissions: { has: ROLE_PERMISSIONS_MARKER } } }, { delegatedPermissions: { has: 'billing:view' } }],
    };
  }

  private async receipt(value: unknown, job: Job) {
    this.singleAttempt(job, 'billing.payment.receipt');
    const parsed = receiptPayload.safeParse(value);
    if (!parsed.success) throw new Error('Invalid billing receipt payload.');
    const { paymentId, orgId } = parsed.data;
    if (job.key !== `billing-payment-receipt:${paymentId}`) throw new Error('Billing receipt identity mismatch.');
    const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, organizationId: orgId, status: 'PAID' } });
    if (!payment?.userId || !payment.invoiceNumber) throw new Error('Confirmed payment receipt is unavailable; review billing history.');
    if (payment.purpose === 'SUBSCRIPTION' && !orgId) throw new Error('Subscription workspace is unavailable; review billing history.');
    const user = await this.prisma.user.findFirst({
      where: {
        id: payment.userId,
        status: 'ACTIVE',
        deletedAt: null,
        ...(orgId ? { organizationId: orgId } : {}),
        ...(payment.purpose === 'SUBSCRIPTION' ? this.billingRecipient(orgId!) : {}),
      },
      select: { email: true, locale: true },
    });
    if (!user?.email) throw new Error('Receipt recipient is unavailable; review billing history.');
    const meta = (payment.meta ?? {}) as Record<string, unknown>;
    const plan = !meta.planName && payment.planId ? await this.prisma.plan.findUnique({ where: { id: payment.planId }, select: { name: true } }) : null;
    const locale = invoicePdfLanguage(user.locale ?? 'en'),
      t = invoicePdfCopy(locale);
    const oldKey = payment.provider === 'STRIPE_TEST' ? 'billing.test-payment.receipt' : 'payment.receipt';
    const custom = await this.prisma.template.findUnique({ where: { key: oldKey } });
    const original = DEFAULT_TEMPLATES.find((template) => template.key === oldKey);
    // Keep an explicitly edited Admin template; localize the unchanged built-in receipt.
    const key =
      payment.provider !== 'STRIPE_TEST' && custom?.isActive && (custom.body !== original?.body || custom.subject !== original?.subject)
        ? oldKey
        : 'billing.localized-receipt';
    const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    let outcome: 'ACCEPTED' | 'REJECTED' | 'UNCERTAIN';
    try {
      outcome = await this.mail.sendTemplateOutcome(key, user.email, {
        amount: new Intl.NumberFormat(`${locale}-IN`, {
          ...(key === 'billing.localized-receipt' ? { style: 'currency', currency: payment.currency ?? 'INR' } : {}),
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(payment.amount / 100),
        invoiceNumber: escape(payment.invoiceNumber),
        plan: escape(typeof meta.planName === 'string' ? meta.planName : (plan?.name ?? t(payment.purpose === 'BOOST' ? 'Listing boost' : 'Subscription'))),
        receiptTitle: escape(payment.provider === 'STRIPE_TEST' ? `TEST — ${t('Stripe test')}` : t('Payment confirmed')),
        testDisclaimer: payment.provider === 'STRIPE_TEST' ? escape(t('No real charge. Not a tax invoice.')) : '',
        amountLabel: t('Amount'),
        invoiceLabel: t('Invoice'),
        planLabel: t('Plan'),
      });
    } catch {
      throw new Error('Receipt delivery outcome is uncertain; inspect the provider before any resend.');
    }
    if (outcome === 'UNCERTAIN') throw new Error('Receipt delivery outcome is uncertain; inspect the provider before any resend.');
    if (outcome !== 'ACCEPTED') throw new Error('Receipt was not accepted by the provider; review configuration and delivery before resending.');
  }

  private async notification(value: unknown, job: Job) {
    this.singleAttempt(job, 'billing.payment.notification');
    const parsed = notificationPayload.safeParse(value);
    if (!parsed.success) throw new Error('Invalid billing notification payload.');
    const { notificationId, orgId } = parsed.data;
    if (job.key !== `billing-payment-notification:${notificationId}`) throw new Error('Billing notification identity mismatch.');
    const note = await this.prisma.notification.findFirst({
      where: { id: notificationId, user: { ...this.billingRecipient(orgId), status: 'ACTIVE', deletedAt: null } },
    });
    if (!note) throw new Error('Billing notification recipient is no longer available in this workspace.');
    try {
      await this.notifications.dispatchSaved(note);
    } catch {
      throw new Error('Billing notification was not fully accepted; in-app history is retained. Inspect delivery before retrying.');
    }
  }
}
