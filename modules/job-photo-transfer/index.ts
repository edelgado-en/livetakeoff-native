import { requireOptionalNativeModule } from 'expo-modules-core';
import type { NativeUploadResult } from '../../utils/photoQueueTypes';

type PhotoTransfer = {
  setOwner(owner: string): Promise<void>;
  enqueue(id: string, request: string): Promise<void>;
  list(): Promise<string>;
  cancel(id: string): Promise<void>;
  forget(id: string): Promise<void>;
};

// Old installed binaries / Expo Go retain a foreground upload path.
export const nativePhotoTransfer = requireOptionalNativeModule<PhotoTransfer>('JobPhotoTransfer');
export async function nativeUploadResults(): Promise<NativeUploadResult[]> {
  return nativePhotoTransfer ? JSON.parse(await nativePhotoTransfer.list()) : [];
}
