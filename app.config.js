const stagingProfiles = new Set(['staging-preview', 'staging-store', 'staging-simulator']);
const sharedApi = 'api-livetakeoff-staging-0f86f7f4ab92.herokuapp.com';
const sharedWeb = 'livetakeoff-staging.netlify.app';

function dedicatedUrl(value, pathname, excludedHost) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.pathname === pathname
      && !url.username && !url.password && !url.search && !url.hash && !url.port
      && !/(^|\.)livetakeoff\.com$/i.test(url.hostname)
      && url.hostname !== 'api-livetakeoff.herokuapp.com'
      && url.hostname !== excludedHost;
  } catch {
    return false;
  }
}

module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE;
  const staging = process.env.EXPO_PUBLIC_LTO_STAGING === 'true';
  if (!staging && !stagingProfiles.has(profile)) return config;

  if (profile === 'production' || !staging
      || !dedicatedUrl(process.env.EXPO_PUBLIC_LTO_STAGING_API_URL, '/api', sharedApi)
      || !dedicatedUrl(process.env.EXPO_PUBLIC_LTO_STAGING_SCHEDULER_URL, '/native/scheduler', sharedWeb)) {
    throw new Error('Staging builds require dedicated synthetic API and Scheduler URLs.');
  }

  return { ...config, name: 'LiveTakeoff Staging' };
};
