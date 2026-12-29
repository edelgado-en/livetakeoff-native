const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { loader } = require('./schedulerHarness.cjs');
global.IS_REACT_ACT_ENVIRONMENT = true;
const response = (status, data) => new Response(JSON.stringify(data), { status });
const challenge = { mfa_required: true, challenge_token: 'opaque-challenge', masked_phone: '•••• 0123', enrollment: true, resend_after: 30 };

async function mount(fetch, initial = {}, page = 'app/login.tsx', platform = 'ios') {
  const stored = new Map(Object.entries(initial)), routes = [], owners = [], alerts = [];
  const router = { replace: p => routes.push(p), back() {} };
  const TextInput = p => React.createElement('input', p); TextInput.Icon = () => null;
  const load = loader({
    'expo-secure-store': { getItemAsync: async k => stored.get(k) || null, setItemAsync: async (k, v) => stored.set(k, v), deleteItemAsync: async k => stored.delete(k) },
    'react-native': { View: 'view', Text: 'text', Image: 'image', TouchableOpacity: 'button', ScrollView: 'scroll', Switch: 'switch', StyleSheet: { create: x => x }, Platform: { OS: platform }, Linking: {}, Alert: { alert: (...args) => alerts.push(args) } },
    'react-native-paper': { TextInput }, 'react-native-safe-area-context': { SafeAreaView: 'safe-area', useSafeAreaInsets: () => ({ bottom: 0 }) },
    'expo-router': { router, useRouter: () => router }, 'lottie-react-native': { default: () => React.createElement('loading') }, 'react-native-toast-message': {},
    '../assets/logo_2618936_web.png': 1, '../assets/animations/progress-bar.json': {}, '../utils/photoUploadQueue': { photoUploadQueue: { setOwner: async id => owners.push(id) } },
  }, { fetch, Error, setInterval, clearInterval, ...(process.env.MFA_QA_API ? { __DEV__: true, process: { env: { EXPO_PUBLIC_API_BASE_URL: process.env.MFA_QA_API + '/api' } } } : {}) });
  const { AuthProvider, AuthContext } = load('providers/AuthProvider.tsx');
  const Screen = load(page).default; let auth, tree;
  function Capture() { auth = React.useContext(AuthContext); return React.createElement(Screen); }
  await act(async () => { tree = create(React.createElement(AuthProvider, null, React.createElement(Capture))); });
  const snapshot = () => JSON.stringify(tree.toJSON(), (key, value) => key === 'props'
    ? Object.fromEntries(Object.entries(value).filter(([, prop]) => prop === null || ['string', 'number', 'boolean'].includes(typeof prop))) : value);
  return { get auth() { return auth; }, stored, routes, owners, alerts, load,
    text: snapshot,
    waitForText: async expected => {
      const deadline = Date.now() + 5000;
      while (!snapshot().includes(expected) && Date.now() < deadline) {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
      }
      assert.ok(snapshot().includes(expected), `Waiting for ${expected}`);
    },
    waitForUser: async username => {
      const deadline = Date.now() + 5000;
      while (auth.currentUser?.username !== username && Date.now() < deadline) {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
      }
      assert.equal(auth.currentUser?.username, username);
    },
    waitForSignedOut: async () => {
      const deadline = Date.now() + 5000;
      while ((auth.authIsBootstrapping || auth.currentUser) && Date.now() < deadline) {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
      }
      assert.equal(auth.authIsBootstrapping, false);
      assert.equal(auth.currentUser, null);
      assert.equal(stored.size, 0);
    },
    field: async (label, value) => act(async () => tree.root.findByProps({ label }).props.onChangeText(value)),
    click: async label => { const b = tree.root.findAllByType('button').find(b => b.findAllByType('text').some(t => t.props.children === label)); assert.ok(b, label); assert.ok(!b.props.disabled); await act(async () => { await b.props.onPress(); }); },
    toggle: async value => act(async () => tree.root.findByType('switch').props.onValueChange(value)),
    close: () => act(async () => tree.unmount()),
  };
}

test('SMS login saves credentials immediately after valid verification', async () => {
  let attempts = 0;
  const app = await mount(async (url, options) => {
    if (url.endsWith('/token/web/')) return response(200, challenge);
    if (url.endsWith('/token/mfa/')) {
      attempts++; return attempts === 1 ? response(400, { detail: 'Invalid code' }) : response(200, { access: 'verified', refresh: 'refresh', recovery_codes: ['saved-once'] });
    }
    assert.equal(options.headers.Authorization, 'JWT verified');
    return response(200, { id: 13, access: { can_access_operations: true } });
  });
  try {
    await app.field('Username', 'fixture'); await app.field('Password', 'password'); await app.click('Login');
    assert.equal(app.stored.size, 0); assert.equal(app.auth.currentUser, null);
    await app.field('Verification code', '000000'); await app.click('Verify');
    assert.match(app.text(), /Invalid code/); assert.equal(app.stored.size, 0);
    await app.field('Verification code', '123456'); await app.click('Verify');
    assert.doesNotMatch(app.text(), /Save your recovery codes/);
    assert.equal(app.stored.get('accessToken'), 'verified'); assert.equal(app.auth.currentUser.id, 13); assert.deepEqual(app.routes, ['/jobs']);
  } finally { await app.close(); }
});

// Opt-in matrix uses fictional fixtures in the isolated API acceptance server.
// Actual login/provider/services run on both platform branches; native controls
// and SecureStore are adapters, so this does not replace physical-device QA.
for (const platform of ['ios', 'android']) for (const role of ['admin', 'manager', 'coordinator', 'mixed', 'scheduler']) for (const required of [false, true]) {
  test(`${platform} ${role}: MFA ${required ? 'enabled' : 'disabled'} login, restore, refresh and logout`, { skip: !process.env.MFA_LOGIN_MATRIX }, async () => {
    const base = process.env.MFA_QA_API;
    assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
    const username = `mfa-login-${platform}-${role}-${required ? 'on' : 'off'}`;
    const landing = role === 'scheduler' ? '/scheduler' : '/jobs';
    const requests = [];
    const transport = (url, options) => { requests.push(url); return fetch(url, options); };
    const signIn = async (app, mfaRequired) => {
      await app.field('Username', username); await app.field('Password', 'Fictional-MFA-Password!42'); await app.click('Login');
      if (mfaRequired) {
        assert.equal(app.stored.size, 0); assert.equal(app.auth.currentUser, null);
        assert.match(app.text(), /Verification code/);
        await app.field('Verification code', '000000'); await app.click('Verify');
        assert.match(app.text(), /invalid or expired/); assert.equal(app.stored.size, 0);
        await app.field('Verification code', '123456'); await app.click('Verify');
      } else assert.doesNotMatch(app.text(), /Verification code|Set up SMS/);
      await app.waitForUser(username);
      assert.equal(app.routes.at(-1), landing);
      assert.ok(app.stored.get('accessToken')); assert.ok(app.stored.get('refreshToken'));
      assert.doesNotMatch(app.text(), /recovery codes/);
    };
    let app = await mount(transport, {}, 'app/login.tsx', platform);
    try {
      await app.field('Username', username); await app.field('Password', 'incorrect-password'); await app.click('Login');
      assert.equal(app.stored.size, 0); assert.equal(app.auth.currentUser, null); assert.equal(app.alerts[0][0], 'Login Failed');
      await signIn(app, required);
      const id = app.auth.currentUser.id;
      if (role === 'mixed' || role === 'scheduler') assert.equal(app.auth.currentUser.isInternalCoordinator, true);
      if (!required) assert.equal(requests.filter(url => url.endsWith('/token/mfa/')).length, 0);
      let saved = Object.fromEntries(app.stored);
      await app.close(); app = null;

      const beforeRestore = requests.length;
      app = await mount(transport, saved, 'app/login.tsx', platform);
      await app.waitForUser(username);
      assert.equal(requests.slice(beforeRestore).filter(url => url.includes('/token/')).length, 0);
      await app.close(); app = null;

      // An invalid access token exercises the API's 401 -> real refresh path.
      app = await mount(transport, { ...saved, accessToken: 'invalid-acceptance-access' }, 'app/login.tsx', platform);
      await app.waitForUser(username);
      assert.ok(requests.some(url => url.endsWith('/token/refresh/')));
      assert.notEqual(app.stored.get('accessToken'), 'invalid-acceptance-access');
      saved = Object.fromEntries(app.stored);
      await act(async () => app.auth.logout());
      await app.waitForSignedOut();
      assert.equal(app.owners.at(-1), null);
      await app.close(); app = null;

      // Check both rollout transitions against real session revocation.
      if (role === 'mixed') {
        const adminLogin = await fetch(base + '/api/token/web/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'mfa-qa-admin', password: 'Fictional-MFA-Password!42' }) });
        const adminTokens = await adminLogin.json(); assert.ok(adminTokens.access);
        const changed = await fetch(`${base}/api/mfa/users/${id}/`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `JWT ${adminTokens.access}` }, body: JSON.stringify({ required: !required, phone_number: '+12025550123' }) });
        assert.equal(changed.status, 200);
        app = await mount(transport, saved, 'app/login.tsx', platform);
        await app.waitForSignedOut();
        await signIn(app, !required);
      }
    } finally { if (app) await app.close(); }
  });
}

test('SMS failure and cancellation do not bypass the API challenge', async () => {
  const app = await mount(async (url, options) => {
    if (url.endsWith('/token/web/')) return response(200, { ...challenge, enrollment: false, delivery_error: 'Texts unavailable' });
    if (url.endsWith('/token/mfa/')) { const body = JSON.parse(options.body); assert.equal(body.recovery, undefined); assert.equal(body.code, '123456'); return response(200, { access: 'verified', refresh: 'refresh' }); }
    return response(200, { id: 14, isProjectManager: true, access: { can_access_scheduler: true, can_access_operations: false } });
  });
  try {
    await app.field('Username', 'fixture'); await app.field('Password', 'password'); await app.click('Login');
    await app.click('Back to sign in'); assert.equal(app.stored.size, 0);
    await app.field('Password', 'password'); await app.click('Login');
    assert.doesNotMatch(app.text(), /Use a recovery code/);
    assert.match(app.text(), /Contact an admin to reset MFA/);
    await app.field('Verification code', '123456'); await app.click('Verify');
    assert.equal(app.auth.currentUser.id, 14); assert.deepEqual(app.routes, ['/scheduler']);
  } finally { await app.close(); }
});

test('revoked active sessions clear native authorization and pause photo ownership', async () => {
  let revoked = false;
  const app = await mount(async () => revoked ? response(401, { detail: 'MFA required' }) : response(200, { id: 1 }), { accessToken: 'old', refreshToken: 'old-refresh' }, 'app/security.tsx');
  try {
    revoked = true;
    await act(async () => { await assert.rejects(app.load('services/httpService.ts').request('/mfa/me/')); });
    assert.equal(app.auth.currentUser, null); assert.equal(app.auth.token, null); assert.equal(app.stored.size, 0); assert.deepEqual(app.owners, [null]);
  } finally { await app.close(); }
});

for (const platform of ['ios', 'android']) test(`${platform} admin enables, resets and disables MFA using the existing session`, async () => {
  const writes = [];
  const app = await mount(async (url, options) => {
    if (url.endsWith('/users/me')) return response(200, { id: 1, username: 'admin' });
    if (url.endsWith('/mfa/me/')) return response(200, { can_manage: true, required: false });
    if (url.includes('/mfa/users/?')) return response(200, { results: [{ id: 42, name: 'Fictional Manager', username: 'manager', required: false }] });
    assert.ok(!url.includes('/token/'), 'changing settings must not trigger login or SMS verification');
    if (options.method === 'PATCH') { assert.equal(options.headers.Authorization, 'JWT old'); const payload = JSON.parse(options.body); writes.push(payload); return response(200, { eligible: true, ...payload }); }
    return response(200, { eligible: true, required: false, phone_number: '+12025550123' });
  }, { accessToken: 'old' }, 'app/security.tsx', platform);
  try {
    await app.field('Name or username', 'manager'); await app.click('Search users'); await app.click('Fictional Manager');
    await app.waitForText('Require SMS verification');
    await app.toggle(true);
    assert.match(app.text(), /MFA phone number \(\+country code\)/);
    assert.match(app.text(), /Spaces and dashes are allowed/);
    await app.click('Save MFA settings');
    assert.deepEqual(writes, [{ required: true, phone_number: '+12025550123' }]); assert.match(app.text(), /MFA settings saved/);
    assert.doesNotMatch(app.text(), /Your password|Confirm and save|Verification code/);
    await app.click('Reset MFA');
    assert.deepEqual(writes[1], { required: true, phone_number: '+12025550123', reset: true });
    await app.toggle(false); await app.click('Save MFA settings');
    assert.deepEqual(writes[2], { required: false, phone_number: '+12025550123' });
    assert.deepEqual(app.owners, [], 'MFA administration must not pause uploads');
    assert.equal(app.stored.get('accessToken'), 'old');
  } finally { await app.close(); }
});

test('non-admin security page never presents management controls', async () => {
  const app = await mount(async url => response(200, url.endsWith('/users/me') ? { id: 42 } : { can_manage: false, required: true, masked_phone: '•••• 0123' }), { accessToken: 'verified' }, 'app/security.tsx');
  try { assert.doesNotMatch(app.text(), /Manage user MFA|Search users/); assert.match(app.text(), /Contact an admin to reset MFA/); assert.doesNotMatch(app.text(), /recovery codes/); }
  finally { await app.close(); }
});

test('native login against isolated real API and PostgreSQL', { skip: !process.env.MFA_QA_API }, async () => {
  assert.match(process.env.MFA_QA_API, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  const app = await mount(fetch);
  try {
    await app.field('Username', 'mfa-qa-native'); await app.field('Password', 'Fictional-MFA-Password!42'); await app.click('Login');
    assert.equal(app.stored.size, 0); await app.field('Verification code', '123456'); await app.click('Verify');
    assert.doesNotMatch(app.text(), /Save your recovery codes/);
    await app.waitForUser('mfa-qa-native');
    assert.equal(app.auth.currentUser.username, 'mfa-qa-native'); assert.ok(app.stored.get('accessToken')); assert.deepEqual(app.routes, ['/jobs']);
  } finally { await app.close(); }
});

for (const platform of ['ios', 'android']) test(`${platform} MFA management against isolated real API and PostgreSQL`, { skip: !process.env.MFA_QA_API }, async () => {
  assert.match(process.env.MFA_QA_API, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  const login = await fetch(process.env.MFA_QA_API + '/api/token/web/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'mfa-qa-admin', password: 'Fictional-MFA-Password!42' }) });
  assert.equal(login.status, 200);
  const tokens = await login.json();
  assert.ok(tokens.access);
  let verificationRequests = 0;
  const app = await mount((url, options) => { if (url.includes('/token/')) verificationRequests++; return fetch(url, options); }, { accessToken: tokens.access, refreshToken: tokens.refresh }, 'app/security.tsx', platform);
  try {
    await app.waitForText('Name or username');
    await app.field('Name or username', 'mfa-qa-target'); await app.click('Search users'); await app.click('Fictional Target');
    await app.waitForText('Require SMS verification');
    await app.toggle(true);
    assert.match(app.text(), /MFA phone number \(\+country code\)/);
    assert.match(app.text(), /Spaces and dashes are allowed/);
    await app.click('Save MFA settings');
    assert.match(app.text(), /MFA settings saved/);
    await app.click('Reset MFA');
    assert.match(app.text(), /Required · awaiting first verification/);
    await app.toggle(false); await app.click('Save MFA settings');
    assert.match(app.text(), /Not required/);
    assert.equal(verificationRequests, 0);
    assert.deepEqual(app.owners, []);
  } finally { await app.close(); }
});
