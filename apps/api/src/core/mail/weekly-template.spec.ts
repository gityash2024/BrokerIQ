import { MailService } from './mail.service';
const original = {
  isActive: true,
  subject: '{{orgName}} — हफ़्ते की report: {{leads}} leads, {{deals}} deals',
  body: '<p>नमस्ते,</p><p>पिछले 7 दिन का हाल:</p>{{summaryHtml}}<p><a href="{{link}}">पूरी analytics देखें →</a></p>',
};
const vars = {
  orgName: 'Preserved Firm',
  leads: 2,
  deals: 1,
  summaryHtml: '<pre>प्राप्त रकम: ₹500</pre>',
  link: 'https://example.test/broker/analytics',
  reportTitle: 'Preserved Firm — साप्ताहिक रिपोर्ट',
  reportPeriod: 'पिछले 7 दिन',
  reportLinkLabel: 'विश्लेषण',
};
function service(template: typeof original) {
  const svc = new MailService(
    { getAppConfig: async () => ({ siteName: 'BrokerIQ' }) } as any,
    { template: { findUnique: async () => template } } as any,
    {} as any,
  );
  const send = jest.spyOn(svc, 'send').mockResolvedValue(undefined);
  return { svc, send };
}
it('localizes the unchanged stored built-in wrapper without rewriting templates or contacting providers', async () => {
  const { svc, send } = service(original);
  await svc.sendTemplate('report.weekly', 'test@example.test', vars);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ subject: vars.reportTitle, html: expect.stringContaining(vars.reportLinkLabel) }));
  expect(send.mock.calls[0][0].html).toContain(vars.summaryHtml);
});
it('preserves custom admin weekly subject and body while passing the localized summary', async () => {
  const { svc, send } = service({ ...original, subject: 'Custom {{orgName}}', body: '<h1>Firm note</h1>{{summaryHtml}}' });
  await svc.sendTemplate('report.weekly', 'test@example.test', vars);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Custom Preserved Firm', html: '<h1>Firm note</h1>' + vars.summaryHtml }));
});
