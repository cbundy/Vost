/** The names the backup and restore give a meaning to inside the data folder. */

export const MANIFEST_NAME = 'vost-backup.json';
export const FORMAT = 1;

export const BACKUP_TMP_PREFIX = '.backup-tmp-';
export const UPLOAD_PREFIX = '.restore-upload-';
export const BEFORE_PREFIX = '.before-restore-';
export const PENDING_DIR = '.restore-pending';
export const APPLYING_DIR = '.restore-applying';
/** Markers inside `.restore-applying`: the folder the old data goes to, and that all of it is there. */
export const BEFORE_MARKER = '.restore-before';
export const PHASE2_MARKER = '.restore-phase2';

const PREFIXES = [BACKUP_TMP_PREFIX, UPLOAD_PREFIX, BEFORE_PREFIX];
// `lost+found` belongs to the file system of a volume mounted as the data folder: it is not ours to read or move.
const NAMES = new Set([PENDING_DIR, APPLYING_DIR, BEFORE_MARKER, PHASE2_MARKER, 'lost+found']);

/** A top-level entry of the data folder that is never backed up, restored or moved aside. */
export const isReserved = (name: string): boolean => NAMES.has(name) || PREFIXES.some((p) => name.startsWith(p));
