import { leadWorkspaceInsights } from './lead-workspace-insights';
const lead = {
  name: 'Test',
  stage: 'NEW',
  score: 41,
  temperature: 'WARM',
  activities: [],
  visits: [],
  requirement: { purpose: 'SALE', bedrooms: [2], maxBudget: 8000000 },
};
it('summarises real CRM facts without inventing availability or replacing the rule-based score', () => {
  const out = leadWorkspaceInsights(lead);
  expect(out.mode).toBe('workspace');
  expect(out.score).toBe(41);
  expect(out.summary).toContain('SALE');
  expect(out.summary).toContain('₹80,00,000');
  expect(out.summary).not.toMatch(/available|discount/i);
});
it.each(['WON', 'LOST'])('does not propose outreach on a closed %s lead', (stage) => {
  expect(leadWorkspaceInsights({ ...lead, stage }).suggestedReply).toBe('');
});
it('preserves opt-out and presents follow-up time in India time', () => {
  expect(leadWorkspaceInsights({ ...lead, optedOutAt: new Date() }).suggestedReply).toBe('');
  const out = leadWorkspaceInsights({ ...lead, nextFollowUpAt: new Date('2026-12-02T04:30:00Z') });
  expect(out.nextAction).toContain('10:00');
  expect(out.nextAction).toContain('IST');
});
