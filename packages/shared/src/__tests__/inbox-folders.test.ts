import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { inboxFolderDropTarget, inboxFolderInputSchema, inboxFolderMoveSchema, normalizedInboxFolderName } from '../inbox-folders';
test('personal folder names normalise consistently and moves have an explicit single destination', () => {
  assert.equal(normalizedInboxFolderName('  Ｗｏｒｋ  '), 'work');
  assert.equal(inboxFolderInputSchema.safeParse({ name: 'Clients', color: '#059669' }).success, true);
  assert.equal(inboxFolderInputSchema.safeParse({ name: '\u0000hidden', color: '#059669' }).success, false);
  assert.equal(inboxFolderMoveSchema.safeParse({ conversationIds: ['chat'], folderId: null }).success, true);
  assert.equal(inboxFolderMoveSchema.safeParse({ conversationIds: ['chat'], folderId: ['one', 'two'] }).success, false);
});
test('mobile drag targets only accept points inside measured folder rectangles', () => {
  const rects = { ALL: { x: 10, y: 50, width: 80, height: 36 }, folder: { x: 100, y: 50, width: 120, height: 36 } };
  assert.equal(inboxFolderDropTarget(rects, 20, 60), 'ALL');
  assert.equal(inboxFolderDropTarget(rects, 120, 60), 'folder');
  assert.equal(inboxFolderDropTarget(rects, 95, 60), null);
  assert.equal(inboxFolderDropTarget(rects, 120, 100), null);
});
