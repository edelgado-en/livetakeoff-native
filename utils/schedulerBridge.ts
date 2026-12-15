import { SCHEDULER_WEB_URL } from '../services/apiConfig';

export const SCHEDULER_CHANNEL = 'lto.scheduler.v1';
export const SCHEDULER_PATH = '/native/scheduler';
export { SCHEDULER_WEB_URL };

export function isSchedulerPage(url: string, expected = SCHEDULER_WEB_URL): boolean {
  try {
    const actual = new URL(url), target = new URL(expected);
    return actual.origin === target.origin && actual.pathname.replace(/\/$/, '') === SCHEDULER_PATH &&
      !actual.username && !actual.password && (actual.protocol === 'https:' || (typeof __DEV__ !== 'undefined' && __DEV__ && actual.protocol === 'http:'));
  } catch { return false; }
}

export function schedulerRecoveryUrl(section: unknown, panel: unknown, timesheetWeek?: unknown): string | null {
  if (typeof section !== 'string' || !['overview', 'week', 'teams', 'employees', 'settings',
    'my-schedule', 'my-availability', 'my-coverage', 'timesheets', 'payroll', 'history'].includes(section)) return null;
  const url = new URL(SCHEDULER_WEB_URL);
  url.searchParams.set('section', section);
  if (panel === 'my-timesheets' || (section === 'my-schedule' && panel === 'time-tracking-settings')) {
    url.searchParams.set('panel', panel);
  }
  if (panel === 'my-timesheets' && typeof timesheetWeek === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(timesheetWeek)) {
    url.searchParams.set('timesheetWeek', timesheetWeek);
  }
  return url.href;
}

export function isSchedulerMessageSource(
  sourceUrl: string,
  topLevelUrl: string,
  platform: string,
  expected = SCHEDULER_WEB_URL,
): boolean {
  if (isSchedulerPage(sourceUrl, expected)) return true;
  if (platform !== 'android' || !isSchedulerPage(topLevelUrl, expected)) return false;
  // Android's WebMessageListener supplies the source origin, without the document path.
  const origin = new URL(expected).origin;
  return sourceUrl === origin || sourceUrl === `${origin}/`;
}

export type SchedulerMessage = {
  channel: typeof SCHEDULER_CHANNEL;
  kind: 'request' | 'export';
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  params?: Record<string, string | number | boolean | null>;
  data?: unknown;
};

// A closed list of Scheduler routes. No arbitrary URLs, credentials, headers,
// user administration, file paths, or provider callbacks may cross this bridge.
const routes = [
  /^(context|overview|candidates|coverage-candidates|weekly-hours|preferences|employees|teams|skills|locations|shift-definitions|availability-requests|coverage-requests|account-reviews)\/$/,
  /^plan\/(|(preview|publish-preview|publish|discard|date-options|clone-preview|clone)\/)$/,
  /^me\/(schedule\/|availability\/(|date-options\/))$/,
  /^employees\/[1-9]\d*\/(schedule|availability|profile|hours-policy)\/$/,
  /^entries\/[1-9]\d*\/(acknowledgments|termination-review)\/$/,
  /^(teams|skills|locations|shift-definitions)\/[1-9]\d*\/$/,
  /^teams\/[1-9]\d*\/(deletion-preview|coordinators)\/$/,
  /^shift-definitions\/[1-9]\d*\/(deletion-preview|roster)\/$/,
  /^availability-requests\/[1-9]\d*\/(|review\/)$/,
  /^coverage-requests\/[1-9]\d*\/(response|review)\/$/,
  /^account-reviews\/[1-9]\d*\/reactivation\/$/,
  /^history\/(|export\/|[1-9]\d*\/)$/,
  /^notifications\/(|health\/)$/,
];

export function parseSchedulerMessage(raw: string): SchedulerMessage | null {
  if (raw.length > 512000) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.channel !== SCHEDULER_CHANNEL || !['request', 'export'].includes(value.kind) ||
        typeof value.id !== 'string' || !/^[\w-]{1,100}$/.test(value.id) ||
        !['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(value.method) ||
        typeof value.path !== 'string') return null;
    const timeTrackingRead = value.method === 'GET' && /^time-tracking\/v1\/me\/(shifts|settings|timesheets)\/$/.test(value.path);
    const timeTrackingFix = value.method === 'POST' && /^time-tracking\/v1\/me\/punch-(fix-requests|corrections)\/$/.test(value.path);
    const locationPermission = value.method === 'POST' && value.path === 'time-tracking/v1/me/location-permission/';
    const nativePunch = ['GET', 'POST'].includes(value.method) &&
      /^time-tracking\/v1\/me\/(location-notice|punches)\/$/.test(value.path);
    const timeTrackingSettings = ['GET', 'PATCH'].includes(value.method) &&
      /^time-tracking\/v1\/employees\/[1-9]\d*\/settings\/$/.test(value.path);
    if (!routes.some(route => route.test(value.path)) && !timeTrackingRead && !timeTrackingFix && !locationPermission && !timeTrackingSettings && !nativePunch) return null;
    if (value.params != null && (Array.isArray(value.params) || typeof value.params !== 'object' ||
        Object.entries(value.params).some(([key, item]) => !/^[a-z_]+$/.test(key) ||
          (item != null && !['string', 'number', 'boolean'].includes(typeof item))))) return null;
    if (value.kind === 'export' && (value.method !== 'GET' || value.path !== 'history/export/' ||
        !['csv', 'json'].includes(value.params?.export_format))) return null;
    if (value.kind !== 'export' && value.path === 'history/export/') return null;
    return value;
  } catch { return null; }
}

export function schedulerEndpoint(request: SchedulerMessage): string {
  const query = Object.entries(request.params || {}).filter(([, value]) => value != null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join('&');
  return `/scheduler/${request.path}${query ? `?${query}` : ''}`;
}

export function schedulerResponseScript(value: object): string {
  const serialized = JSON.stringify({ ...value, channel: SCHEDULER_CHANNEL })
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `window.dispatchEvent(new CustomEvent('lto-scheduler-response', {detail:${serialized}}));true;`;
}
