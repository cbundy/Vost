/**
 * Backup and restore of the server's data folder (`/api/backup`). The upload lives here rather than in the Settings page,
 * so closing the popup neither stops it nor loses its progress or its error.
 */
import { create } from 'zustand';
import type { BackupManifest, BackupStatus } from '../../../shared/backup.ts';

export const BACKUP_URL = '/api/backup';
const RESTORE_URL = `${BACKUP_URL}/restore`;
const UNREACHABLE = 'The Vost server cannot be reached';

export const CONFIRM_RESTORE =
  'This replaces all your Vost data - settings, layouts, drawings, alerts, Paper account, Pine, strategy maker, recorded candles and options history - when the server restarts. Changes you make until then are lost.';

/** What a refused request says: the server's `error`, else its status. */
function refusal(status: number, body: string): string {
  try {
    const { error } = JSON.parse(body) as { error?: unknown };
    if (typeof error === 'string') return error;
  } catch {
    /* not the server's JSON (a proxy's page) */
  }
  return `The server answered ${status}`;
}

async function request(url: string, init: RequestInit, fetchFn: typeof fetch): Promise<Response> {
  const res = await fetchFn(url, init).catch(() => {
    throw new Error(UNREACHABLE);
  });
  if (!res.ok) throw new Error(refusal(res.status, await res.text()));
  return res;
}

export async function fetchBackupStatus(fetchFn: typeof fetch = fetch): Promise<BackupStatus> {
  return (await request(`${BACKUP_URL}/status`, {}, fetchFn)).json() as Promise<BackupStatus>;
}

export async function cancelRestore(fetchFn: typeof fetch = fetch): Promise<void> {
  await request(RESTORE_URL, { method: 'DELETE' }, fetchFn);
}

/** `XMLHttpRequest`, since `fetch` reports no upload progress. */
export function uploadRestore(file: Blob, onProgress: (sent: number) => void, makeXhr: () => XMLHttpRequest = () => new XMLHttpRequest()): Promise<BackupManifest> {
  return new Promise((resolve, reject) => {
    const xhr = makeXhr();
    xhr.open('POST', RESTORE_URL);
    xhr.setRequestHeader('content-type', 'application/gzip');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status !== 202) return reject(new Error(refusal(xhr.status, xhr.responseText)));
      resolve((JSON.parse(xhr.responseText) as { pending: BackupManifest }).pending);
    };
    xhr.onerror = () => reject(new Error(`The upload failed: ${UNREACHABLE.toLowerCase()}`));
    xhr.send(file);
  });
}

export interface RestoreUpload {
  /** The file being sent, or null when none is. */
  upload: { name: string; sent: number; total: number } | null;
  /** Why the last upload was refused. */
  error: string | null;
  start(file: Blob & { name: string }, send?: typeof uploadRestore): Promise<void>;
  clearError(): void;
}

export const useRestoreUpload = create<RestoreUpload>()((set, get) => ({
  upload: null,
  error: null,
  async start(file, send = uploadRestore) {
    if (get().upload) return;
    const upload = { name: file.name, sent: 0, total: file.size };
    set({ upload, error: null });
    try {
      await send(file, (sent) => set({ upload: { ...upload, sent } }));
      set({ upload: null });
    } catch (err) {
      set({ upload: null, error: (err as Error).message });
    }
  },
  clearError: () => set({ error: null }),
}));

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
