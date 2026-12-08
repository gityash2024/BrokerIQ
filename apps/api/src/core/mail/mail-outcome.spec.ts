import { MailService } from './mail.service';

describe('Financial reminder email delivery outcome', () => {
  const service = () => new MailService({} as any, {} as any, {} as any);
  it('does not send when integration is unavailable', async () => {
    const mail = service();
    jest.spyOn(mail, 'isConfigured').mockResolvedValue(false);
    const send = jest.spyOn(mail, 'sendTemplate');
    expect(await mail.sendTemplateOutcome('invoice.send', 'recipient@e2e.test', {})).toBe('REJECTED');
    expect(send).not.toHaveBeenCalled();
  });
  it('distinguishes provider acceptance from explicit rejection and uncertain transport outcomes', async () => {
    const mail = service();
    jest.spyOn(mail, 'isConfigured').mockResolvedValue(true);
    const send = jest.spyOn(mail, 'sendTemplate').mockResolvedValue(undefined);
    expect(await mail.sendTemplateOutcome('invoice.send', 'recipient@e2e.test', {})).toBe('ACCEPTED');
    send.mockRejectedValue(Object.assign(new Error('Recipient rejected'), { responseCode: 550 }));
    expect(await mail.sendTemplateOutcome('invoice.send', 'recipient@e2e.test', {})).toBe('REJECTED');
    for (const error of [new Error('socket closed after DATA'), new Error('timeout'), new Error('Unknown provider error')]) {
      send.mockRejectedValue(error);
      expect(await mail.sendTemplateOutcome('invoice.send', 'recipient@e2e.test', {})).toBe('UNCERTAIN');
    }
  });
});
