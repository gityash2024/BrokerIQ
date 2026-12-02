import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { propertyShareMessages, sendPropertyBatch } from '../property-share-batch';
test('keeps every property in a separate message in order with intact gallery URLs', () => {
  const input = ['A'.repeat(3000), 'B'.repeat(1800) + '\nhttps://example.test/photos/a', 'C'.repeat(500)];
  const messages = propertyShareMessages(input);
  assert.equal(messages.length, 3);
  assert.equal(messages.join('\n\n'), input.join('\n\n'));
  assert.ok(messages.every((message) => message.length <= 4096));
  assert.deepEqual(propertyShareMessages([' ', 'one', 'two']), ['one', 'two']);
  assert.throws(() => propertyShareMessages(['x'.repeat(4097)]));
});
test('stops on failure without sending later messages or replaying accepted ones', async () => {
  const calls: string[] = [],
    progress: number[] = [];
  const result = await sendPropertyBatch(
    ['one', 'two', 'three'],
    async (text) => {
      calls.push(text);
      return text !== 'two';
    },
    (count) => progress.push(count),
  );
  assert.deepEqual(calls, ['one', 'two']);
  assert.deepEqual(progress, [1]);
  assert.deepEqual(result, { sent: 1, complete: false });
});
test('a transport failure cannot trigger a second send', async () => {
  let attempts = 0;
  await assert.rejects(() =>
    sendPropertyBatch(
      ['one', 'two'],
      async () => {
        attempts++;
        throw new Error('response lost');
      },
      () => undefined,
    ),
  );
  assert.equal(attempts, 1);
});
test('uses the current channel limit rather than applying the WhatsApp limit to SMS', () => {
  const messages = propertyShareMessages(['a'.repeat(900), 'b'.repeat(900)], 1600);
  assert.equal(messages.length, 2);
  assert.ok(messages.every((text) => text.length <= 1600));
});
