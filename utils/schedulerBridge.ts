export const SCHEDULER_CHANNEL = 'lto.scheduler.v1';
export const SCHEDULER_PATH = '/native/scheduler';
export const SCHEDULER_WEB_URL = typeof __DEV__ !== 'undefined' && __DEV__ && process.env.EXPO_PUBLIC_SCHEDULER_WEB_URL
  ? process.env.EXPO_PUBLIC_SCHEDULER_WEB_URL : 'https://www.livetakeoff.com/native/scheduler';

export function isSchedulerPage(url: string, expected = SCHEDULER_WEB_URL): boolean {
  try {
    const actual = new URL(url), target = new URL(expected);
    return actual.origin === target.origin && actual.pathname.replace(/\/$/, '') === SCHEDULER_PATH &&
      !actual.username && !actual.password && (actual.protocol === 'https:' || (typeof __DEV__ !== 'undefined' && __DEV__ && actual.protocol === 'http:'));
  } catch { return false; }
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
        typeof value.path !== 'string' || !routes.some(route => route.test(value.path))) return null;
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
