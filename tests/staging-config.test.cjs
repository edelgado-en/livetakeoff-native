const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./schedulerHarness.cjs');

const env = {
  EXPO_PUBLIC_LTO_STAGING: 'true',
  EXPO_PUBLIC_LTO_STAGING_API_URL: 'https://qa-api.example.invalid/api',
  EXPO_PUBLIC_LTO_STAGING_SCHEDULER_URL: 'https://qa-web.example.invalid/native/scheduler',
};

test('store staging routes both network paths and isolates stored auth tokens', async () => {
  const tokens = new Map([['accessToken', 'production-token']]);
  const load = loader({ 'expo-secure-store': {
    getItemAsync: async key => tokens.get(key) ?? null,
    setItemAsync: async (key, value) => { tokens.set(key, value); },
    deleteItemAsync: async key => { tokens.delete(key); },
  } }, { process: { env } });
  const config = load('services/apiConfig.ts');
  const bridge = load('utils/schedulerBridge.ts');
  const session = load('services/sessionStorage.ts');
  assert.equal(config.API_BASE_URL, env.EXPO_PUBLIC_LTO_STAGING_API_URL);
  assert.ok(bridge.isSchedulerPage(env.EXPO_PUBLIC_LTO_STAGING_SCHEDULER_URL));
  assert.equal(bridge.isSchedulerPage('https://www.livetakeoff.com/native/scheduler'), false);
  assert.equal(await session.getItemAsync('accessToken'), null);
  await session.setItemAsync('accessToken', 'qa-token');
  assert.equal(await session.getItemAsync('accessToken'), 'qa-token');
  await session.deleteItemAsync('accessToken');
  assert.equal(tokens.get('accessToken'), 'production-token');
});

test('build rejects missing URLs and the known production and operational staging URLs', () => {
  const configure = require('../app.config');
  const prior = { ...process.env };
  const configureWith = options => {
    for (const key of [...Object.keys(env), 'EAS_BUILD_PROFILE']) delete process.env[key];
    Object.assign(process.env, options);
    return configure({ config: { name: 'LiveTakeoff' } });
  };
  try {
    assert.equal(configureWith({}).name, 'LiveTakeoff');
    assert.throws(() => configureWith({ EAS_BUILD_PROFILE: 'staging-store' }), /dedicated synthetic/);
    for (const blocked of [
      'https://api-livetakeoff.herokuapp.com/api',
      'https://api-livetakeoff-staging-0f86f7f4ab92.herokuapp.com/api',
    ]) {
      assert.throws(() => configureWith({ ...env, EXPO_PUBLIC_LTO_STAGING_API_URL: blocked }), /dedicated synthetic/);
    }
    assert.equal(configureWith({ ...env, EAS_BUILD_PROFILE: 'staging-store' }).name, 'LiveTakeoff Staging');
    assert.throws(() => configureWith({ ...env, EAS_BUILD_PROFILE: 'production' }), /dedicated synthetic/);
  } finally {
    for (const key of [...Object.keys(env), 'EAS_BUILD_PROFILE']) {
      if (typeof prior[key] === 'string') process.env[key] = prior[key];
      else delete process.env[key];
    }
  }
});
