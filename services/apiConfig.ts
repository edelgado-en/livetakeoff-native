const development = typeof __DEV__ !== 'undefined' && __DEV__;
export const isStaging = process.env.EXPO_PUBLIC_LTO_STAGING === 'true';

const stagingApi = process.env.EXPO_PUBLIC_LTO_STAGING_API_URL;
const stagingScheduler = process.env.EXPO_PUBLIC_LTO_STAGING_SCHEDULER_URL;

if (isStaging && (!stagingApi || !stagingScheduler)) {
  throw new Error('LiveTakeoff staging configuration is incomplete.');
}

export const API_BASE_URL = isStaging
  ? stagingApi!
  : (development && process.env.EXPO_PUBLIC_API_BASE_URL) || 'https://api-livetakeoff.herokuapp.com/api';

export const SCHEDULER_WEB_URL = isStaging
  ? stagingScheduler!
  : (development && process.env.EXPO_PUBLIC_SCHEDULER_WEB_URL) || 'https://www.livetakeoff.com/native/scheduler';
