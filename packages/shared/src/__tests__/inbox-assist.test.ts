import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appendDictation, inboxAssistInput, inboxAssistResult } from '../inbox-assist';
import { productGuidance } from '../product-guidance';
test('dictation preserves existing text and separates the transcript', () => {
  assert.equal(appendDictation('Existing draft ', ' New words '), 'Existing draft\nNew words');
  assert.equal(appendDictation('', 'hello'), 'hello');
});
test('assistant input and results are bounded and require explicit known actions', () => {
  assert.equal(inboxAssistInput.safeParse({ conversationId: 'x', action: 'send' }).success, false);
  assert.equal(
    inboxAssistResult.safeParse({ text: 'x', suggestion: { kind: 'VISIT', note: 'review', dueAt: 'tomorrow', evidence: 'client asks' } }).success,
    false,
  );
});
test('guides describe the current task without navigating or mutating', () => {
  for (const route of ['/broker', '/admin', '/dashboard', '/wa/123', '/team-invite', '/inventory-edit', '/capture', '/profile']) {
    const g = productGuidance(route);
    assert.ok(g.steps.length >= 3);
    assert.ok(g.steps.every((s) => s.title && s.description));
  }
});
