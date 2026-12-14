import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import type { QueuedPhotos } from './photoQueueTypes';
import { isStaging } from '../services/apiConfig';

const queueName = isStaging ? 'staging-job-photo-queue' : 'job-photo-queue';
const root = `${FileSystem.documentDirectory}${queueName}/`;
const prefix = `${queueName}:v1:`;
const key = (owner: string) => `${prefix}${encodeURIComponent(owner)}`;

// Persist relative paths: iOS may change the app container path after an update.
function rewrite(value: unknown, persist: boolean): any {
  if (typeof value === 'string') {
    if (persist && value.startsWith(root)) return `photo-queue://${value.slice(root.length)}`;
    if (!persist && value.startsWith('photo-queue://')) return root + value.slice(14);
    return value;
  }
  if (Array.isArray(value)) return value.map(item => rewrite(item, persist));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, persist)]));
  return value;
}

export const photoQueueStore = {
  async load(owner: string): Promise<QueuedPhotos[]> {
    const stored = await AsyncStorage.getItem(key(owner));
    if (!stored) return [];
    const value = JSON.parse(stored);
    if (!Array.isArray(value) || value.some(item => item.owner !== owner || !Array.isArray(item.entries))) {
      throw new Error('The saved photo queue could not be read. Your photos have not been removed.');
    }
    return rewrite(value, false);
  },
  async save(owner: string, selections: QueuedPhotos[]) {
    await AsyncStorage.setItem(key(owner), JSON.stringify(rewrite(selections, true)));
  },
  async copy(selectionId: string, name: string, uri: string) {
    const directory = `${root}${selectionId}/`;
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    const destination = directory + name;
    if (uri !== destination) await FileSystem.copyAsync({ from: uri, to: destination });
    const info = await FileSystem.getInfoAsync(destination);
    if (!info.exists || info.isDirectory || info.size === 0) throw new Error('The photo could not be saved on this phone.');
    return destination;
  },
  async remove(selectionId: string) {
    await FileSystem.deleteAsync(`${root}${selectionId}/`, { idempotent: true });
  },
};
