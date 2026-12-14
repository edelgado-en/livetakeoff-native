const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./schedulerHarness.cjs');

function setup({ noticeRequired = false, permission = 'granted', loseResponse = false,
  requirePermission = false, canAskAgain = permission === 'undetermined', servicesEnabled = true } = {}) {
  const submissions = [];
  let locationReads = 0;
  let permissionRequests = 0;
  let settingsOpens = 0;
  let lost = false;
  const native = loader({
    'react-native': { Platform: { OS: 'android' }, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      Linking: { openSettings: async () => { settingsOpens++; } } },
    'expo-modules-core': { requireOptionalNativeModule: () => null },
    'expo-crypto': { randomUUID: () => '16f4625f-4930-4385-9a5f-35bdac2f40af' },
    'expo-secure-store': { getItemAsync: async () => 'test-access-token' },
    'react-native-toast-message': {}, 'expo-router': {},
    'expo-location': {
      Accuracy: { High: 4 },
      hasServicesEnabledAsync: async () => servicesEnabled,
      getForegroundPermissionsAsync: async () => ({ status: permission, granted: permission === 'granted', canAskAgain }),
      requestForegroundPermissionsAsync: async () => { permissionRequests++; return { status: 'denied', granted: false, canAskAgain }; },
      watchPositionAsync: async (_options, callback) => {
        locationReads++;
        callback({ coords: { latitude: 37.123456789, longitude: -122.25, accuracy: 9 }, mocked: true, timestamp: Date.now() });
        return { remove() {} };
      },
    },
  }, { fetch: async (_url, options) => {
    if (options.method === 'GET') return new Response(JSON.stringify({
      notice_required: noticeRequired, scheduled_entry_ids: [1], active_shift: null, location_permission_required: requirePermission,
    }));
    submissions.push(JSON.parse(options.body));
    if (loseResponse && !lost) { lost = true; throw new Error('Lost connection'); }
    return new Response(JSON.stringify({ action: 'clock_in', recorded_at: '2026-12-14T19:56:00Z' }));
  } });
  const state = { pending: null, submitting: false };
  const { executePunchRequest, executeLocationPermissionRequest, PUNCH_PATH } = native('services/scheduler-punch.ts');
  const options = { signal: new AbortController().signal, assertActive() {} };
  const send = data => executePunchRequest({ path: PUNCH_PATH, method: 'POST', data }, options, state);
  const read = () => executePunchRequest({ path: PUNCH_PATH, method: 'GET' }, options, state);
  return { send, read, submissions, requestPermission: () => executeLocationPermissionRequest(options),
    counts: () => [locationReads, permissionRequests], settingsOpens: () => settingsOpens,
    setPermission: value => { permission = value; } };
}

test('a lost response retries the identical punch without recapturing or showing coordinates to the web view', async () => {
  const app = setup({ loseResponse: true });
  await assert.rejects(app.send({ action: 'clock_in', schedule_entry_id: 1, location: { latitude: -1 } }), /Lost connection/);
  const visible = await app.read();
  assert.equal(JSON.stringify(visible.pending_punch), '{"action":"clock_in"}');
  await app.send({ retry: true });
  assert.deepEqual(app.counts(), [1, 0]);
  assert.deepEqual(app.submissions[0], app.submissions[1]);
  assert.deepEqual(app.submissions[0].location, { status: 'fix', latitude: '37.123457', longitude: '-122.250000', accuracy_m: '9.00', simulated: true });
  assert.equal((await app.read()).pending_punch, null);
});

test('denying the foreground prompt submits Location off without collecting a fix', async () => {
  const app = setup({ permission: 'undetermined' });
  await app.send({ action: 'clock_in', schedule_entry_id: 1 });
  assert.deepEqual(app.counts(), [0, 1]);
  assert.deepEqual(app.submissions[0].location, { status: 'location_off' });
});

test('the app never prompts before notice acceptance or for an unavailable shift action', async () => {
  for (const [config, entry] of [[{ noticeRequired: true }, 1], [{}, 2]]) {
    const app = setup(config);
    await assert.rejects(app.send({ action: 'clock_in', schedule_entry_id: entry }), error => error.status === 409);
    assert.deepEqual(app.counts(), [0, 0]);
    assert.equal(app.submissions.length, 0);
  }
});

test('required permission blocks a punch and requests access again only when supported', async () => {
  const app = setup({ permission: 'undetermined', requirePermission: true });
  await assert.rejects(app.send({ action: 'clock_in', schedule_entry_id: 1 }), error =>
    error.data.code === 'location_permission_required' && error.data.can_ask_again);
  assert.deepEqual(app.counts(), [0, 1]);
  assert.equal(app.submissions.length, 0);
  await app.requestPermission();
  assert.deepEqual(app.counts(), [0, 2]);
  assert.equal(app.settingsOpens(), 0);
});

test('an employee can enable permission in phone settings and then retry even without GPS', async () => {
  const app = setup({ permission: 'denied', canAskAgain: false, requirePermission: true, servicesEnabled: false });
  await assert.rejects(app.send({ action: 'clock_in', schedule_entry_id: 1 }), error =>
    error.data.code === 'location_permission_required' && !error.data.can_ask_again);
  await app.requestPermission();
  assert.deepEqual(app.counts(), [0, 0]);
  assert.equal(app.settingsOpens(), 1);
  assert.equal(app.submissions.length, 0);
  app.setPermission('granted');
  assert.equal((await app.read()).location_permission_granted, true);
  await app.send({ action: 'clock_in', schedule_entry_id: 1 });
  assert.deepEqual(app.submissions[0].location, { status: 'no_gps' });
});

test('permission granted with no usable GPS still sends a flagged punch', async () => {
  const app = setup({ requirePermission: true, servicesEnabled: false });
  await app.send({ action: 'clock_in', schedule_entry_id: 1 });
  assert.deepEqual(app.submissions[0].location, { status: 'no_gps' });
  assert.equal((await app.read()).location_permission_granted, true);
});
