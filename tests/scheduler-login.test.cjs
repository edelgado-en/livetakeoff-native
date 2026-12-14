// Exercise the actual login screen, provider, services and landing policy.
// Native controls/storage are test boundaries; device keyboard/navigation still
// require TestFlight/Android acceptance. Optional HTTP uses isolated QA only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { loader } = require('./schedulerHarness.cjs');
global.IS_REACT_ACT_ENVIRONMENT = true;
const response = (status, data) => new Response(JSON.stringify(data), { status });
const base = process.env.SCHEDULER_QA_API;
if (base && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) {
  throw new Error('Only an isolated localhost API is permitted.');
}

async function screen(fetch, apiBase) {
  const stored = new Map(), routes = [], alerts = [];
  const router = { replace: path => routes.push(path), push: path => routes.push(path) };
  const TextInput = props => React.createElement('input', props);
  TextInput.Icon = () => null;
  const load = loader({
    'expo-secure-store': {
      getItemAsync: async key => stored.get(key) || null,
      setItemAsync: async (key, value) => stored.set(key, value),
      deleteItemAsync: async key => stored.delete(key),
    },
    'react-native': {
      View: 'view', Text: 'text', Image: 'image', TouchableOpacity: 'button', ScrollView: 'scroll',
      StyleSheet: { create: value => value }, Linking: {},
      Alert: { alert: (...args) => alerts.push(args) },
    },
    'react-native-paper': { TextInput },
    'react-native-safe-area-context': { SafeAreaView: 'safe-area', useSafeAreaInsets: () => ({ bottom: 0 }) },
    'expo-router': { router, useRouter: () => router },
    'lottie-react-native': () => React.createElement('loading'),
    'react-native-toast-message': {},
    '../assets/logo_2618936_web.png': 1,
    '../assets/animations/progress-bar.json': {},
    '../utils/photoUploadQueue': { photoUploadQueue: { setOwner: async () => {} } },
  }, {
    fetch,
    ...(apiBase ? { __DEV__: true, process: { env: { EXPO_PUBLIC_API_BASE_URL: apiBase } } } : {}),
  });
  const { AuthProvider, AuthContext } = load('providers/AuthProvider.tsx');
  const Login = load('app/login.tsx').default;
  let auth, tree;
  function Capture() { auth = React.useContext(AuthContext); return React.createElement(Login); }
  await act(async () => { tree = create(React.createElement(AuthProvider, null, React.createElement(Capture))); });
  return {
    get auth() { return auth; }, stored, routes, alerts,
    async submit(username, password) {
      await act(async () => {
        tree.root.findByProps({ label: 'Username' }).props.onChangeText(username);
        tree.root.findByProps({ label: 'Password' }).props.onChangeText(password);
      });
      const button = tree.root.findAllByType('button').find(node =>
        node.findAllByType('text').some(text => text.props.children === 'Login'));
      assert.ok(button, 'login action is visible');
      await act(async () => { await button.props.onPress(); });
    },
    inputValue: label => tree.root.findByProps({ label }).props.value,
    text: () => JSON.stringify(tree.toJSON()),
    close: () => act(async () => tree.unmount()),
  };
}

for (const [name, user, landing] of [
  ['Scheduler Only PM', { isProjectManager: true, access: { can_access_scheduler: true, can_access_operations: false } }, '/scheduler'],
  ['full-access PM', { isProjectManager: true, access: { can_access_scheduler: true, can_access_operations: true } }, '/jobs'],
  ['mixed coordinator/PM', { isProjectManager: true, isInternalCoordinator: true, access: { can_access_scheduler: true, can_access_operations: true } }, '/jobs'],
  ['restricted review account', { isProjectManager: true, access: { can_access_scheduler: false, can_access_operations: false } }, '/module-access'],
  ['existing customer', { isCustomer: true, access: { can_access_scheduler: false, can_access_operations: true } }, '/jobs'],
]) {
  test(`login button routes ${name} only after the authenticated profile loads`, async () => {
    const requests = [];
    const app = await screen(async (url, options) => {
      requests.push(url);
      if (url.endsWith('/token/web/')) {
        assert.deepEqual(JSON.parse(options.body), { username: 'fictional', password: 'local-password' });
        return response(200, { access: 'access', refresh: 'refresh' });
      }
      assert.equal(options.headers.Authorization, 'JWT access');
      assert.deepEqual(app.routes, []);
      return response(200, { id: 31, ...user });
    });
    try {
      await app.submit('fictional', 'local-password');
      assert.equal(app.auth.currentUser.id, 31);
      assert.deepEqual(app.routes, [landing]);
      assert.equal(app.stored.get('refreshToken'), 'refresh');
      assert.equal(requests.length, 2);
      assert.deepEqual(app.alerts, []);
    } finally { await app.close(); }
  });
}

test('failed sign-in stays on the form without creating a session', async () => {
  const app = await screen(async () => response(401, { detail: 'No active account found' }));
  try {
    await app.submit('fictional', 'incorrect');
    assert.equal(app.auth.currentUser, null);
    assert.equal(app.stored.size, 0);
    assert.deepEqual(app.routes, []);
    assert.equal(app.alerts[0][0], 'Login Failed');
    assert.equal(app.inputValue('Username'), 'fictional');
  } finally { await app.close(); }
});

test('customer recovery notice remains signed out and does not enter Scheduler', async () => {
  const app = await screen(async () => response(403, {
    code: 'customer_reactivation_required', title: 'Reactivate your account',
    message: 'Check your email.', primary_email: 'fictional@example.invalid', delivery: 'sent',
  }));
  try {
    await app.submit('fictional', 'local-password');
    assert.equal(app.auth.currentUser, null);
    assert.equal(app.stored.size, 0);
    assert.deepEqual(app.routes, []);
    assert.match(app.text(), /Back to sign in/);
    assert.match(app.text(), /Check your email/);
  } finally { await app.close(); }
});

test('actual login screen and provider use real API policy for all QA roles', { skip: !base }, async () => {
  for (const [role, landing] of [
    ['only', '/scheduler'], ['plus', '/jobs'], ['mixed', '/jobs'],
    ['coordinator', '/scheduler'], ['external', '/jobs'], ['disabled', '/jobs'],
  ]) {
    const app = await screen(fetch, base + '/api');
    try {
      await app.submit('qa-scheduler-' + role, 'Scheduler-Local-47!');
      assert.ok(app.auth.currentUser, role);
      assert.deepEqual(app.routes, [landing], role);
      assert.deepEqual(app.alerts, [], role);
      assert.ok(app.stored.has('accessToken'), role);
      await act(async () => { await app.auth.logout(); });
      assert.equal(app.auth.currentUser, null);
      assert.equal(app.stored.size, 0);
    } finally { await app.close(); }
  }
});
