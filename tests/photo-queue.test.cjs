const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, photos, idle, add, clone, tick } = require('./photoQueueHarness.cjs');
test('25 photos are saved before five native batches are handed off; capture time and IDs stay stable', async () => {
  const env = setup(); const selection = await add(env, 25);
  assert.equal(env.sent.length, 5);
  assert.deepEqual(env.sent.map(b => b.photos.length), [5, 5, 5, 5, 5]);
  assert.equal(env.saved.get('11')[0].entries.filter(e => e.prepared).length, 25);
  assert.ok(env.sent.every(b => b.photos.every(p => p.uri.startsWith('file:///saved/') && p.takenAt === '2026-12-08T09:15:00')));
  assert.equal(new Set(env.sent.map(b => b.fields.upload_session)).size, 1);
  assert.equal(selection.entries.filter(e => e.done).length, 0, 'sending bytes is not proof of acceptance');
});

test('reopening restores the same queue and reconnects without resending active uploads', async () => {
  const env = setup(); const original = await add(env);
  const next = new env.Queue(); await next.setOwner('11'); await next.pump();
  assert.equal(env.sent.length, 2);
  assert.equal(next.selections[0].id, original.id);
  assert.deepEqual(clone(next.selections[0].entries.map(e => e.id)), clone(original.entries.map(e => e.id)));
});

test('completed native batches update the in-job photos and only then remove local files', async () => {
  const env = setup(); const selection = await add(env);
  for (const batch of selection.batches) env.records.set(batch.id, { id: batch.id, state: 'done', status: 201, body: JSON.stringify({ upload_protocol: 1, acknowledged_photo_ids: batch.photoIds, photos: batch.photoIds.map(id => ({ id, image: 'https://example.test/photo.jpg' })) }) });
  await env.queue.pump();
  assert.equal(selection.state, 'done'); assert.equal(selection.photos.length, 6);
  assert.equal(env.saved.get('11')[0].entries.filter(e => e.done).length, 6);
  assert.equal(env.files.size, 0); assert.equal(env.records.size, 0);
});

test('a lost response retries the exact saved files and identifiers', async () => {
  const env = setup({ native: false, failUpload: true }); await add(env);
  assert.equal(env.uploads.length, 1);
  env.advance(); await env.queue.pump();
  assert.equal(env.uploads.length, 3);
  assert.deepEqual(clone(env.uploads[0].getAll('photo')), clone(env.uploads[1].getAll('photo')));
  assert.deepEqual(clone(env.uploads[0].getAll('photo_id')), clone(env.uploads[1].getAll('photo_id')));
  assert.equal(env.queue.selections[0].state, 'done');
});

test('foreground fallback still uploads all photos when native enqueue fails', async () => {
  const env = setup({ failNative: true }); await add(env);
  assert.equal(env.uploads.length, 2); assert.equal(env.queue.backgroundAvailable, false);
  assert.equal(env.queue.selections[0].state, 'done');
});

test('storage failure rejects without starting an upload or changing caller selection', async () => {
  const env = setup({ failCopy: true }); await env.queue.setOwner('11'); const originals = photos(2); const before = clone(originals);
  await assert.rejects(env.queue.enqueue('41', 'NTEST', originals), /disk full/);
  assert.deepEqual(originals, before); assert.equal(env.sent.length, 0); assert.equal(env.queue.selections.length, 0);
});

test('switching accounts during preparation cannot send the previous owner’s photos', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const env = setup({ prepareGate: gate }); await env.queue.setOwner('11'); await env.queue.enqueue('41', 'NTEST', photos(1));
  await tick(); await env.queue.setOwner('22'); release(); await idle(env.queue);
  assert.equal(env.sent.length, 0); assert.equal(env.queue.selections.length, 0);
  assert.equal(env.saved.get('11').length, 1);
  assert.equal(env.saved.get('22')?.length || 0, 0);
});

test('removing photos while compression is pending cannot start a later upload', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const env = setup({ prepareGate: gate }); await env.queue.setOwner('11'); await env.queue.enqueue('41', 'NTEST', photos(1));
  await tick(); const removal = env.queue.discard(env.queue.selections[0].id); release(); await removal; await idle(env.queue);
  assert.equal(env.sent.length, 0); assert.equal(env.queue.selections.length, 0); assert.equal(env.files.size, 0);
});

test('a permission rejection stays visible and does not repeatedly send', async () => {
  const env = setup({ native: false }); env.http.post = async () => { throw new Error('HTTP error: 403 Forbidden'); };
  const selection = await add(env, 1); assert.equal(selection.state, 'failed');
  env.advance(); await env.queue.pump(); assert.equal(selection.state, 'failed');
  assert.equal(selection.entries[0].done, false); assert.ok(env.files.size > 0);
});

test('an unacknowledged response never removes the saved photos', async () => {
  const env = setup({ native: false }); env.http.post = async () => ({ upload_protocol: 1, acknowledged_photo_ids: [] });
  const selection = await add(env, 1); assert.equal(selection.state, 'failed');
  assert.equal(selection.entries[0].done, false); assert.ok(env.files.size > 0);
});

test('refreshing the server gallery retires only confirmations known before the request', async () => {
  const env = setup({ native: false }); const selection = await add(env, 1);
  const ids = selection.photos.map(photo => String(photo.id));
  await env.queue.galleryRefreshed('41', ids);
  assert.equal(env.queue.selections.length, 0);
  assert.equal(env.saved.get('11').length, 0);
});

test('failed persistence of a compressed copy cannot send an ephemeral cache file on retry', async () => {
  const env = setup(); const copy = env.store.copy; let reject = true;
  env.store.copy = async (id, name, uri) => {
    if (uri.includes('/compressed/') && reject) throw new Error('disk full');
    return copy(id, name, uri);
  };
  const selection = await add(env, 1);
  assert.equal(selection.entries[0].prepared, undefined); assert.equal(env.sent.length, 0);
  reject = false; env.advance(); await env.queue.pump();
  assert.equal(env.sent.length, 1); assert.match(env.sent[0].photos[0].uri, /^file:\/\/\/saved\//);
});

test('a broken native enqueue still uses the already persisted photo IDs and bytes', async () => {
  const env = setup({ failNative: true }); const selection = await add(env, 2);
  assert.equal(selection.state, 'done'); assert.equal(env.uploads[0].getAll('photo_id').length, 2);
  assert.ok(env.uploads[0].getAll('photo').every(photo => photo.uri.startsWith('file:///saved/')));
});

test('an invalid native response can retry without being trapped by the old result', async () => {
  const env = setup(); const selection = await add(env, 1); const id = selection.batches[0].id;
  env.records.set(id, { id, state: 'done', body: 'not json', status: 200 });
  await env.queue.pump(); assert.equal(env.records.has(id), false);
  env.advance(); await env.queue.pump(); assert.equal(env.sent.length, 2);
});

test('a failed removal keeps the saved selection available instead of silently resuming later', async () => {
  const env = setup(); const selection = await add(env, 1); const save = env.store.save;
  env.store.save = async () => { throw new Error('disk full'); };
  await assert.rejects(env.queue.discard(selection.id), /disk full/);
  assert.equal(env.queue.selections.length, 1); assert.ok(env.files.size > 0);
  env.store.save = save; await env.queue.retry(selection.id); await idle(env.queue);
  assert.ok(env.sent.length > 1);
});

test('an idle signed-in app does not repeatedly write storage or send requests', async () => {
  const env = setup(); await env.queue.setOwner('11'); let writes = 0;
  env.store.save = async () => { writes++; };
  await env.queue.pump(); await env.queue.pump();
  assert.equal(writes, 0); assert.equal(env.sent.length, 0); assert.equal(env.uploads.length, 0);
});

test('Heroku 499 interruptions retry saved native batches automatically without resending confirmed photos', async () => {
  const env = setup(); const selection = await add(env, 16);
  const first = env.sent.map(clone);
  for (const [index, batch] of selection.batches.entries()) {
    env.records.set(batch.id, index < 2
      ? { id: batch.id, state: 'failed', status: 499, body: '<html>Client Connection Idle</html>' }
      : { id: batch.id, state: 'done', status: 201, body: JSON.stringify({ upload_protocol: 1, acknowledged_photo_ids: batch.photoIds, photos: [] }) });
  }
  await env.queue.pump();
  assert.equal(selection.entries.filter(e => e.done).length, 6);
  assert.ok(selection.batches.slice(0, 2).every(b => b.state === 'waiting'));
  assert.notEqual(selection.state, 'failed');
  await env.queue.pump(); assert.equal(env.sent.length, 4, 'backoff prevents immediate repeated requests');
  env.advance(); await env.queue.pump();
  assert.equal(env.sent.length, 6);
  assert.deepEqual(env.sent.slice(4), first.slice(0, 2), 'retry uses identical prepared bytes, capture times and IDs');
});

test('foreground HTTP 499 responses are retried automatically with the same payload', async () => {
  const env = setup({ native: false }); const send = env.http.post; let failures = 1;
  env.http.post = async (...args) => {
    if (failures-- > 0) { env.uploads.push(args[1]); throw new Error('HTTP error: 499 Client Connection Idle'); }
    return send(...args);
  };
  const selection = await add(env, 6);
  assert.equal(selection.batches[0].state, 'waiting');
  env.advance(); await env.queue.pump();
  assert.equal(selection.state, 'done');
  assert.deepEqual(clone(env.uploads[0].values), clone(env.uploads[1].values));
});

test('manual foreground recovery clears native cancellation receipts before replay', async () => {
  const env = setup(); const selection = await add(env, 6);
  env.nativeModule.cancel = async id => env.records.set(id, { id, state: 'failed', status: 0 });
  await env.queue.retry(selection.id, true); await idle(env.queue);
  assert.equal(selection.state, 'done');
  assert.equal(env.uploads.length, 2, 'fallback starts now, without waiting for cancellation backoff');
  assert.deepEqual(clone(env.uploads.flatMap(f => f.getAll('photo_id'))), clone(selection.entries.map(e => e.id)));
});
