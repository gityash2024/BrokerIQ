import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { prepareShareDrafts } from '../prepare-share-drafts';
test('multi-recipient preparation preserves existing drafts and deduplicates selected recipients', async () => {
  const stored = new Map([
    ['one', 'Unsent private message'],
    ['two', 'Property details'],
  ]);
  const writes: string[] = [];
  const result = await prepareShareDrafts(
    ['one', 'two', 'three', 'three'],
    'Property details',
    async (id) => stored.get(id) ?? '',
    async (id, text) => {
      writes.push(id);
      stored.set(id, text);
    },
  );
  assert.deepEqual(result, { prepared: ['two', 'three'], conflicts: ['one'] });
  assert.equal(stored.get('one'), 'Unsent private message');
  assert.deepEqual(writes, ['three']);
});
test('reports a race with an editor as a conflict instead of overwriting it', async () => {
  const result = await prepareShareDrafts(
    ['one'],
    'New message',
    async () => '',
    async () => false,
  );
  assert.deepEqual(result, { prepared: [], conflicts: ['one'] });
});
