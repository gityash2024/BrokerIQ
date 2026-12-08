/** Actual SQLite schema upgrade and statements; no claim about handset SQLCipher encryption. */
jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as any;
  const raw = new DatabaseSync(':memory:');
  raw.exec(
    `CREATE TABLE local_mutations (id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,kind TEXT NOT NULL,draft_key TEXT NOT NULL,payload TEXT NOT NULL,file_uri TEXT,mime TEXT,state TEXT NOT NULL DEFAULT 'DRAFT',server_id TEXT,error TEXT,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL)`,
  );
  raw
    .prepare('INSERT INTO local_mutations(id,owner_id,kind,draft_key,payload,state,updated_at) VALUES(?,?,?,?,?,?,?)')
    .run('legacy', 'legacy-owner', 'CAPTURE', 'legacy-key', '{"rawText":"Original private evidence"}', 'QUEUED', 1);
  const adapter = {
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).run(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).get(...params) || null,
    getAllAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).all(...params),
  };
  return { defaultDatabaseDirectory: '/private-test', openDatabaseAsync: async () => adapter };
});
jest.mock('expo-file-system', () => ({
  File: class {
    exists: boolean;
    size = 16;
    uri: string;
    constructor(uri: any, name?: string) {
      this.uri = name ? '/private-test/' + name : String(uri);
      this.exists = !this.uri.endsWith('brokeriq-drafts.db');
    }
    async copy() {}
    async bytes() {
      return new Uint8Array(this.size);
    }
    open() {
      return { offset: 0, readBytes: (length: number) => new Uint8Array(length).fill(65), close: () => undefined };
    }
  },
  Directory: class {
    create() {}
  },
  Paths: { document: '/private-test' },
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => process.getBuiltinModule('node:crypto').randomUUID(),
  getRandomBytesAsync: async () => new Uint8Array(32).fill(1),
}));
jest.mock('@/lib/local-reminders', () => ({ scheduleReminder: jest.fn(async () => undefined) }));
import { scheduleReminder } from '@/lib/local-reminders';
import { authStore, captureAccountContext, AccountScopeChangedError } from '@/lib/api';
import {
  privateDraftDatabase,
  saveDraft,
  queueDraft,
  getLocalDraft,
  editableDraft,
  decodeDraft,
  syncDrafts,
  localDrafts,
  preservedDraftCounts,
  claimGuestCaptures,
  captureText,
  captureFile,
  queueSurveyPhoto,
  submitTask,
  holdFailedTask,
} from '../drafts';
const login = (id = 'scoped-owner', firm = 'firm-a', role = 'BROKER_ADMIN', delegatedPermissions: string[] = []) =>
  authStore.set({ accessToken: 'test', refreshToken: 'test', user: { id, role, delegatedPermissions, organization: { id: firm } } } as any);
beforeEach(async () => {
  await login();
});
it('adds scope without changing any legacy payload, identity or queued state', async () => {
  await login('legacy-owner');
  const database = await privateDraftDatabase();
  expect(await database.getFirstAsync('SELECT id,owner_id,payload,state,owner_scope FROM local_mutations WHERE id=?', 'legacy')).toEqual({
    id: 'legacy',
    owner_id: 'legacy-owner',
    payload: '{"rawText":"Original private evidence"}',
    state: 'QUEUED',
    owner_scope: null,
  });
  expect(await getLocalDraft('legacy')).toBeNull();
  expect((await preservedDraftCounts()).legacy).toBe(1);
  const request = jest.spyOn(globalThis, 'fetch');
  await syncDrafts();
  expect(request).not.toHaveBeenCalled();
  request.mockRestore();
  await expect(saveDraft('CAPTURE', 'legacy-key', { rawText: 'Overwrite' }, 'legacy')).rejects.toThrow('preserved');
});
it('keeps same-user firm and role drafts separate and restores only the matching workspace', async () => {
  const id = await saveDraft('PROPERTY_CREATE', 'new-property', { address: 'Private A' });
  const old = captureAccountContext();
  await login('scoped-owner', 'firm-b');
  expect(await getLocalDraft(id)).toBeNull();
  expect(await editableDraft('PROPERTY_CREATE', 'new-property')).toBeNull();
  await expect(queueDraft(id)).rejects.toThrow('workspace');
  await expect(saveDraft('PROPERTY_CREATE', 'new-property', { address: 'Wrong firm' }, id)).rejects.toThrow('preserved');
  await login('scoped-owner', 'firm-a', 'BROKER_AGENT');
  expect(await getLocalDraft(id)).toBeNull();
  await login();
  await expect(queueDraft(id, old)).rejects.toBeInstanceOf(AccountScopeChangedError);
  expect(decodeDraft((await getLocalDraft(id))!)).toEqual({ address: 'Private A' });
});
it('does not auto-adopt guest captures, and an explicit choice leaves legacy guest data untouched', async () => {
  const db = await privateDraftDatabase();
  await db.runAsync(
    'INSERT INTO local_mutations(id,owner_id,kind,draft_key,payload,state,updated_at) VALUES(?,?,?,?,?,?,?)',
    'legacy-guest',
    'UNASSIGNED',
    'CAPTURE',
    'x',
    '{}',
    'QUEUED',
    1,
  );
  await authStore.set(null);
  const id = await captureText('Guest source');
  await login('guest-claim-owner');
  const request = jest.spyOn(globalThis, 'fetch');
  await syncDrafts();
  expect(request).not.toHaveBeenCalled();
  request.mockRestore();
  expect(await getLocalDraft(id)).toBeNull();
  expect((await preservedDraftCounts()).guest).toBe(1);
  await claimGuestCaptures();
  expect(decodeDraft((await getLocalDraft(id))!).rawText).toBe('Guest source');
  expect(await db.getFirstAsync('SELECT owner_id,owner_scope,payload FROM local_mutations WHERE id=?', 'legacy-guest')).toEqual({
    owner_id: 'UNASSIGNED',
    owner_scope: null,
    payload: '{}',
  });
});
it('stops a running queue at a scope transition without posting its next private row', async () => {
  await login('queue-owner');
  const first = await saveDraft('REQUIREMENT_CREATE', 'first', { title: 'First private demand' });
  const second = await saveDraft('REQUIREMENT_CREATE', 'second', { title: 'Second private demand' });
  await queueDraft(first);
  await queueDraft(second);
  let release!: (response: any) => void;
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const request = jest.spyOn(globalThis, 'fetch').mockImplementationOnce(() => {
    entered();
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  try {
    const pump = syncDrafts();
    await started;
    await login('queue-owner', 'firm-b');
    release({ ok: true, status: 200, text: async () => '{"id":"saved-original"}' });
    await pump;
    expect(request).toHaveBeenCalledTimes(1);
    expect(await localDrafts()).toEqual([]);
    await login('queue-owner');
    expect((await getLocalDraft(first))?.state).toBe('QUEUED');
    expect((await getLocalDraft(second))?.state).toBe('QUEUED');
  } finally {
    request.mockRestore();
  }
});
it('paginates beyond the former 100-row cap with stable ties and no dropped drafts', async () => {
  await login('pagination-owner');
  for (let i = 0; i < 121; i++) await saveDraft('PROPERTY_CREATE', `key-${i}`, { address: `Saved ${i}` });
  const first = await localDrafts();
  const second = await localDrafts(first.at(-1));
  const third = await localDrafts(second.at(-1));
  expect([first.length, second.length, third.length]).toEqual([50, 50, 21]);
  expect(new Set([...first, ...second, ...third].map((r) => r.id)).size).toBe(121);
});

it('syncs a previously queued delegated inventory edit only with its grant and firm', async () => {
  await login('delegated-inventory', 'firm-a', 'SUB_BROKER_ADMIN', ['inventory:view']);
  const record = { id: 'owned-property', directoryMonth: '2026-11', expectedRevision: 3 };
  const move = await saveDraft('PROPERTY_EDIT', record.id, record);
  const unrelated = await saveDraft('REQUIREMENT_CREATE', 'requirement', { title: 'Unrelated draft' });
  await queueDraft(move);
  await queueDraft(unrelated);
  const request = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ id: record.id })));
  try {
    await syncDrafts();
    expect(request).not.toHaveBeenCalled();
    const grants = ['inventory:view', 'inventory:edit'];
    await login('delegated-inventory', 'firm-b', 'SUB_BROKER_ADMIN', grants);
    await syncDrafts();
    expect(request).not.toHaveBeenCalled();
    await login('delegated-inventory', 'firm-a', 'SUB_BROKER_ADMIN', grants);
    await expect(syncDrafts()).resolves.toEqual({ leadIds: [], inventoryChanged: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatch(/\/inventory\/owned-property$/);
    expect(request.mock.calls[0][1]?.method).toBe('PATCH');
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ directoryMonth: '2026-11', expectedRevision: 3 });
    expect((await getLocalDraft(move))?.state).toBe('SYNCED');
    expect((await getLocalDraft(unrelated))?.state).toBe('QUEUED');
  } finally {
    request.mockRestore();
  }
});

it('fences every resumable upload chunk using the original workspace', async () => {
  await login('chunk-owner');
  const id = await saveDraft('CAPTURE', 'upload', { sourceType: 'CHAT_EXPORT', fileName: 'source.txt' }, undefined, captureAccountContext(), {
    uri: '/private/source.txt',
    mime: 'text/plain',
  });
  await queueDraft(id);
  const request = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 'upload-id', receivedBytes: 0, nextIndex: 0, chunkBytes: 4, batchId: null }),
    } as any)
    .mockImplementationOnce(async () => {
      await login('chunk-owner', 'firm-b');
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: 'upload-id', receivedBytes: 4, nextIndex: 1, chunkBytes: 4, batchId: null }),
      } as any;
    });
  try {
    await syncDrafts();
    expect(request.mock.calls.map(([url]) => String(url).split('/api')[1])).toEqual(['/imports/uploads', '/imports/uploads/upload-id/chunks/0']);
    await login('chunk-owner');
    expect((await getLocalDraft(id))?.state).toBe('QUEUED');
    expect((await getLocalDraft(id))?.file_uri).toBe('/private/source.txt');
  } finally {
    request.mockRestore();
  }
});

it('syncs multiple property units together with the original draft ID and isolated photo lists', async () => {
  await login('inventory-batch');
  const firstPhoto = 'https://inventory.example/rk.jpg';
  const extraPhoto = 'https://inventory.example/2bhk.jpg';
  const draft = await saveDraft('PROPERTY_CREATE', 'new-property', {
    sector: 'Sector 46',
    houseNo: '384',
    roomKind: 'RK',
    bhk: 1,
    photoUrls: [firstPhoto],
    _additionalUnits: [{ configuration: '2_BHK', photoUrls: [extraPhoto] }],
  });
  await queueDraft(draft);
  const request = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: 'first-unit' }, { id: 'second-unit' }] })));
  try {
    await expect(syncDrafts()).resolves.toMatchObject({ inventoryChanged: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatch(/\/inventory\/units$/);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({
      clientMutationId: draft,
      property: { roomKind: 'RK', photoUrls: [firstPhoto] },
      units: [{ configuration: '2_BHK', photoUrls: [extraPhoto] }],
    });
    expect(await getLocalDraft(draft)).toMatchObject({ state: 'SYNCED', server_id: 'first-unit' });
  } finally {
    request.mockRestore();
  }
});

it('does not silently replace a legacy editor with a blank form; separate work requires an explicit choice', async () => {
  await login('legacy-editor-owner');
  const db = await privateDraftDatabase();
  await db.runAsync(
    'INSERT INTO local_mutations(id,owner_id,kind,draft_key,payload,state,updated_at) VALUES(?,?,?,?,?,?,?)',
    'legacy-form',
    'legacy-editor-owner',
    'PROPERTY_CREATE',
    'new-property',
    '{"address":"Original address"}',
    'DRAFT',
    1,
  );
  await expect(editableDraft('PROPERTY_CREATE', 'new-property')).rejects.toThrow('Older draft ownership needs review');
  expect(await editableDraft('PROPERTY_CREATE', 'new-property', captureAccountContext(), true)).toBeNull();
  const fresh = await saveDraft('PROPERTY_CREATE', 'new-property', { address: 'Explicit separate work' });
  expect(fresh).not.toBe('legacy-form');
  expect(await db.getFirstAsync('SELECT payload,owner_scope,state FROM local_mutations WHERE id=?', 'legacy-form')).toEqual({
    payload: '{"address":"Original address"}',
    owner_scope: null,
    state: 'DRAFT',
  });
});

it('retains the original task identity and payload after a lost response and replays it from SQLite', async () => {
  await login('task-retry-owner');
  jest.mocked(scheduleReminder).mockClear();
  const body = { leadId: 'lead-retry', type: 'SMS', dueAt: '2026-11-06T09:00:00.000Z', note: 'Call after lunch' };
  const request = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new Error('Network disconnected after write'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'task-saved', leadId: body.leadId, status: 'PENDING', dueAt: body.dueAt })));
  try {
    const saved = await submitTask('FOLLOW_UP_CREATE', body);
    expect(saved.state).toBe('QUEUED');
    expect(decodeDraft(saved)).toEqual(body);
    expect(scheduleReminder).not.toHaveBeenCalled();
    await expect(submitTask('FOLLOW_UP_CREATE', { ...body, note: 'Changed after submit' })).rejects.toThrow('previous task submission');
    await login('task-retry-owner', 'another-firm');
    await syncDrafts();
    expect(request).toHaveBeenCalledTimes(1);
    await login('task-retry-owner');
    const db = await privateDraftDatabase();
    await db.runAsync('UPDATE local_mutations SET next_at=0 WHERE id=?', saved.id);
    await expect(syncDrafts()).resolves.toEqual({ leadIds: [body.leadId], inventoryChanged: false });
    expect((await getLocalDraft(saved.id))?.server_id).toBe('task-saved');
    const requests = request.mock.calls.map(([url, opts]) => ({ url, body: JSON.parse(String(opts?.body)) }));
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[1].body.clientMutationId).toBe(saved.id);
    expect(scheduleReminder).toHaveBeenCalledWith({ id: 'task-saved', kind: 'FOLLOW_UP', leadId: body.leadId, at: body.dueAt }, 15);
  } finally {
    request.mockRestore();
  }
});

it('keeps failed visit evidence when set aside and refuses to retry into an occupied task slot', async () => {
  await login('task-hold-owner');
  const body = { leadId: 'lead-hold', scheduledAt: '2026-11-06T09:00:00.000Z', inventoryId: 'selected-property', address: 'Original address' };
  const request = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Property was archived' }), { status: 400 }))
    .mockRejectedValueOnce(new Error('Offline'));
  try {
    const failed = await submitTask('SITE_VISIT_CREATE', body);
    expect(failed.state).toBe('FAILED');
    await holdFailedTask(failed.id);
    const corrected = await submitTask('SITE_VISIT_CREATE', { ...body, inventoryId: null, address: 'New address' });
    expect(corrected.state).toBe('QUEUED');
    await expect(queueDraft(failed.id)).rejects.toThrow('could not be queued');
    expect(decodeDraft((await getLocalDraft(failed.id))!)).toMatchObject(body);
    expect((await getLocalDraft(failed.id))?.state).toBe('DRAFT');
    expect(corrected.id).not.toBe(failed.id);
  } finally {
    request.mockRestore();
  }
});

it('persists register page order and selected sector across later captures while separating workspaces', async () => {
  await login('register-capture-owner', 'register-firm-a');
  const owner = captureAccountContext();
  const session = 'b456e3c2-3ca7-48a7-abbe-36633fd85f4d';
  const first = await captureFile('/source/one.jpg', 'image/jpeg', 'one.jpg', undefined, 'INVENTORY', owner, '2026-11', session, 'Sector 46');
  const second = await captureFile('/source/two.jpg', 'image/jpeg', 'two.jpg', undefined, 'INVENTORY', owner, '2026-11', session, 'Sector 46');
  expect(decodeDraft((await getLocalDraft(first))!)).toMatchObject({ registerSessionId: session, registerPageNo: 1, registerSector: 'Sector 46' });
  expect(decodeDraft((await getLocalDraft(second))!)).toMatchObject({ registerSessionId: session, registerPageNo: 2 });
  await login('register-capture-owner', 'register-firm-b');
  const other = await captureFile(
    '/source/other.jpg',
    'image/jpeg',
    'other.jpg',
    undefined,
    'INVENTORY',
    captureAccountContext(),
    '2026-11',
    session,
    'Sector 47',
  );
  expect(decodeDraft((await getLocalDraft(other))!)).toMatchObject({ registerPageNo: 1, registerSector: 'Sector 47' });
});

it('keeps a survey photo queued and reuses its uploaded URL and record key after a retry', async () => {
  await login('survey-camera-owner');
  const draft = await queueSurveyPhoto('file:///camera/survey.jpg', 'Sector 46');
  expect(await getLocalDraft(draft)).toMatchObject({ kind: 'PROPERTY_SURVEY_PHOTO', state: 'QUEUED', mime: 'image/jpeg' });
  const photoUrl = 'https://inventory.example/p.jpg';
  const request = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify({ provider: 'local', uploadUrl: 'https://inventory.example/put', publicUrl: photoUrl })))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Unavailable' }), { status: 503 }));
  try {
    await syncDrafts();
    expect(await getLocalDraft(draft)).toMatchObject({ state: 'QUEUED', attempts: 1 });
    const database = await privateDraftDatabase();
    await database.runAsync('UPDATE local_mutations SET next_at=0 WHERE id=?', draft);
    await login('survey-camera-owner', 'another-firm');
    await syncDrafts();
    expect(request).toHaveBeenCalledTimes(3);
    await login('survey-camera-owner');
    request.mockResolvedValueOnce(new Response(JSON.stringify({ id: 'survey-from-photo' })));
    await expect(syncDrafts()).resolves.toMatchObject({ inventoryChanged: true });
    expect(request).toHaveBeenCalledTimes(4);
    expect(request.mock.calls[3][0]).toMatch(/\/inventory\/survey-photo$/);
    expect(JSON.parse(String(request.mock.calls[3][1]?.body))).toEqual({ sector: 'Sector 46', photoUrl, clientMutationId: draft });
    expect(await getLocalDraft(draft)).toMatchObject({ state: 'SYNCED', server_id: 'survey-from-photo' });
  } finally {
    request.mockRestore();
  }
});

it('appends units while editing through one atomic request and retains the draft for a safe retry', async () => {
  await login('inventory-append');
  const record = {
    id: 'existing-property',
    expectedRevision: 7,
    monthlyRent: 26000,
    _additionalUnits: [{ configuration: '2_BHK', floor: '2', photoUrls: ['https://inventory.example/new-unit.jpg'] }],
  };
  const draft = await saveDraft('PROPERTY_EDIT', record.id, record);
  await queueDraft(draft);
  const request = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Please retry' }), { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: record.id, items: [{ id: record.id }, { id: 'new-unit' }] })));
  try {
    await syncDrafts();
    const retained = (await getLocalDraft(draft))!;
    expect(retained.state).toBe('QUEUED');
    expect(decodeDraft(retained)).toEqual(record);
    const database = await privateDraftDatabase();
    await database.runAsync('UPDATE local_mutations SET next_at=0 WHERE id=?', draft);
    await syncDrafts();
    expect(request).toHaveBeenCalledTimes(2);
    const bodies = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies[0]).toEqual({
      clientMutationId: draft,
      property: { expectedRevision: 7, monthlyRent: 26000 },
      units: record._additionalUnits,
    });
    expect(bodies[1]).toEqual(bodies[0]);
    for (const [url, init] of request.mock.calls) {
      expect(url).toMatch(/\/inventory\/existing-property\/units$/);
      expect(init?.method).toBe('POST');
    }
    expect(await getLocalDraft(draft)).toMatchObject({ state: 'SYNCED', server_id: record.id });
  } finally {
    request.mockRestore();
  }
});
