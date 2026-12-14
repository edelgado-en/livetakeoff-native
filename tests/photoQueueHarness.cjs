const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { randomUUID } = require('node:crypto');
const clone = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function setup({ native = true, failCopy = false, prepareGate, failUpload = false, failNative = false } = {}) {
  const records = new Map(), saved = new Map(), files = new Map(), sent = [], uploads = [];
  let owner = '', now = Date.now();
  let rejected = false;
  class Form { constructor() { this.values = []; } append(k, v) { this.values.push([k, v]); } getAll(k) { return this.values.filter(([key]) => key === k).map(([, v]) => v); } }
  const nativeModule = native ? {
    setOwner: async value => { if (value !== owner) records.clear(); owner = value; },
    enqueue: async (id, json) => { if (failNative) throw new Error('native unavailable'); const data = JSON.parse(json); sent.push({ id, ...data }); records.set(id, { id, state: 'queued' }); },
    cancel: async id => { records.delete(id); },
    forget: async id => { records.delete(id); },
  } : null;
  const store = {
    load: async account => clone(saved.get(account) || []),
    save: async (account, selections) => { saved.set(account, clone(selections)); },
    copy: async (id, name, uri) => { if (failCopy) throw new Error('disk full'); const out = `file:///saved/${id}/${name}`; files.set(out, uri); return out; },
    remove: async id => { [...files.keys()].filter(uri => uri.includes(id)).forEach(uri => files.delete(uri)); },
  };
  const http = {
    get: async (_url, options) => { options.assertActive?.(); return { upload_protocol: 1, max_photos: 25, photo_count: 0 }; },
    post: async (_url, form, options) => {
      options.assertActive?.(); uploads.push(form);
      if (failUpload && !rejected) { rejected = true; throw new Error('Network request failed'); }
      return { upload_protocol: 1, acknowledged_photo_ids: form.getAll('photo_id'), photos: form.getAll('photo_id').map(id => ({ id, image: `https://example.test/${id}.jpg` })) };
    },
  };
  const mocks = {
    '../services/sessionStorage': { getItemAsync: async () => 'test-token' },
    '../services/httpService': { default: http, API_BASE_URL: 'https://example.test/api' },
    '../modules/job-photo-transfer': { nativePhotoTransfer: nativeModule, nativeUploadResults: async () => clone([...records.values()]) },
    './photoQueueStore': { photoQueueStore: store },
    './photoUpload': {
      PHOTO_BATCH_SIZE: 5,
      createPhotoSelection: photos => ({ id: randomUUID(), entries: photos.map(original => ({ id: randomUUID(), original: { ...original }, done: false })) }),
      preparePhoto: async entry => { if (prepareGate) await prepareGate; entry.prepared = { uri: `file:///compressed/${entry.id}.jpg`, name: `${entry.id}.jpg`, type: 'image/jpeg' }; },
      uploadErrorStatus: error => { const match = error.message.match(/HTTP error: (\d+)/); return match ? Number(match[1]) : undefined; },
    },
  };
  const compiled = ts.transpileModule(fs.readFileSync('utils/photoUploadQueue.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: false } }).outputText;
  const module = { exports: {} };
  class Clock extends Date { static now() { return now; } }
  vm.runInNewContext(compiled, { module, exports: module.exports, require: name => mocks[name], FormData: Form, AbortController, setTimeout, clearTimeout, console, Date: Clock });
  const queue = new module.exports.PhotoUploadQueue();
  return { nativeModule, queue, Queue: module.exports.PhotoUploadQueue, records, saved, files, sent, uploads, store, http, advance: () => { now += 31000; } };
}
const photos = count => Array.from({ length: count }, (_, i) => ({ uri: `file:///gallery/${i}.jpg`, name: `${i}.jpg`, type: 'image/jpeg', takenAt: '2026-12-08T09:15:00' }));
async function idle(queue) { for (let i = 0; i < 100 && queue.running; i++) await tick(); assert.equal(queue.running, false, 'queue finishes its JS work'); }
async function add(env, count = 6) { await env.queue.setOwner('11'); await env.queue.enqueue('41', 'NTEST', photos(count)); await idle(env.queue); return env.queue.selections[0]; }


module.exports = { setup, photos, idle, add, clone, tick };
