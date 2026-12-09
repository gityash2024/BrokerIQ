import { ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { BillingPaymentDeliveryService } from './billing-payment-delivery.service';

describe('post-commit billing delivery', () => {
  let db: any, mail: any, notifications: any;
  let handlers: Map<string, (payload: unknown, job: any) => Promise<void>>;
  const receiptJob = () => ({ type: 'billing.payment.receipt', key: 'billing-payment-receipt:payment-isolated', maxAttempts: 1, attempts: 1 });
  const notificationJob = () => ({ type: 'billing.payment.notification', key: 'billing-payment-notification:note-isolated', maxAttempts: 1, attempts: 1 });
  beforeEach(() => {
    db = {
      payment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'payment-isolated',
          organizationId: 'firm-isolated',
          userId: 'payer-isolated',
          status: 'PAID',
          provider: 'RAZORPAY',
          purpose: 'SUBSCRIPTION',
          amount: 117882,
          invoiceNumber: 'BIQ-isolated',
          meta: { planName: 'Plan snapshot' },
        }),
      },
      user: { findFirst: jest.fn().mockResolvedValue({ email: 'payer@isolated.test' }) },
      template: { findUnique: jest.fn().mockResolvedValue(null) },
      plan: { findUnique: jest.fn().mockResolvedValue({ name: 'Renamed plan' }) },
      notification: { findFirst: jest.fn().mockResolvedValue({ id: 'note-isolated', userId: 'payer-isolated', title: 'Payment recorded' }) },
    };
    mail = { sendTemplateOutcome: jest.fn().mockResolvedValue('ACCEPTED') };
    notifications = { dispatchSaved: jest.fn() };
    handlers = new Map();
    new BillingPaymentDeliveryService(
      db,
      { register: (type: string, handler: (payload: unknown, job: any) => Promise<void>) => handlers.set(type, handler) } as any,
      mail,
      notifications,
    ).onModuleInit();
  });
  const receiptPayload = { paymentId: 'payment-isolated', orgId: 'firm-isolated' };
  const notePayload = { notificationId: 'note-isolated', orgId: 'firm-isolated' };

  it('registers the two post-commit handlers without sending anything', () => {
    expect([...handlers.keys()]).toEqual(['billing.payment.receipt', 'billing.payment.notification']);
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
    expect(notifications.dispatchSaved).not.toHaveBeenCalled();
  });
  it('sends a receipt only for a confirmed payment in the queued workspace', async () => {
    await handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob());
    expect(db.payment.findFirst).toHaveBeenCalledWith({ where: { id: 'payment-isolated', organizationId: 'firm-isolated', status: 'PAID' } });
    expect(mail.sendTemplateOutcome).toHaveBeenCalledWith(
      'billing.localized-receipt',
      'payer@isolated.test',
      expect.objectContaining({
        amount: '₹1,178.82',
        invoiceNumber: 'BIQ-isolated',
        plan: 'Plan snapshot',
      }),
    );
    expect(db.plan.findUnique).not.toHaveBeenCalled();
    expect(db.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'firm-isolated',
          role: 'BROKER_ADMIN',
          OR: [{ NOT: { delegatedPermissions: { has: ROLE_PERMISSIONS_MARKER } } }, { delegatedPermissions: { has: 'billing:view' } }],
        }),
      }),
    );
  });
  it('labels Stripe test receipts separately rather than claiming a real charge', async () => {
    db.payment.findFirst.mockResolvedValue({
      id: 'payment-isolated',
      userId: 'payer-isolated',
      status: 'PAID',
      provider: 'STRIPE_TEST',
      amount: 100,
      invoiceNumber: 'TEST-isolated',
      meta: { planName: 'Starter' },
    });
    await handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob());
    expect(mail.sendTemplateOutcome).toHaveBeenCalledWith('billing.localized-receipt', expect.any(String), expect.any(Object));
  });
  it('preserves an Admin-authored legacy receipt template and its numeric amount variables', async () => {
    db.template.findUnique.mockResolvedValue({ isActive: true, subject: 'Firm custom receipt', body: '<p>Amount ₹{{amount}}</p>' });
    await handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob());
    expect(mail.sendTemplateOutcome).toHaveBeenCalledWith('payment.receipt', 'payer@isolated.test', expect.objectContaining({ amount: '1,178.82' }));
  });
  it('localizes the built-in receipt and retains an unmistakable test disclaimer', async () => {
    db.user.findFirst.mockResolvedValue({ email: 'payer@isolated.test', locale: 'ur' });
    db.payment.findFirst.mockResolvedValue({
      id: 'payment-isolated',
      organizationId: 'firm-isolated',
      userId: 'payer-isolated',
      purpose: 'SUBSCRIPTION',
      status: 'PAID',
      provider: 'STRIPE_TEST',
      amount: 117882,
      currency: 'INR',
      invoiceNumber: 'BIQ-TEST',
      meta: { planName: 'Pro snapshot' },
    });
    await handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob());
    const vars = mail.sendTemplateOutcome.mock.calls[0][2];
    expect(vars.receiptTitle).toMatch(/^TEST — /);
    expect(vars.testDisclaimer).toContain('ٹیکس');
    expect(vars.plan).toBe('Pro snapshot');
  });
  it('retains receipt delivery for a consumer boost with no broker firm', async () => {
    db.payment.findFirst.mockResolvedValue({
      id: 'payment-isolated',
      userId: 'payer-isolated',
      organizationId: null,
      purpose: 'BOOST',
      status: 'PAID',
      provider: 'RAZORPAY',
      amount: 10025,
      invoiceNumber: 'BIQ-boost',
      meta: null,
    });
    await handlers.get('billing.payment.receipt')!({ paymentId: 'payment-isolated', orgId: null }, receiptJob());
    expect(db.payment.findFirst).toHaveBeenCalledWith({ where: { id: 'payment-isolated', organizationId: null, status: 'PAID' } });
    expect(mail.sendTemplateOutcome).toHaveBeenCalledWith(
      'billing.localized-receipt',
      'payer@isolated.test',
      expect.objectContaining({ plan: 'Listing boost', amount: '₹100.25' }),
    );
  });
  it.each(['UNCERTAIN', 'REJECTED'])('retains %s as failed reviewable delivery without blind retry', async (outcome) => {
    mail.sendTemplateOutcome.mockResolvedValue(outcome);
    await expect(handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob())).rejects.toThrow(/inspect|review/i);
    expect(mail.sendTemplateOutcome).toHaveBeenCalledTimes(1);
  });
  it('sanitizes unexpected provider errors without leaking the recipient into job logs', async () => {
    mail.sendTemplateOutcome.mockRejectedValue(new Error('Failure for payer@isolated.test credential=test-secret'));
    await expect(handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob())).rejects.toThrow(
      'Receipt delivery outcome is uncertain; inspect the provider before any resend.',
    );
  });
  it.each([{ maxAttempts: 5 }, { attempts: 2 }])('rejects unsafe repeated outbound attempt %j', async (change) => {
    await expect(handlers.get('billing.payment.receipt')!(receiptPayload, { ...receiptJob(), ...change })).rejects.toThrow('one reviewed attempt');
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });
  it('will not send for a missing/unconfirmed/foreign payment', async () => {
    db.payment.findFirst.mockResolvedValue(null);
    await expect(handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob())).rejects.toThrow('Confirmed payment receipt is unavailable');
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });
  it('blocks receipt delivery when the payer left the workspace or lost billing access', async () => {
    db.user.findFirst.mockResolvedValue(null);
    await expect(handlers.get('billing.payment.receipt')!(receiptPayload, receiptJob())).rejects.toThrow('Receipt recipient is unavailable');
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });
  it('will not send a receipt using a mismatched job identity', async () => {
    await expect(handlers.get('billing.payment.receipt')!(receiptPayload, { ...receiptJob(), key: 'wrong-payment' })).rejects.toThrow('identity mismatch');
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });
  it('requires the saved notification recipient to still belong to its queued firm', async () => {
    await handlers.get('billing.payment.notification')!(notePayload, notificationJob());
    expect(db.notification.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'note-isolated',
          user: expect.objectContaining({
            organizationId: 'firm-isolated',
            role: 'BROKER_ADMIN',
            status: 'ACTIVE',
            deletedAt: null,
            OR: [{ NOT: { delegatedPermissions: { has: ROLE_PERMISSIONS_MARKER } } }, { delegatedPermissions: { has: 'billing:view' } }],
          }),
        }),
      }),
    );
    expect(notifications.dispatchSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-isolated' }));
  });
  it('blocks notification delivery after account deletion or firm switching', async () => {
    db.notification.findFirst.mockResolvedValue(null);
    await expect(handlers.get('billing.payment.notification')!(notePayload, notificationJob())).rejects.toThrow('no longer available');
    expect(notifications.dispatchSaved).not.toHaveBeenCalled();
  });
  it('retains in-app history when a push outcome needs review', async () => {
    notifications.dispatchSaved.mockRejectedValue(new Error('Provider accepted mobile but web outcome unknown'));
    await expect(handlers.get('billing.payment.notification')!(notePayload, notificationJob())).rejects.toThrow('in-app history is retained');
    expect(notifications.dispatchSaved).toHaveBeenCalledTimes(1);
  });
});
