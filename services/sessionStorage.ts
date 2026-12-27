import * as SecureStore from 'expo-secure-store';
import { isStaging } from './apiConfig';

// TestFlight and Play internal builds share the production app identifier.
function sessionKey(key: string) {
  return isStaging ? `staging.${key}` : key;
}

export function getItemAsync(key: string) {
  return SecureStore.getItemAsync(sessionKey(key));
}

export function setItemAsync(key: string, value: string) {
  return SecureStore.setItemAsync(sessionKey(key), value);
}

export function deleteItemAsync(key: string) {
  return SecureStore.deleteItemAsync(sessionKey(key));
}
