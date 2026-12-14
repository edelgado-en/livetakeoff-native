import { ApiError, request } from './httpService';
import { schedulerEndpoint, SchedulerMessage } from '../utils/schedulerBridge';

export async function executeSchedulerRequest(message: SchedulerMessage, options: {
  signal: AbortSignal; assertActive: () => void;
}) {
  return request(schedulerEndpoint(message), {
    ...options, method: message.method,
    ...(message.data === undefined ? {} : { body: JSON.stringify(message.data) }),
    ...(message.kind === 'export' ? { responseType: 'text' as const } : {}),
  });
}

export function schedulerFailure(error: unknown) {
  if (error instanceof ApiError && error.status < 500 && error.data && typeof error.data === 'object') {
    return { status: error.status, data: error.data };
  }
  return { status: error instanceof ApiError ? error.status : 0, data: {
    detail: 'Unable to complete this request. Check your connection, then refresh to check whether your change was saved before trying again.',
  } };
}
