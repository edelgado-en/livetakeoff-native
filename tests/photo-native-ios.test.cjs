// Exercises the production Swift transfer engine over real localhost HTTP.
// Only the Expo bridge, storage location and OS session configuration are replaced.
// This cannot validate iOS background scheduling or screen-lock behavior.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createHash, randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

test('Swift serializes batches and retries interrupted uploads with identical multipart bytes', { skip: process.platform !== 'darwin', timeout: 120000 }, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lto-swift-photo-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = fs.readFileSync('modules/job-photo-transfer/ios/JobPhotoTransferModule.swift', 'utf8');
  let engine = source.slice(source.indexOf('// Mutable transfer state'));
  engine = engine.replace('UserDefaults.standard', 'TestDefaults.shared')
    .replace('FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]', 'URL(fileURLWithPath: ProcessInfo.processInfo.environment["LTO_NATIVE_TEST_DIRECTORY"]!)')
    .replace('URLSessionConfiguration.background(withIdentifier: Self.identifier)', 'URLSessionConfiguration.ephemeral')
    // More than one HTTP connection is available: the engine must enforce serialization.
    .replace('configuration.httpMaximumConnectionsPerHost = 1', 'configuration.httpMaximumConnectionsPerHost = 6')
    .replace('30 * pow(2, Double(retries))', '0.01 * pow(2, Double(retries))');
  const bridge = `import Foundation
final class TestDefaults {
  static let shared = TestDefaults()
  private let file = URL(fileURLWithPath: ProcessInfo.processInfo.environment["LTO_NATIVE_TEST_DIRECTORY"]!).appendingPathComponent("owner.json")
  func string(forKey key: String) -> String? {
    guard let data = try? Data(contentsOf: file), let values = (try? JSONSerialization.jsonObject(with: data)) as? [String: String] else { return nil }
    return values[key]
  }
  func set(_ value: String, forKey key: String) { try! JSONSerialization.data(withJSONObject: [key: value]).write(to: file) }
}
final class Promise: @unchecked Sendable {
  let semaphore = DispatchSemaphore(value: 0)
  var value: Any?
  var error: Error?
  func resolve(_ value: Any? = nil) { self.value = value; semaphore.signal() }
  func reject(_ error: Error) { self.error = error; semaphore.signal() }
  func wait() throws -> Any? {
    guard semaphore.wait(timeout: .now() + 10) == .success else { throw NSError(domain: "Test bridge timeout", code: 1) }
    if let error { throw error }; return value
  }
}
`;
  const driver = `
let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
let fixture = try JSONSerialization.jsonObject(with: data) as! [String: Any]
let batches = fixture["batches"] as! [[String: Any]]
let mode = fixture["mode"] as? String ?? "normal"
let owner = Promise(); PhotoTransfers.shared.setOwner("test-owner", owner); _ = try owner.wait()
if mode != "resume" {
  for batch in batches {
    let payload = try JSONSerialization.data(withJSONObject: batch["request"]!)
    try PhotoTransfers.shared.enqueue(batch["id"] as! String, String(data: payload, encoding: .utf8)!)
  }
}
if mode == "stage" { Thread.sleep(forTimeInterval: 0.15); print("staged"); exit(0) }
if mode == "cancel" {
  let cancel = Promise(); PhotoTransfers.shared.cancel(batches[1]["id"] as! String, cancel); _ = try cancel.wait()
}
if mode == "signout" {
  let change = Promise(); PhotoTransfers.shared.setOwner("another-owner", change); _ = try change.wait()
  Thread.sleep(forTimeInterval: 0.2)
  let list = Promise(); PhotoTransfers.shared.list(list); print(try list.wait() as! String); exit(0)
}
let deadline = Date().addingTimeInterval(35)
var final: [[String: Any]] = []
while Date() < deadline {
  let list = Promise(); PhotoTransfers.shared.list(list)
  let text = try list.wait() as! String
  let records = try JSONSerialization.jsonObject(with: Data(text.utf8)) as! [[String: Any]]
  if records.count == batches.count && records.allSatisfy({ ["done", "failed"].contains($0["state"] as? String ?? "") }) {
    final = records; break
  }
  Thread.sleep(forTimeInterval: 0.025)
}
guard !final.isEmpty else { throw NSError(domain: "Uploads did not complete", code: 1) }
print(String(data: try JSONSerialization.data(withJSONObject: final), encoding: .utf8)!)
`;
  const swift = path.join(directory, 'main.swift'), binary = path.join(directory, 'transfers');
  fs.writeFileSync(swift, bridge + engine + driver);
  await exec('swiftc', ['-module-cache-path', path.join(directory, 'cache'), swift, '-o', binary], { timeout: 60000 });
  const attempts = new Map(), payloads = new Map(); let active = 0, peak = 0, phase = 'failures';
  const server = http.createServer(async (req, res) => {
    active++; peak = Math.max(peak, active);
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const form = await new Request('http://localhost/', { method: 'POST', headers: req.headers, body }).formData();
    const batch = Number(form.get('test_batch'));
    const count = (attempts.get(batch) || 0) + 1; attempts.set(batch, count);
    const hashes = payloads.get(batch) || []; hashes.push(createHash('sha256').update(body).digest('hex')); payloads.set(batch, hashes);
    await new Promise(resolve => setTimeout(resolve, phase === 'restart' ? 250 : 100));
    active--;
    if (phase === 'failures' && batch === 1 && count === 1) { req.socket.destroy(); return; }
    const status = phase !== 'failures' ? 201 : batch === 2 ? 403 : batch === 3 || (batch === 0 && count === 1) ? 499 : 201;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ upload_protocol: 1, acknowledged_photo_ids: form.getAll('photo_id'), photos: [] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const photo = path.join(directory, 'photo.jpg'); fs.writeFileSync(photo, 'saved test photo bytes');
  const batches = Array.from({ length: 5 }, (_, index) => ({ id: `${randomUUID()}-${index}`, request: {
    owner: 'test-owner', url: `http://127.0.0.1:${server.address().port}/upload/`, authorization: 'JWT test-only',
    fields: { test_batch: String(index), upload_session: randomUUID() },
    photos: [{ uri: `file://${photo}`, name: 'photo.jpg', type: 'image/jpeg', id: randomUUID(), takenAt: '2026-12-11T10:00:00' }],
  } }));
  const fixture = path.join(directory, 'fixture.json'); fs.writeFileSync(fixture, JSON.stringify({ batches }));
  const result = await exec(binary, [fixture], { env: { ...process.env, LTO_NATIVE_TEST_DIRECTORY: directory }, timeout: 45000 });
  const records = JSON.parse(result.stdout);
  if (peak === 0) t.diagnostic(JSON.stringify({ records, stderr: result.stderr }));
  assert.equal(peak, 1, 'only one request is in flight despite six available connections');
  assert.deepEqual([...attempts.entries()].sort(), [[0, 2], [1, 2], [2, 1], [3, 4], [4, 1]]);
  for (const hashes of payloads.values()) assert.equal(new Set(hashes).size, 1, 'native retries send exactly the same multipart file');
  assert.equal(records.filter(r => r.state === 'done').length, 3);
  assert.equal(records.find(r => r.id === batches[2].id).status, 403, 'permission failures are not retried');
  assert.equal(records.find(r => r.id === batches[3].id).status, 499, 'exhausted retries remain recoverable by the JS queue');
  assert.ok(records.every(r => r.request === undefined), 'credentials are never returned over the JS bridge');

  const run = async (mode, location) => {
    fs.mkdirSync(location, { recursive: true });
    fs.writeFileSync(fixture, JSON.stringify({ batches, mode }));
    return exec(binary, [fixture], { env: { ...process.env, LTO_NATIVE_TEST_DIRECTORY: location }, timeout: 45000 });
  };
  phase = 'restart'; attempts.clear(); payloads.clear(); peak = 0;
  const restartDirectory = path.join(directory, 'restart');
  await run('stage', restartDirectory);
  await new Promise(resolve => setTimeout(resolve, 300));
  const resumed = JSON.parse((await run('resume', restartDirectory)).stdout);
  assert.ok(resumed.every(r => r.state === 'done'), 'a fresh process resumes both queued and interrupted records from disk');
  assert.equal(peak, 1);
  for (const hashes of payloads.values()) assert.equal(new Set(hashes).size, 1, 'restart keeps the same multipart bytes');

  phase = 'cancel'; attempts.clear();
  const cancelled = JSON.parse((await run('cancel', path.join(directory, 'cancel'))).stdout);
  assert.equal(attempts.get(1), undefined, 'cancelling queued work prevents its request');
  assert.equal(cancelled.filter(r => r.state === 'done').length, 4);
  assert.equal(cancelled.find(r => r.id === batches[1].id).cancelled, true);

  phase = 'signout'; attempts.clear();
  const signoutDirectory = path.join(directory, 'signout');
  assert.deepEqual(JSON.parse((await run('signout', signoutDirectory)).stdout), [], 'new owner cannot see old uploads');
  assert.ok([...attempts.keys()].every(key => key === 0), 'sign-out stops later queued requests');
  for (const name of fs.readdirSync(path.join(signoutDirectory, 'JobPhotoTransfers')).filter(name => name.endsWith('.json'))) {
    const record = JSON.parse(fs.readFileSync(path.join(signoutDirectory, 'JobPhotoTransfers', name)));
    assert.equal(record.request, undefined, 'sign-out discards persisted authorization headers');
    assert.equal(record.state, 'failed');
  }
});
