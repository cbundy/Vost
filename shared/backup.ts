/** What `/api/backup` answers and `vost-backup.json`, the first entry of a backup archive, holds. */
export interface BackupManifest {
  format: number;
  app: 'vost';
  /** The server version that made the backup. */
  version: string;
  /** ISO time the backup was made. */
  created: string;
  files: number;
  bytes: number;
}

/** `GET /api/backup/status`. */
export interface BackupStatus {
  files: number;
  /** On-disk total of what a backup would hold, before compression. */
  bytes: number;
  /** The backup waiting for a restart, or null. */
  pending: BackupManifest | null;
}
