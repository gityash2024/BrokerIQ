import { JobDeferred } from '../../core/jobs/jobs.service';
import { BillingRemindersService } from './billing-reminders.service';

function harness() {
  const mail = { isConfigured: jest.fn().mockResolvedValue(true), sendTemplateOutcome: jest.fn().mockResolvedValue('ACCEPTED') };
  const notifications = { dispatchSaved: jest.fn().mockResolvedValue(undefined) };
  const jobs = { register: jest.fn() };
  const service = new BillingRemindersService({} as any, {} as any, { enabled: async () => true } as any, jobs as any, notifications as any, mail as any);
  const claim = jest.spyOn(service as any, 'claim').mockResolvedValue({
    member: { email: 'verified-admin@e2e.test' },
    note: { id: 'notice' },
    copy: { title: 'Your plan access ends soon', body: 'Review Billing', cta: 'Open billing' },
    payload: {
      orgId: 'org',
      userId: 'admin',
      source: 'SUBSCRIPTION',
      sourceId: 'subscription',
      endsAt: new Date().toISOString(),
      milestone: 1,
      notificationId: 'notice',
      delivery: 'READY',
    },
  });
  const outcome = jest.spyOn(service as any, 'outcome').mockResolvedValue(undefined);
  return { service, mail, notifications, jobs, claim, outcome };
}

describe('durable subscription notice provider outcomes', () => {
  it('registers independent email and push handlers', () => {
    const h = harness();
    h.service.onModuleInit();
    expect(h.jobs.register.mock.calls.map((call) => call[0])).toEqual(['billing.subscription-notice-push', 'billing.subscription-notice-email']);
  });

  it('does not schedule any notices while workers are disabled', async () => {
    const h = harness();
    const plan = jest.spyOn(h.service, 'planNotices');
    await h.service.reminders();
    expect(plan).not.toHaveBeenCalled();
  });

  it('waits for configuration before claiming an outbound attempt', async () => {
    const h = harness();
    h.mail.isConfigured.mockResolvedValue(false);
    await expect(h.service.deliver({} as any, {} as any, 'email')).rejects.toBeInstanceOf(JobDeferred);
    expect(h.claim).not.toHaveBeenCalled();
    expect(h.mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });

  it('does not send a stale or already claimed attempt', async () => {
    const h = harness();
    h.claim.mockResolvedValue(null);
    await h.service.deliver({} as any, {} as any, 'email');
    expect(h.mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });

  it('records accepted email separately from actual recipient receipt', async () => {
    const h = harness();
    await h.service.deliver({} as any, { id: 'job' } as any, 'email');
    expect(h.outcome).toHaveBeenCalledWith({ id: 'job' }, expect.anything(), 'ACCEPTED', false);
    expect(h.mail.sendTemplateOutcome).toHaveBeenCalledWith(
      'billing.expiry',
      'verified-admin@e2e.test',
      expect.objectContaining({ noticeBody: 'Review Billing' }),
    );
  });

  it('permits bounded retry only after a definite provider rejection', async () => {
    const h = harness();
    h.mail.sendTemplateOutcome.mockResolvedValue('REJECTED');
    await expect(h.service.deliver({} as any, {} as any, 'email')).rejects.toThrow('safe bounded retry');
    expect(h.outcome).toHaveBeenCalledWith({}, expect.anything(), 'READY', false);
  });

  it.each(['UNCERTAIN', 'throws'])('holds %s email outcome for inspection instead of blind retry', async (mode) => {
    const h = harness();
    if (mode === 'throws') h.mail.sendTemplateOutcome.mockRejectedValue(new Error('transport interrupted'));
    else h.mail.sendTemplateOutcome.mockResolvedValue('UNCERTAIN');
    await h.service.deliver({} as any, {} as any, 'email');
    expect(h.outcome).toHaveBeenCalledWith({}, expect.anything(), 'UNCERTAIN', true);
  });

  it('holds a partial push outcome without sending it again', async () => {
    const h = harness();
    h.notifications.dispatchSaved.mockRejectedValue(new Error('mobile accepted, browser uncertain'));
    await h.service.deliver({} as any, {} as any, 'push');
    expect(h.outcome).toHaveBeenCalledWith({}, expect.anything(), 'UNCERTAIN', true);
    expect(h.mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });
});
