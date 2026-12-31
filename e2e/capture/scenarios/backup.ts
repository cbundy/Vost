import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { readTar } from '../../../server/backup/tar.ts';
import { openSettings, settingsDialog } from '../settings-dialog.ts';
import type { Scenario } from '../scenario.ts';

const WAITING = 'Restore waiting: restart the Vost server to finish';

async function entryNames(archive: Buffer): Promise<string[]> {
  async function* all() {
    yield gunzipSync(archive);
  }
  const names: string[] = [];
  for await (const entry of readTar(all())) names.push(entry.name);
  return names;
}

export const backup: Scenario = {
  name: 'backup',
  description:
    'Settings > Backup: the data size is shown; Download backup gives a gzip tar whose first entry is vost-backup.json; Restore from file with that download asks to confirm, shows the upload and then "Restore waiting: restart the Vost server to finish"; Cancel restore removes it; a file that is not a backup is refused in the page; captured in both looks',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const notes: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      notes.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const dialog = settingsDialog(page);
    const pending = async () => (await page.evaluate(() => fetch('/api/backup/status').then((r) => r.json()))) as { pending: unknown };
    const asked: string[] = [];
    page.on('dialog', (d) => {
      asked.push(d.message());
      void d.accept();
    });
    const restoreFile = async (file: string | { name: string; mimeType: string; buffer: Buffer }) => {
      const chooser = page.waitForEvent('filechooser');
      await dialog.getByRole('button', { name: 'Restore from file...' }).click();
      await (await chooser).setFiles(file);
    };
    let archive = Buffer.alloc(0);

    await ctx.step('open Settings > Backup', async () => {
      await page.goto('/');
      await ctx.waitForChart();
      await openSettings(page, 'Backup');
      await dialog.getByText(/in \d+ files?, before compression/).waitFor();
      await ctx.screenshot('page');
    });

    await ctx.step('download the backup', async () => {
      const download = page.waitForEvent('download');
      await dialog.getByRole('link', { name: 'Download backup' }).click();
      const got = await download;
      check('the file name', /^vost-backup-[\w.]+-\d{8}-\d{6}\.tar\.gz$/.test(got.suggestedFilename()), got.suggestedFilename());
      archive = await readFile(await got.path());
      const names = await entryNames(archive);
      check('a gzip tar with the manifest first', archive[0] === 0x1f && archive[1] === 0x8b && names[0] === 'vost-backup.json', names.join(', '));
    });

    await ctx.step('restore that download: confirm, upload, waiting', async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/backup/restore', async (route) => {
        await held;
        await route.fallback();
      });
      await restoreFile({ name: 'vost-backup.tar.gz', mimeType: 'application/gzip', buffer: archive });
      await dialog.locator('progress').waitFor();
      await ctx.screenshot('uploading');
      release();
      await dialog.getByText(WAITING).waitFor();
      await page.unroute('**/api/backup/restore');
      check('a confirm was asked first', asked.length === 1 && asked[0].startsWith('This replaces all your Vost data'), asked[0]);
      check('the server holds the restore', (await pending()).pending !== null);
      await ctx.screenshot('waiting');
    });

    await ctx.step('cancel it', async () => {
      await dialog.getByRole('button', { name: 'Cancel restore' }).click();
      await dialog.getByText(WAITING).waitFor({ state: 'detached' });
      check('nothing is waiting', (await pending()).pending === null);
    });

    await ctx.step('a file that is not a backup is refused', async () => {
      await restoreFile({ name: 'notes.tar.gz', mimeType: 'application/gzip', buffer: Buffer.from('some notes, not a backup') });
      const alert = dialog.getByRole('alert');
      await alert.waitFor();
      const message = await alert.innerText();
      check('the refusal is shown', message.startsWith('Not a Vost backup'), message);
      await alert.scrollIntoViewIfNeeded();
      await ctx.screenshot('refused');
    });

    await ctx.step('the Flat look', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', look: 'flat' });
      await page.reload();
      await ctx.waitForChart();
      await openSettings(page, 'Backup');
      await restoreFile({ name: 'vost-backup.tar.gz', mimeType: 'application/gzip', buffer: archive });
      await dialog.getByText(WAITING).waitFor();
      await ctx.screenshot('flat');
      await dialog.getByRole('button', { name: 'Cancel restore' }).click();
      await dialog.getByText(WAITING).waitFor({ state: 'detached' });
    });

    await ctx.writeText('checks', notes.join('\n') + '\n');
  },
};
