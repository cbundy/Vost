import { describe, expect, it, vi } from 'vitest';
import { cancelRestore, fetchBackupStatus, formatBytes, uploadRestore, useRestoreUpload } from './backup';

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(body === null ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;
const PENDING = { format: 1, app: 'vost', version: '1.0.0', created: '2026-01-02T03:04:05.000Z', files: 2, bytes: 3 } as const;

/** An XMLHttpRequest that records the request; `respond` or `fail` ends it. */
class FakeXhr {
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: unknown;
  status = 0;
  responseText = '';
  upload: { onprogress?: (e: { loaded: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  respond(status: number, body: string) {
    this.status = status;
    this.responseText = body;
    this.onload?.();
  }
}
const make = (xhr: FakeXhr) => () => xhr as unknown as XMLHttpRequest;

describe('backup client', () => {
  it('reads the status', async () => {
    const fetchFn = answer(200, { files: 2, bytes: 3, pending: null });
    expect(await fetchBackupStatus(fetchFn)).toEqual({ files: 2, bytes: 3, pending: null });
    expect(fetchFn).toHaveBeenCalledWith('/api/backup/status', {});
  });

  it('cancels a waiting restore', async () => {
    const fetchFn = answer(204, null);
    await cancelRestore(fetchFn);
    expect(fetchFn).toHaveBeenCalledWith('/api/backup/restore', { method: 'DELETE' });
  });

  it('gives the text of a refusal, or the status without one, or that the server is away', async () => {
    await expect(cancelRestore(answer(404, { error: 'No restore is waiting' }))).rejects.toThrow('No restore is waiting');
    await expect(fetchBackupStatus(answer(502, '<html>bad gateway'))).rejects.toThrow('The server answered 502');
    await expect(fetchBackupStatus((async () => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch)).rejects.toThrow('cannot be reached');
  });

  it('uploads the file as gzip and reports progress', async () => {
    const xhr = new FakeXhr();
    const file = new Blob(['abc']);
    const sent: number[] = [];
    const done = uploadRestore(file, (n) => sent.push(n), make(xhr));
    expect([xhr.method, xhr.url, xhr.headers, xhr.body]).toEqual(['POST', '/api/backup/restore', { 'content-type': 'application/gzip' }, file]);
    xhr.upload.onprogress?.({ loaded: 2 });
    xhr.respond(202, JSON.stringify({ pending: PENDING, restartNeeded: true }));
    expect(await done).toEqual(PENDING);
    expect(sent).toEqual([2]);
  });

  it('rejects a refused or broken upload', async () => {
    const refused = new FakeXhr();
    const first = uploadRestore(new Blob(), () => {}, make(refused));
    refused.respond(400, JSON.stringify({ error: 'Not a Vost backup' }));
    await expect(first).rejects.toThrow('Not a Vost backup');
    const broken = new FakeXhr();
    const second = uploadRestore(new Blob(), () => {}, make(broken));
    broken.onerror?.();
    await expect(second).rejects.toThrow('The upload failed');
  });

  it('keeps the progress and the error of an upload outside the page, one at a time', async () => {
    let fail: (err: Error) => void = () => {};
    let progress: (sent: number) => void = () => {};
    const send = vi.fn((_file: Blob, onProgress: (sent: number) => void) => {
      progress = onProgress;
      return new Promise<never>((_resolve, reject) => (fail = reject));
    });
    const file = Object.assign(new Blob(['abcd']), { name: 'b.tar.gz' });
    const run = useRestoreUpload.getState().start(file, send);
    await useRestoreUpload.getState().start(file, send);
    expect(send).toHaveBeenCalledTimes(1);
    progress(3);
    expect(useRestoreUpload.getState().upload).toEqual({ name: 'b.tar.gz', sent: 3, total: 4 });
    fail(new Error('Not a Vost backup'));
    await run;
    expect(useRestoreUpload.getState()).toMatchObject({ upload: null, error: 'Not a Vost backup' });
    useRestoreUpload.getState().clearError();
    expect(useRestoreUpload.getState().error).toBeNull();
  });

  it('writes sizes in decimal units', () => {
    expect([0, 999, 1500, 250_000, 3_200_000_000].map(formatBytes)).toEqual(['0 B', '999 B', '1.5 KB', '250 KB', '3.2 GB']);
  });
});
