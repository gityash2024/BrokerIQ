import { privateDraftDatabase } from '@/launch/drafts';
import { assertAccountContext, type AccountContext } from './api';

export type FormDraft<T> = { version: 1; value: T; baseRevision: string | null; updatedAt: number };
const key = (owner: AccountContext, name: string) => `form:${owner.scope}:${name}`;
function check(owner: AccountContext) {
  assertAccountContext(owner);
  if (!owner.userId) throw new Error('Sign in before opening private drafts.');
}
export async function readFormDraft<T>(owner: AccountContext, name: string): Promise<FormDraft<T> | null> {
  check(owner);
  const db = await privateDraftDatabase();
  check(owner);
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM local_settings WHERE key=?', key(owner, name));
  check(owner);
  if (!row) return null;
  const body = JSON.parse(row.value);
  if (body === null) return null;
  if (body?.version !== 1 || !('value' in body)) throw new Error('A saved draft could not be read. Its original data is preserved.');
  return body;
}
/** SQLCipher storage only. These drafts can never enter the authoritative financial mutation queue. */
export async function compareFormDraft<T>(owner: AccountContext, name: string, expected: FormDraft<T> | null, next: FormDraft<T> | null) {
  check(owner);
  const db = await privateDraftDatabase();
  check(owner);
  const result = await db.runAsync(
    'INSERT INTO local_settings(key,value) SELECT ?,? WHERE ?=1 OR EXISTS(SELECT 1 FROM local_settings WHERE key=? AND value=?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE local_settings.value=?',
    key(owner, name),
    JSON.stringify(next),
    expected === null ? 1 : 0,
    key(owner, name),
    JSON.stringify(expected),
    JSON.stringify(expected),
  );
  check(owner);
  return result.changes === 1;
}
