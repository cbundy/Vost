import { open } from 'node:fs/promises';

/** Makes a folder's entries (new files, renames) durable. Best effort: not every file system allows it. */
export async function syncDir(dir: string): Promise<void> {
  const handle = await open(dir, 'r').catch(() => null);
  if (!handle) return;
  try {
    await handle.sync();
  } catch {
    /* not supported here */
  } finally {
    await handle.close();
  }
}
