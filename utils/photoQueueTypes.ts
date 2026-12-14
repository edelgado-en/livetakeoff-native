import type { PhotoSelection } from './photoUpload';

export type PhotoBatch = {
  id: string;
  photoIds: string[];
  state: 'queued' | 'uploading' | 'waiting' | 'failed' | 'done';
  retryAt?: number;
  error?: string;
  progress?: number;
};

export type QueuedPhotos = PhotoSelection & {
  owner: string;
  jobId: string;
  label: string;
  createdAt: number;
  state: 'saving' | 'queued' | 'preparing' | 'uploading' | 'failed' | 'done';
  error?: string;
  batches: PhotoBatch[];
  photos: any[];
};

export type NativeUploadResult = {
  id: string;
  state: 'queued' | 'uploading' | 'done' | 'failed';
  status?: number;
  body?: string;
  error?: string;
  progress?: number;
};
