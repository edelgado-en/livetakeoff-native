import * as SecureStore from 'expo-secure-store';
import Toast from 'react-native-toast-message';
import { router } from 'expo-router';

import { API_BASE_URL } from './apiConfig';
export { API_BASE_URL } from './apiConfig';

export class ApiError extends Error {
  constructor(message: string, public status: number, public data: unknown) { super(message); }
}

const sessionExpiredListeners = new Set<() => void>();
export const onSessionExpired = (listener: () => void) => {
  sessionExpiredListeners.add(listener);
  return () => { sessionExpiredListeners.delete(listener); };
};

const getToken = async () => {
  return await SecureStore.getItemAsync('accessToken');
};

const refreshAccessToken = async (assertActive = () => {}) => {
  const refreshToken = await SecureStore.getItemAsync('refreshToken');
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_BASE_URL}/token/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: refreshToken }),
    });

    if (!res.ok) return null;

    const data = await res.json();
    assertActive();
    await SecureStore.setItemAsync('accessToken', data.access);
    return data.access;
  } catch (err) {
    return null;
  }
};

export const request = async (endpoint: string, options: RequestInit & { assertActive?: () => void; responseType?: 'text' } = {}) => {
  let token = await getToken();
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = options.body instanceof FormData;

  const makeRequest = async (accessTokenToUse: string | null) => {
    options.assertActive?.();
    const headers = {
      ...(method !== 'GET' && !isFormData && { 'Content-Type': 'application/json' }),
      ...(accessTokenToUse && { Authorization: `JWT ${accessTokenToUse}` }),
      ...options.headers,
    };

    const { assertActive, responseType, ...fetchOptions } = options;
    return fetch(`${API_BASE_URL}${endpoint}`, {
      ...fetchOptions,
      method,
      headers,
    });
  };

  let response = await makeRequest(token);

  // Handle expired token
  if (response.status === 401) {
    options.assertActive?.();
    const newToken = await refreshAccessToken(options.assertActive);
    options.assertActive?.();

    if (newToken) {
      response = await makeRequest(newToken);
    } else {
      // A policy change (including enabling MFA) can revoke a live session.
      // Do not clear a newer login because an older request finished late.
      if (await getToken() !== token) throw new ApiError('Account changed', 401, null);
      await SecureStore.deleteItemAsync('accessToken');
      await SecureStore.deleteItemAsync('refreshToken');
      sessionExpiredListeners.forEach(listener => listener());
      router.replace('/login');
      throw new ApiError('Session expired', 401, { detail: 'Please sign in again.' });
    }
  }

  if (!response.ok) {
    const errorText = await response.text();
    let data: unknown;
    try { data = JSON.parse(errorText); } catch { data = null; }
    throw new ApiError(`HTTP error: ${response.status} ${errorText}`, response.status, data);
  }

  const text = await response.text();
  options.assertActive?.();
  if (options.responseType === 'text') return text;
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Failed to parse JSON: ${e.message}`);
  }
};

// Shortcut helpers
const httpService = {
  get: (url, options = {}) =>
    request(url, { ...options, method: 'GET' }),

  post: (url, data, options = {}) =>
    request(url, {
      ...options,
      method: 'POST',
      body: data instanceof FormData ? data : JSON.stringify(data),
    }),

  put: (url, data, options = {}) =>
    request(url, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (url, options = {}) =>
    request(url, { ...options, method: 'DELETE' }),

  patch: (url, data, options = {}) =>
    request(url, {
      ...options,
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
};

export default httpService;
