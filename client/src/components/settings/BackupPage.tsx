/** Settings > Backup: download the server's whole data folder, or restore one at the server's next start. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BackupStatus } from '../../../../shared/backup.ts';
import { BACKUP_URL, CONFIRM_RESTORE, cancelRestore, fetchBackupStatus, formatBytes, useRestoreUpload } from '../../lib/backup';

export function BackupPage() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = useRestoreUpload((s) => s.upload);
  const uploadError = useRestoreUpload((s) => s.error);
  const input = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchBackupStatus());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  // On opening the page, and again when an upload ends.
  const uploading = upload !== null;
  useEffect(() => {
    if (!uploading) void refresh();
  }, [uploading, refresh]);

  const pick = (file: File | undefined) => {
    if (file && window.confirm(CONFIRM_RESTORE)) void useRestoreUpload.getState().start(file);
  };
  const cancel = async () => {
    useRestoreUpload.getState().clearError();
    try {
      await cancelRestore();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const pending = status?.pending;
  const shownError = uploadError ?? error;

  return (
    <>
      {pending && (
        <div className="settings-notice" role="status">
          <strong>Restore waiting: restart the Vost server to finish</strong>
          <span>
            Backup of {new Date(pending.created).toLocaleString()}, made by Vost {pending.version}. Reload any other open Vost tab after the restart.
          </span>
          <button type="button" onClick={() => void cancel()} disabled={uploading}>
            Cancel restore
          </button>
        </div>
      )}
      <section className="settings-group">
        <h3>Download</h3>
        <div className="settings-card">
          <p className="hint">
            One file with everything the server keeps: settings, layouts, drawings and their pictures, alerts, the Paper account, Pine, the strategy maker, job results, recorded candles and options history.
          </p>
          <div className="settings-backup-row">
            <a className="settings-button" href={BACKUP_URL} download>
              Download backup
            </a>
            {status && (
              <span className="hint">
                {formatBytes(status.bytes)} in {status.files} {status.files === 1 ? 'file' : 'files'}, before compression
              </span>
            )}
          </div>
        </div>
      </section>
      <section className="settings-group">
        <h3>Restore</h3>
        <div className="settings-card">
          <p className="hint">Replaces all data with a backup's when the server is next restarted. The data from before is kept in the data folder.</p>
          <div className="settings-backup-row">
            <button type="button" onClick={() => input.current?.click()} disabled={uploading}>
              Restore from file...
            </button>
            <input
              ref={input}
              type="file"
              accept=".gz,.tgz,application/gzip"
              hidden
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = ''; // the same file can be picked again
              }}
            />
          </div>
          {upload && (
            <div className="settings-upload" role="status">
              <progress max={upload.total || 1} value={upload.sent} />
              <span className="hint">
                {upload.sent < upload.total ? `Uploading ${upload.name}: ${formatBytes(upload.sent)} of ${formatBytes(upload.total)}` : `Checking ${upload.name}...`}
              </span>
            </div>
          )}
          {shownError && (
            <p className="settings-error" role="alert">
              {shownError}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
