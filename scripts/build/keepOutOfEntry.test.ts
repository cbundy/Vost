// The check is run through a real Vite build of a small app with a package of its own.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { keepOutOfEntry } from './keepOutOfEntry.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Builds an app whose entry is `main`, beside a package `heavy` and a module `lazy.js` of its own. */
async function bundle(main: string, files: Record<string, string> = {}, manualChunks?: Record<string, string[]>) {
  const root = mkdtempSync(path.join(tmpdir(), 'entry-'));
  roots.push(root);
  const all = {
    'index.html': '<script type="module" src="/main.js"></script>',
    'main.js': main,
    'node_modules/heavy/package.json': '{ "name": "heavy", "type": "module", "main": "index.js" }',
    'node_modules/heavy/index.js': 'export const heavy = () => "heavy";',
    ...files,
  };
  for (const [name, source] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), source);
  }
  await build({ root, logLevel: 'silent', configFile: false, plugins: [keepOutOfEntry('heavy')], build: { write: false, rollupOptions: { output: { manualChunks } } } });
}

describe('keepOutOfEntry', () => {
  it('fails a build whose entry imports the package', async () => {
    await expect(bundle('import { heavy } from "heavy"; document.title = heavy();')).rejects.toThrow('heavy is in assets/index-');
  });

  it('fails when the package is in a chunk of its own that the entry imports', async () => {
    const main = 'import { heavy } from "heavy"; document.title = heavy();';
    await expect(bundle(main, {}, { vendor: ['heavy'] })).rejects.toThrow('heavy is in assets/vendor-');
  });

  it('passes a build that fetches the package only on demand', async () => {
    await expect(
      bundle('import("./lazy.js").then((m) => (document.title = m.title));', {
        'lazy.js': 'import { heavy } from "heavy"; export const title = heavy();',
      }),
    ).resolves.toBeUndefined();
  });
});
