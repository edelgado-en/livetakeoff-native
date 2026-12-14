import * as SecureStore from '../services/sessionStorage';
import httpService, { API_BASE_URL } from '../services/httpService';
import { nativePhotoTransfer, nativeUploadResults } from '../modules/job-photo-transfer';
import { createPhotoSelection, preparePhoto, PHOTO_BATCH_SIZE, SelectedPhoto, uploadErrorStatus } from './photoUpload';
import { photoQueueStore } from './photoQueueStore';
import type { QueuedPhotos, PhotoBatch, NativeUploadResult } from './photoQueueTypes';

const retryable = (status?: number) => !status || status === 408 || status === 429 || status === 499 || status >= 500;
const errorMessage = (status?: number) => status === 406 ? 'This job has reached its photo limit.'
  : status === 403 ? 'You no longer have permission to upload to this job.'
  : status === 401 ? 'Sign in again to finish these uploads.'
  : status === 409 ? 'The server could not confirm these photos. Retry with the saved copies.'
  : 'Upload interrupted. Your photos are saved on this phone.';

export class PhotoUploadQueue {
  owner: string | null = null;
  selections: QueuedPhotos[] = [];
  error = '';
  backgroundAvailable = !!nativePhotoTransfer;
  private nativeReadable = !!nativePhotoTransfer;
  private generation = 0;
  private running = false;
  private ready = false;
  private listeners = new Set<() => void>();
  private writes: Promise<void> = Promise.resolve();
  private switching: Promise<void> = Promise.resolve();
  private controller: AbortController | null = null;
  private interrupted = new Set<string>();

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit() { this.listeners.forEach(listener => listener()); }
  private check(generation: number, selection?: QueuedPhotos) {
    if (!this.owner || generation !== this.generation) throw new Error('Photo upload account changed');
    if (selection && (this.interrupted.has(selection.id) || !this.selections.includes(selection))) throw new Error('Photo upload stopped');
  }
  private save() {
    const owner = this.owner;
    if (!owner) return Promise.resolve();
    const snapshot = JSON.parse(JSON.stringify(this.selections.filter(s => s.state !== 'saving')));
    const write = this.writes.catch(() => {}).then(() => photoQueueStore.save(owner, snapshot));
    this.writes = write;
    return write;
  }
  private async request(generation: number, selection: QueuedPhotos, send: (options: any) => Promise<any>, timeout: number) {
    const controller = new AbortController();
    this.controller = controller;
    const timer = setTimeout(() => controller.abort(), timeout);
    try { return await send({ signal: controller.signal, assertActive: () => this.check(generation, selection) }); }
    finally { clearTimeout(timer); if (this.controller === controller) this.controller = null; }
  }

  setOwner(owner: string | null): Promise<void> {
    if (this.owner === owner && this.ready) return Promise.resolve();
    const generation = ++this.generation;
    this.owner = owner;
    this.ready = false;
    this.controller?.abort();
    this.selections = [];
    this.error = '';
    this.emit();
    this.switching = this.switching.catch(() => {}).then(async () => {
      await nativePhotoTransfer?.setOwner(owner || '');
      await this.writes.catch(() => {});
      if (generation !== this.generation) return;
      if (owner) {
        try {
          const saved = await photoQueueStore.load(owner);
          this.check(generation);
          // A fresh app session loads confirmed photos from the job API.
          this.selections = saved.filter(selection => selection.state !== 'done');
          this.ready = true;
        } catch (error) {
          if (generation === this.generation) this.error = String((error as Error).message);
        }
      }
      this.emit();
    });
    return this.switching;
  }

  async enqueue(jobId: string, label: string, photos: SelectedPhoto[]) {
    const generation = this.generation;
    this.check(generation);
    if (!this.ready) throw new Error(this.error || 'Your saved photos are still loading. Try again shortly.');
    const selection: QueuedPhotos = {
      ...createPhotoSelection(photos), owner: this.owner!, jobId, label,
      createdAt: Date.now(), state: 'saving', batches: [], photos: [],
    };
    this.selections = [...this.selections, selection];
    this.emit();
    try {
      // Only clear the picker's selection after every original is durably copied.
      for (const entry of selection.entries) {
        const extension = (entry.original.name || entry.original.uri).split('.').pop()?.split('?')[0];
        const suffix = extension && /^[a-z0-9]{1,5}$/i.test(extension) ? extension : 'jpg';
        entry.original.uri = await photoQueueStore.copy(selection.id, `${entry.id}-original.${suffix}`, entry.original.uri);
        this.check(generation);
      }
      for (let i = 0; i < selection.entries.length; i += PHOTO_BATCH_SIZE) {
        selection.batches.push({ id: `${selection.id}-${i}`, photoIds: selection.entries.slice(i, i + PHOTO_BATCH_SIZE).map(e => e.id), state: 'queued' });
      }
      selection.state = 'queued';
      await this.save();
      this.check(generation);
      this.emit();
      void this.pump();
    } catch (error) {
      if (generation === this.generation) {
        this.selections = this.selections.filter(s => s !== selection);
        this.emit();
      }
      // The caller still owns the original picker selection; do not discard it.
      if (selection.state === 'saving') await photoQueueStore.remove(selection.id).catch(() => {});
      throw error;
    }
  }

  async retry(id: string, foreground = false) {
    const generation = this.generation;
    const selection = this.selections.find(s => s.id === id);
    if (!selection || selection.state === 'saving') return;
    this.check(generation);
    this.interrupted.add(id);
    try {
      this.controller?.abort();
      while (this.running) await new Promise(resolve => setTimeout(resolve, 25));
      for (const batch of selection.batches.filter(b => b.state !== 'done')) {
        await nativePhotoTransfer?.cancel(batch.id).catch(() => {});
        this.check(generation);
        // Do not reconcile the cancellation result as a fresh upload failure.
        await nativePhotoTransfer?.forget(batch.id).catch(() => {});
        this.check(generation);
        batch.state = 'queued'; batch.error = undefined; batch.retryAt = undefined;
      }
      if (foreground) this.backgroundAvailable = false;
      selection.state = 'queued'; selection.error = undefined;
      await this.save();
    } finally {
      this.interrupted.delete(id);
      this.emit();
    }
    void this.pump();
  }

  async discard(id: string) {
    const generation = this.generation;
    const selection = this.selections.find(s => s.id === id);
    if (!selection) return;
    this.check(generation);
    this.interrupted.add(id);
    try {
      selection.state = 'failed';
      this.controller?.abort();
      while (this.running) await new Promise(resolve => setTimeout(resolve, 25));
      for (const batch of selection.batches) await nativePhotoTransfer?.cancel(batch.id);
      this.check(generation);
      const previous = this.selections;
      this.selections = this.selections.filter(s => s !== selection);
      try { await this.save(); }
      catch (error) { if (generation === this.generation) this.selections = previous; throw error; }
      for (const batch of selection.batches) await nativePhotoTransfer?.forget(batch.id).catch(() => {});
      await photoQueueStore.remove(id);
    } finally {
      this.interrupted.delete(id);
      this.emit();
    }
  }

  async galleryRefreshed(jobId: string, confirmedBeforeRequest: string[]) {
    const ids = new Set(confirmedBeforeRequest);
    this.selections.filter(s => s.jobId === jobId).forEach(s => {
      s.photos = s.photos.filter(photo => !ids.has(String(photo.id)));
    });
    // The fresh server gallery now owns these photos, including deletions and updated URLs.
    this.selections = this.selections.filter(s => s.jobId !== jobId || s.state !== 'done' || s.photos.length > 0);
    await this.save();
    this.emit();
  }

  private async acknowledge(selection: QueuedPhotos, batch: PhotoBatch, result: any) {
    if (result?.upload_protocol !== 1 || !batch.photoIds.every(id => result.acknowledged_photo_ids?.includes(id))) {
      throw new Error('HTTP error: 409 Missing upload confirmation');
    }
    batch.state = 'done'; batch.progress = 1; batch.error = undefined;
    selection.entries.filter(e => batch.photoIds.includes(e.id)).forEach(e => { e.done = true; });
    const confirmed = new Map(selection.photos.map(photo => [photo.id, photo]));
    (result.photos || []).forEach((photo: any) => confirmed.set(photo.id, photo));
    selection.photos = [...confirmed.values()];
    if (selection.entries.every(e => e.done)) selection.state = 'done';
    await this.save(); // Completion must survive a crash before native result/file cleanup.
    await nativePhotoTransfer?.forget(batch.id).catch(() => {});
    if (selection.state === 'done') await photoQueueStore.remove(selection.id).catch(() => {});
    this.emit();
  }

  private fail(selection: QueuedPhotos, batch: PhotoBatch, status?: number, message?: string) {
    batch.state = retryable(status) ? 'waiting' : 'failed';
    batch.retryAt = Date.now() + 30000;
    batch.error = message || errorMessage(status);
    selection.state = batch.state === 'failed' ? 'failed' : 'uploading';
    selection.error = batch.error;
    this.emit();
  }

  private async reconcile(generation: number): Promise<void> {
    if (!this.nativeReadable) {
      this.selections.forEach(s => s.batches.forEach(b => { if (b.state === 'uploading') b.state = 'queued'; }));
      return;
    }
    let results: NativeUploadResult[];
    try { results = await nativeUploadResults(); }
    catch {
      // Replay the same durable bytes/IDs through the foreground path. A native
      // request that already reached the API cannot insert a second photo.
      this.backgroundAvailable = false;
      this.nativeReadable = false;
      return this.reconcile(generation);
    }
    this.check(generation);
    const byId = new Map(results.map(result => [result.id, result]));
    for (const selection of this.selections) {
      for (const batch of selection.batches) {
        if (batch.state === 'done') continue;
        const result = byId.get(batch.id);
        if (!result) {
          if (batch.state === 'uploading') batch.state = 'queued';
          continue;
        }
        if (result.state === 'done') {
          try { await this.acknowledge(selection, batch, JSON.parse(result.body || '{}')); }
          catch (error) {
            this.fail(selection, batch, uploadErrorStatus(error));
            await nativePhotoTransfer?.forget(batch.id).catch(() => {});
          }
        } else if (result.state === 'failed') {
          this.fail(selection, batch, result.status, errorMessage(result.status));
          await nativePhotoTransfer?.forget(batch.id).catch(() => {});
        } else {
          batch.state = 'uploading'; batch.progress = result.progress || 0;
        }
        this.check(generation);
      }
    }
  }

  async pump() {
    if (!this.ready || !this.owner || this.running) return;
    if (!this.selections.some(s => s.state !== 'done' && s.state !== 'saving' && (s.state !== 'failed' || s.batches.some(b => b.state === 'uploading')))) return;
    this.running = true;
    const before = JSON.stringify(this.selections);
    const previousError = this.error;
    const generation = this.generation;
    let current: QueuedPhotos | undefined;
    try {
      await this.reconcile(generation);
      for (const selection of this.selections) {
        current = selection;
        if (selection.state === 'saving' || selection.state === 'done' || selection.state === 'failed' || this.interrupted.has(selection.id)) continue;
        const pending = selection.batches.filter(b => b.state === 'queued' || (b.state === 'waiting' && (b.retryAt || 0) <= Date.now()));
        if (!pending.length) continue;
        this.check(generation, selection);
        const capability = await this.request(generation, selection, options => httpService.get(`/job-photos/upload/${selection.jobId}/`, options), 30000);
        this.check(generation, selection);
        if (capability.upload_protocol !== 1) throw new Error('HTTP error: 409 Updated photo API required');
        // Once sent, the API must decide the limit: some photos may already be saved.
        if (!selection.started && selection.entries.length > capability.max_photos - capability.photo_count) throw new Error('HTTP error: 406 Photo limit');
        selection.state = 'preparing'; selection.error = undefined;
        this.emit();
        for (const entry of selection.entries.filter(e => !e.done && !e.prepared)) {
          const preparedEntry = { ...entry };
          await preparePhoto(preparedEntry);
          this.check(generation, selection);
          const suffix = preparedEntry.prepared!.name.split('.').pop();
          const name = `${entry.id}.${suffix && /^[a-z0-9]{1,5}$/i.test(suffix) ? suffix : 'jpg'}`;
          const uri = await photoQueueStore.copy(selection.id, name, preparedEntry.prepared!.uri);
          this.check(generation, selection);
          entry.prepared = { ...preparedEntry.prepared!, uri };
          entry.fallback = preparedEntry.fallback;
          await this.save();
          this.check(generation, selection);
          this.emit();
        }
        const token = await SecureStore.getItemAsync('accessToken');
        this.check(generation, selection);
        if (!token) throw new Error('HTTP error: 401 Sign in required');
        for (const batch of pending) {
          this.check(generation, selection);
          const entries = selection.entries.filter(e => batch.photoIds.includes(e.id));
          selection.state = 'uploading'; selection.started = true; batch.state = 'uploading';
          batch.error = undefined;
          await this.save();
          this.check(generation, selection);
          this.emit();
          if (this.backgroundAvailable && nativePhotoTransfer) {
            try {
              await nativePhotoTransfer.enqueue(batch.id, JSON.stringify({
                owner: selection.owner, url: `${API_BASE_URL}/job-photos/upload/${selection.jobId}/`,
                authorization: `JWT ${token}`, fields: { upload_session: selection.id, upload_manifest: JSON.stringify(selection.entries.map(e => e.id)) },
                photos: entries.map(e => ({ ...e.prepared!, id: e.id, takenAt: e.original.takenAt || '' })),
              }));
              continue;
            } catch {
              // Cancel a possibly accepted native task before using the same retry-safe payload.
              await nativePhotoTransfer.cancel(batch.id).catch(() => {});
              this.check(generation, selection);
              this.backgroundAvailable = false;
            }
          }
          const form = new FormData();
          form.append('upload_session', selection.id);
          form.append('upload_manifest', JSON.stringify(selection.entries.map(e => e.id)));
          entries.forEach(e => {
            form.append('photo', e.prepared as any);
            form.append('photo_id', e.id);
            form.append('taken_at', e.original.takenAt || '');
          });
          try {
            const result = await this.request(generation, selection, options => httpService.post(`/job-photos/upload/${selection.jobId}/`, form, options), 90000);
            this.check(generation, selection);
            await this.acknowledge(selection, batch, result);
          } catch (error) {
            this.check(generation, selection);
            this.fail(selection, batch, uploadErrorStatus(error));
            await this.save();
            break;
          }
        }
      }
      if (JSON.stringify(this.selections) !== before) await this.save();
    } catch (error) {
      if (generation === this.generation && current && this.selections.includes(current) && !this.interrupted.has(current.id)) {
        const status = uploadErrorStatus(error);
        current.state = retryable(status) ? 'queued' : 'failed';
        current.error = errorMessage(status);
        current.batches.filter(b => b.state === 'queued').forEach(b => this.fail(current!, b, status));
        await this.save().catch(() => { this.error = 'Unable to save upload progress. Keep the app open and retry.'; });
      }
    } finally {
      this.running = false;
      this.controller = null;
      if (JSON.stringify(this.selections) !== before || this.error !== previousError) this.emit();
    }
  }
}

export const photoUploadQueue = new PhotoUploadQueue();
