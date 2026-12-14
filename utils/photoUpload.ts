import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { randomUUID } from 'expo-crypto';
import httpService from '../services/httpService';

export const PHOTO_MAX_EDGE = 1600;
export const PHOTO_QUALITY = 0.70;
export const PHOTO_BATCH_SIZE = 5;
export type SelectedPhoto = { uri: string; name?: string; type?: string; takenAt?: string };
export type PreparedPhoto = { uri: string; name: string; type: string };
export type Entry = { id: string; original: SelectedPhoto; prepared?: PreparedPhoto; done: boolean; fallback?: boolean };
export type PhotoSelection = { id: string; entries: Entry[]; verified?: boolean; started?: boolean };

export function captureTime(exif: Record<string, any> | null | undefined): string {
  const value = exif?.DateTimeOriginal;
  if (typeof value !== 'string') return '';
  const match = value.match(/^(\d{4}):?(\d{2}):?(\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  if (!match) return '';
  const candidate = new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}Z`);
  if (Number.isNaN(candidate.getTime()) || candidate.toISOString().slice(0, 19) !== `${match[1]}-${match[2]}-${match[3]}T${match[4]}`) return '';
  const offsetValue = exif?.OffsetTimeOriginal || '';
  const offset = /^[+-]\d{2}:\d{2}$/.test(offsetValue) && Number(offsetValue.slice(1, 3)) < 24 && Number(offsetValue.slice(4)) < 60 ? offsetValue : '';
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}${offset}`;
}

export function createPhotoSelection(photos: SelectedPhoto[]): PhotoSelection {
  return { id: randomUUID(), entries: photos.map(original => ({ id: randomUUID(), original: { ...original }, done: false })) };
}

export async function preparePhoto(entry: Entry): Promise<void> {
  if (entry.prepared) return;
  let context: ReturnType<typeof ImageManipulator.manipulate> | undefined;
  let original: Awaited<ReturnType<NonNullable<typeof context>['renderAsync']>> | undefined;
  let resizedContext: typeof context;
  let rendered: typeof original;
  try {
    context = ImageManipulator.manipulate(entry.original.uri);
    original = await context.renderAsync();
    resizedContext = ImageManipulator.manipulate(original);
    if (Math.max(original.width, original.height) > PHOTO_MAX_EDGE) {
      resizedContext.resize(original.width >= original.height ? { width: PHOTO_MAX_EDGE } : { height: PHOTO_MAX_EDGE });
    }
    rendered = await resizedContext.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
    entry.prepared = { uri: saved.uri, name: `${entry.id}.jpg`, type: 'image/jpeg' };
  } catch {
    const name = entry.original.name || entry.original.uri.split('/').pop() || `${entry.id}.jpg`;
    const extension = name.split('.').pop()?.toLowerCase() || '';
    const types: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif', webp: 'image/webp' };
    entry.prepared = { uri: entry.original.uri, name, type: entry.original.type || types[extension] || 'application/octet-stream' };
    entry.fallback = true;
  } finally {
    rendered?.release();
    resizedContext?.release();
    original?.release();
    context?.release();
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
export function uploadErrorStatus(error: unknown): number | undefined {
  const status = String((error as Error)?.message || error).match(/HTTP error: (\d+)/);
  return status ? Number(status[1]) : undefined;
}

export async function uploadPhotoSelection(jobId: string | number, selection: PhotoSelection, onProgress: (message: string) => void, assertActive: () => void = () => {}): Promise<void> {
  assertActive();
  onProgress('Checking photo upload…');
  if (!selection.verified) {
    const capability = await httpService.get(`/job-photos/upload/${jobId}/`, { assertActive });
    assertActive();
    if (capability.upload_protocol !== 1) throw new Error('HTTP error: 409 Photo uploads require the updated API.');
    if (selection.entries.length > capability.max_photos - capability.photo_count) throw new Error('HTTP error: 406 Too many selected photos.');
    selection.verified = true;
  }
  const pending = selection.entries.filter(entry => !entry.done);
  const total = selection.entries.length;
  const completed = () => selection.entries.filter(entry => entry.done).length;
  for (let start = 0; start < pending.length; start += PHOTO_BATCH_SIZE) {
    const batch = pending.slice(start, start + PHOTO_BATCH_SIZE);
    for (let index = 0; index < batch.length; index++) {
      onProgress(`Preparing photos ${completed() + index + 1}/${total}`);
      await preparePhoto(batch[index]);
      assertActive();
    }
    for (let attempt = 1; ; attempt++) {
      const form = new FormData();
      form.append('upload_session', selection.id);
      form.append('upload_manifest', JSON.stringify(selection.entries.map(entry => entry.id)));
      batch.forEach(entry => {
        form.append('photo', entry.prepared as any);
        form.append('photo_id', entry.id);
        form.append('taken_at', entry.original.takenAt || '');
      });
      onProgress(`${attempt > 1 ? 'Retrying' : 'Uploading'} photos — ${completed()}/${total} saved`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90000);
      try {
        selection.started = true;
        const result = await httpService.post(`/job-photos/upload/${jobId}/`, form, { signal: controller.signal, assertActive });
        assertActive();
        if (result.upload_protocol !== 1 || !batch.every(entry => result.acknowledged_photo_ids?.includes(entry.id))) {
          throw new Error('HTTP error: 409 Could not confirm the uploaded photos.');
        }
        batch.forEach(entry => { entry.done = true; });
        onProgress(`Uploaded ${completed()}/${total} photos`);
        break;
      } catch (error) {
        const status = uploadErrorStatus(error);
        const networkFailure = /network|fetch|timeout|abort/i.test(String((error as Error)?.message));
        if (attempt >= 3 || !(networkFailure || status === 408 || status === 429 || status === 499 || (status && status >= 500))) throw error;
        onProgress(`Connection interrupted. Retrying — ${completed()}/${total} saved`);
        await pause(1500 * attempt);
      } finally {
        clearTimeout(timeout);
      }
    }
  }
}
