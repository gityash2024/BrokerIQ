import { ForbiddenException } from '@nestjs/common';
import { AppException, IntegrationFailedException, IntegrationNotConfiguredException } from '../../common/exceptions';
import { ErrorCode } from '@brokeriq/shared';
import { AssistantService } from './assistant.service';
import { workspaceReadIntent, workspaceHelp, isAiTemporarilyUnavailable } from './assistant-recovery';
import { toolsFor } from './tools';
const user: any = { id: 'recovery-user', orgId: 'recovery-firm', role: 'BROKER_ADMIN' };
function setup(error?: unknown) {
  const ai = { chatWithTools: error ? jest.fn().mockRejectedValue(error) : jest.fn().mockResolvedValue({ content: 'Model answer' }) };
  return { service: new AssistantService(ai as any, {} as any, {} as any, {} as any), ai };
}
const chat = (service: AssistantService, text: string, actor = user) =>
  service.chat(actor, 'Bearer unit-test-only', { messages: [{ role: 'user', content: text }], lang: 'hi' });
it('help works without provider capacity, writes, credentials or database access', async () => {
  const { service, ai } = setup(new IntegrationFailedException('openrouter', 'provider busy'));
  const reply = await chat(service, 'what you can do for me?');
  expect(reply.mode).toBe('workspace');
  expect(reply.reply).toContain('CRM leads');
  expect(reply.pending).toBeUndefined();
  expect(ai.chatWithTools).not.toHaveBeenCalled();
});
it.each(['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'USER', 'PROPERTY_OWNER', 'SUPER_ADMIN', 'MODERATOR', 'SUPPORT'])(
  'free-provider failure has a useful answer without leaking provider errors for %s',
  async (role) => {
    const { service } = setup(new IntegrationFailedException('openrouter', 'free model not available'));
    const reply = await chat(service, 'Please explain my next task in detail', { ...user, role });
    expect(reply.mode).toBe('workspace');
    expect(reply.reply).not.toMatch(/openrouter|free model|internet/i);
    expect(reply.used).toEqual([]);
    expect(reply.pending).toBeUndefined();
  },
);
it('never turns a write request into a read-only recovery command', () => {
  expect(workspaceReadIntent('Delete hot leads')).toBeUndefined();
  expect(workspaceReadIntent('show hot leads and message everyone')).toBeUndefined();
  expect(workspaceReadIntent('hot leads दिखाओ')).toEqual({ tool: 'search_leads', args: { view: 'hot' } });
});
it('permissions and missing configuration errors still propagate', async () => {
  for (const error of [new ForbiddenException(), new IntegrationNotConfiguredException('openrouter')]) {
    const { service } = setup(error);
    await expect(chat(service, 'Update the lead')).rejects.toBe(error);
    expect(isAiTemporarilyUnavailable(error)).toBe(false);
  }
  expect(isAiTemporarilyUnavailable(new AppException(429, ErrorCode.RATE_LIMITED, 'busy'))).toBe(true);
});
it('restricted help advertises no CRM actions and successful model answers remain intact', async () => {
  expect(workspaceHelp(toolsFor('USER'), false)).not.toContain('CRM');
  const { service } = setup();
  expect((await chat(service, 'Describe a property')).reply).toBe('Model answer');
});
