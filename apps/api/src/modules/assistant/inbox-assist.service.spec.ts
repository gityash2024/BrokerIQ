import { InboxAssistService } from './inbox-assist.service';
const actor: any = { id: 'agent', orgId: 'firm', role: 'BROKER_AGENT', agentChatEnabled: true };
const row: any = { id: 'chat', organizationId: 'firm', channel: 'WHATSAPP', lead: { id: 'lead', assignedToId: 'agent', deletedAt: null } };
describe('Inbox draft assistant privacy', () => {
  let db: any, ai: any, service: InboxAssistService;
  beforeEach(() => {
    db = { conversation: { findUnique: jest.fn().mockResolvedValue(row) }, message: { findMany: jest.fn().mockResolvedValue([]) } };
    ai = { json: jest.fn().mockResolvedValue({ text: 'Review this', suggestion: null }) };
    service = new InboxAssistService(db, ai);
  });
  it('rejects a different firm before any model call', async () => {
    await expect(
      service.prepare({ ...actor, orgId: 'other' }, { conversationId: 'chat', action: 'rewrite', draft: 'Hello', style: 'clear' }),
    ).rejects.toThrow();
    expect(ai.json).not.toHaveBeenCalled();
  });
  it('rejects an unassigned agent and removed chat access', async () => {
    for (const user of [
      { ...actor, id: 'other' },
      { ...actor, agentChatEnabled: false },
    ])
      await expect(service.prepare(user, { conversationId: 'chat', action: 'followup', draft: '', style: 'clear' })).rejects.toThrow();
    expect(db.message.findMany).not.toHaveBeenCalled();
  });
  it('does not read history when rewriting an explicit draft', async () => {
    await service.prepare({ ...actor, role: 'BROKER_ADMIN' }, { conversationId: 'chat', action: 'rewrite', draft: 'Meet at 5', style: 'short' });
    expect(db.message.findMany).not.toHaveBeenCalled();
    expect(ai.json).toHaveBeenCalledTimes(1);
  });
  it('bounds context and never invokes a mutation', async () => {
    await service.prepare({ ...actor, role: 'BROKER_ADMIN' }, { conversationId: 'chat', action: 'followup', draft: '', style: 'clear' });
    expect(db.message.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 16, where: { conversationId: 'chat' } }));
    expect(ai.json.mock.calls[0][0][0].content).toContain('Never act, send, invent facts');
  });
  it('a customer can only rewrite their own website chat', async () => {
    db.conversation.findUnique.mockResolvedValue({ ...row, userId: 'customer', channel: 'CHAT' });
    await service.prepare(
      { id: 'customer', role: 'USER', orgId: null, email: '' },
      { conversationId: 'chat', action: 'rewrite', draft: 'hello', style: 'clear' },
    );
    await expect(
      service.prepare({ id: 'another', role: 'USER', orgId: null, email: '' }, { conversationId: 'chat', action: 'rewrite', draft: 'hello', style: 'clear' }),
    ).rejects.toThrow();
  });
});
