import { AppState, Linking, Platform } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { ApiError } from './httpService';
import { executeSchedulerRequest } from './schedulerService';
import type { SchedulerMessage } from '../utils/schedulerBridge';

type LocationSample = { latitude: number; longitude: number; accuracy: number; mocked?: boolean };
type LocationCommand = { status: 'no_gps' | 'location_off' } | {
  status: 'fix'; latitude: string; longitude: string; accuracy_m: string; simulated: boolean;
};
type PunchCommand = Record<string, unknown> & { command_id: string; action: string };
type PunchState = { pending: PunchCommand | null; submitting: boolean };
type RequestOptions = { signal: AbortSignal; assertActive: () => void };

const iosLocation = requireOptionalNativeModule<{
  capture: () => Promise<LocationSample | null>; cancel: () => Promise<void>;
}>('PunchLocation');

export const PUNCH_PATH = 'time-tracking/v1/me/punches/';
export const OWN_CORRECTION_PATH = 'time-tracking/v1/me/punch-corrections/';
export const LOCATION_PERMISSION_PATH = 'time-tracking/v1/me/location-permission/';
const actions = ['clock_in', 'break_start', 'break_end', 'clock_out'];

function punchIntent(data: unknown) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError('Missing punch action', 400, { detail: 'Choose a punch action first.' });
  }
  const { action, schedule_entry_id, meal_break_taken, meal_break_note } = data as Record<string, unknown>;
  if (typeof action !== 'string' || !actions.includes(action) ||
      (schedule_entry_id !== undefined && (typeof schedule_entry_id !== 'number' ||
        !Number.isSafeInteger(schedule_entry_id) || schedule_entry_id < 1)) ||
      (meal_break_taken !== undefined && typeof meal_break_taken !== 'boolean') ||
      (meal_break_note !== undefined && (typeof meal_break_note !== 'string' || meal_break_note.length > 280))) {
    throw new ApiError('Invalid punch action', 400, { detail: 'Check the punch information and try again.' });
  }
  return { action, schedule_entry_id, meal_break_taken, meal_break_note };
}

function watchForLocation(signal: AbortSignal): Promise<LocationSample | null> {
  return new Promise(resolve => {
    let watch: Location.LocationSubscription | undefined;
    let finished = false;
    const stop = () => finish(null);
    const appState = AppState.addEventListener('change', state => { if (state === 'background') stop(); });
    const timer = setTimeout(stop, 8000);
    function finish(sample: LocationSample | null) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      watch?.remove();
      appState.remove();
      signal.removeEventListener('abort', stop);
      resolve(sample);
    }
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop, { once: true });
    Location.watchPositionAsync({ accuracy: Location.Accuracy.High }, ({ coords, timestamp, mocked }) => {
      if (coords.accuracy !== null && coords.accuracy >= 0 && Math.abs(Date.now() - timestamp) <= 10000) {
        finish({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy, mocked });
      }
    }).then(subscription => {
      if (finished) subscription.remove();
      else watch = subscription;
    }, stop);
  });
}

function permissionRequired(canAskAgain?: boolean) {
  return new ApiError('Location permission required', 409, {
    code: 'location_permission_required', detail: 'Allow location access for LiveTakeoff, then try your punch again.',
    ...(canAskAgain === undefined ? {} : { can_ask_again: canAskAgain }),
  });
}

async function captureLocation({ signal, assertActive }: RequestOptions, requirePermission = false): Promise<LocationCommand> {
  const noFix = { status: 'no_gps' } as const;
  if (AppState.currentState !== 'active' || signal.aborted) return noFix;
  let permissionGranted = false;
  try {
    const existing = await Location.getForegroundPermissionsAsync();
    assertActive();
    if (AppState.currentState !== 'active' || signal.aborted) return noFix;
    const canPrompt = existing.status === 'undetermined' || (requirePermission && !existing.granted && existing.canAskAgain);
    const permission = canPrompt ? await Location.requestForegroundPermissionsAsync() : existing;
    assertActive();
    permissionGranted = permission.granted;
    if (!permissionGranted) {
      if (requirePermission) throw permissionRequired(permission.canAskAgain);
      return { status: 'location_off' };
    }
    if (AppState.currentState !== 'active' || signal.aborted) return noFix;
    if (!(await Location.hasServicesEnabledAsync())) return requirePermission ? noFix : { status: 'location_off' };
    const ios = Platform.OS === 'ios' ? iosLocation : null;
    const cancel = () => { if (ios) void ios.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const sample = await (ios ? ios.capture() : watchForLocation(signal));
      if (!sample || signal.aborted) return noFix;
      return {
        status: 'fix', latitude: sample.latitude.toFixed(6), longitude: sample.longitude.toFixed(6),
        accuracy_m: sample.accuracy.toFixed(2), simulated: sample.mocked === true,
      };
    } finally { signal.removeEventListener('abort', cancel); }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (requirePermission && !permissionGranted) throw permissionRequired();
    return noFix;
  }
}

export async function executeLocationPermissionRequest(options: RequestOptions) {
  options.assertActive();
  const current = await Location.getForegroundPermissionsAsync();
  options.assertActive();
  if (current.granted) return { granted: true };
  if (!current.canAskAgain) {
    await Linking.openSettings();
    return { granted: false, can_ask_again: false };
  }
  const permission = await Location.requestForegroundPermissionsAsync();
  options.assertActive();
  return { granted: permission.granted, can_ask_again: permission.canAskAgain };
}

export async function executePunchRequest(message: SchedulerMessage, options: RequestOptions, state: PunchState) {
  if (message.method === 'GET') {
    const activity = await executeSchedulerRequest(message, options);
    const permission = activity.location_permission_required ? await Location.getForegroundPermissionsAsync().catch(() => null) : null;
    options.assertActive();
    return { ...activity, pending_punch: state.pending ? { action: state.pending.action } : null,
      ...(permission ? { location_permission_granted: permission.granted, location_permission_can_ask_again: permission.canAskAgain } : {}) };
  }
  if (state.submitting) throw new ApiError('Punch busy', 429, { detail: 'Please wait for the current punch to finish.' });
  state.submitting = true;
  try {
    const retry = (message.data as { retry?: boolean } | undefined)?.retry === true;
    if (retry && !state.pending) throw new ApiError('No pending punch', 409, { detail: 'Refresh to check whether the punch was saved.' });
    if (!retry && state.pending) throw new ApiError('Pending punch', 409, { detail: 'Retry the pending punch before starting another one.' });
    if (!state.pending) {
      const intent = punchIntent(message.data);
      const activity = await executeSchedulerRequest({ ...message, method: 'GET', data: undefined }, options);
      if (activity.notice_required) throw new ApiError('Notice required', 409, { code: 'notice_required', detail: 'Accept the current location notice first.' });
      const active = activity.active_shift;
      const allowed = intent.action === 'clock_in'
        ? !active && (intent.schedule_entry_id === undefined
          ? activity.can_start_unscheduled : activity.scheduled_entry_ids.includes(intent.schedule_entry_id))
        : active && (intent.action === 'break_end' ? !!active.break_started_at : !active.break_started_at);
      if (!allowed) throw new ApiError('Punch no longer available', 409, { detail: 'Refresh to check your current shift before trying this action.' });
      options.assertActive();
      if (AppState.currentState !== 'active') throw new ApiError('App not active', 409, { detail: 'Return to Scheduler to submit your punch.' });
      const device_at = new Date().toISOString();
      const location = await captureLocation(options, activity.location_permission_required === true);
      options.assertActive();
      if (options.signal.aborted || AppState.currentState !== 'active') throw new ApiError('Punch interrupted', 409, { detail: 'Return to Scheduler and try the punch again.' });
      state.pending = { ...intent, command_id: randomUUID(), device_at, location };
    }
    try {
      const result = await executeSchedulerRequest({ ...message, data: state.pending }, options);
      state.pending = null;
      return result;
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) state.pending = null;
      throw error;
    }
  } finally { state.submitting = false; }
}

export async function executeOwnCorrection(message: SchedulerMessage, options: RequestOptions) {
  const notice = await executeSchedulerRequest({ ...message, method: 'GET', path: 'time-tracking/v1/me/location-notice/', data: undefined }, options);
  if (!notice.accepted_at) {
    throw new ApiError('Notice required', 409, { code: 'notice_required', detail: 'Accept the current location notice before using location to correct a punch.' });
  }
  options.assertActive();
  const location = await captureLocation(options);
  options.assertActive();
  if (options.signal.aborted || AppState.currentState !== 'active') {
    throw new ApiError('Correction interrupted', 409, { detail: 'Return to Scheduler to submit the correction.' });
  }
  return executeSchedulerRequest({
    ...message, data: { ...(message.data as Record<string, unknown>), location: { ...location,
      ...(location.status === 'fix' ? { captured_at: new Date().toISOString() } : {}) } },
  }, options);
}
