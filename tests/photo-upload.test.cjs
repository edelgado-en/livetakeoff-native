const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
let sequence = 0;
function load({ failCompression = false, upload = async (_url, form) => ({ upload_protocol: 1, acknowledged_photo_ids: form.getAll('photo_id') }) } = {}) {
  const releases = [], resizes = [];
  const image = { width: 4032, height: 3024, release: () => releases.push('image'), saveAsync: async options => {
    assert.deepEqual(JSON.parse(JSON.stringify(options)), { format: 'jpeg', compress: 0.7 });
    return { uri: 'file:///compressed.jpg' };
  } };
  const manipulator = { manipulate: () => ({ resize: dimensions => resizes.push(dimensions), release: () => releases.push('context'), renderAsync: async () => {
    if (failCompression) throw new Error('decoder failed');
    return image;
  } }) };
  const module = { exports: {} };
  const mocks = {
    'expo-image-manipulator': { ImageManipulator: manipulator, SaveFormat: { JPEG: 'jpeg' } },
    'expo-crypto': { randomUUID: () => `id-${++sequence}` },
    '../services/httpService': { default: { get: async () => ({ upload_protocol: 1, max_photos: 25, photo_count: 0 }), post: upload } },
  };
  const compiled = ts.transpileModule(fs.readFileSync('utils/photoUpload.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: false } }).outputText;
  class Form { constructor() { this.entries = []; } append(k,v) { this.entries.push([k,v]); } getAll(k) { return this.entries.filter(([key]) => key === k).map(([,value]) => value); } get(k) { return this.getAll(k)[0]; } }
  vm.runInNewContext(compiled, { module, exports: module.exports, require: name => mocks[name], FormData: Form, AbortController, setTimeout: (fn, delay) => delay < 90000 ? setTimeout(fn, 0) : 1, clearTimeout, console });
  return { ...module.exports, releases, resizes };
}

test('native conversion limits the long edge, uses JPEG q70, and releases image memory', async () => {
  const lib = load();
  const entry = lib.createPhotoSelection([{ uri: 'file:///original.heic' }]).entries[0];
  await lib.preparePhoto(entry);
  assert.equal(entry.prepared.type, 'image/jpeg');
  assert.equal(lib.resizes[0].width, 1600);
  assert.equal(lib.releases.length, 4);
});

test('failed native decode preserves original metadata for correct upload MIME and releases context', async () => {
  const lib = load({ failCompression: true });
  const entry = lib.createPhotoSelection([{ uri: 'file:///photo.HEIC', name: 'photo.HEIC', type: 'image/heic' }]).entries[0];
  await lib.preparePhoto(entry);
  assert.equal(entry.prepared.uri, 'file:///photo.HEIC');
  assert.equal(entry.prepared.type, 'image/heic');
  assert.equal(entry.fallback, true);
  assert.equal(lib.releases.length, 1);
});

test('native upload retries identical batches after network loss and keeps one session', async () => {
  const calls = [];
  let failed = false;
  const lib = load({ upload: async (_url, form) => {
    calls.push(form);
    if (!failed) { failed = true; throw new Error('Network request failed'); }
    return { upload_protocol: 1, acknowledged_photo_ids: form.getAll('photo_id') };
  } });
  const selection = lib.createPhotoSelection(Array.from({ length: 6 }, (_, i) => ({ uri: `file:///photo${i}.jpg`, takenAt: '2026-11-30T12:00:00' })));
  const statuses = [];
  await lib.uploadPhotoSelection(1, selection, message => statuses.push(message));
  assert.deepEqual(calls.map(form => form.getAll('photo').length), [5, 5, 1]);
  assert.deepEqual(calls[0].getAll('photo_id'), calls[1].getAll('photo_id'));
  assert.equal(new Set(calls.map(form => form.get('upload_session'))).size, 1);
  assert.equal(statuses.at(-1), 'Uploaded 6/6 photos');
  assert.ok(selection.entries.every(entry => entry.done));
});

test('native upload does not retry a photo-limit rejection and retains failed entries', async () => {
  let count = 0;
  const lib = load({ upload: async () => { count++; throw new Error('HTTP error: 406 limit'); } });
  const selection = lib.createPhotoSelection([{ uri: 'file:///photo.jpg' }]);
  await assert.rejects(lib.uploadPhotoSelection(1, selection, () => {}), /406/);
  assert.equal(count, 1);
  assert.equal(selection.entries[0].done, false);
});

test('capture time preserves EXIF wall time and offset without retaining GPS', () => {
  const lib = load();
  assert.equal(lib.captureTime({ DateTimeOriginal: '2026:11:30 12:20:00', GPSLatitude: 55 }), '2026-11-30T12:20:00');
  assert.equal(lib.captureTime({ DateTimeOriginal: '2026:11:30 12:20:00', OffsetTimeOriginal: '-05:00' }), '2026-11-30T12:20:00-05:00');
});

test('invalid EXIF offsets are omitted so capture metadata cannot reject valid proof', () => {
  const lib = load();
  assert.equal(lib.captureTime({ DateTimeOriginal: '2026:11:30 12:20:00', OffsetTimeOriginal: '+99:99' }), '2026-11-30T12:20:00');
});

test('saving a queue copy cannot mutate the caller’s gallery selection', () => {
  const lib = load(); const original = { uri: 'file:///gallery/proof.jpg' };
  const selection = lib.createPhotoSelection([original]);
  selection.entries[0].original.uri = 'file:///saved/proof.jpg';
  assert.equal(original.uri, 'file:///gallery/proof.jpg');
});
