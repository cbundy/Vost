// Builds `page.ts`, serves it to headless Chromium, prints what the page measured and saves a picture of it.
// Run from the repo root: node docs/spikes/ferrochart/browser/run.mjs
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';

const root = import.meta.dirname;
const out = await mkdtemp(path.join(tmpdir(), 'ferrochart-probe-'));
await build({ root, base: './', logLevel: 'error', configFile: false, build: { outDir: out, emptyOutDir: true, target: 'es2022' } });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const server = createServer(async (request, response) => {
  const name = new URL(request.url, 'http://local').pathname.replace(/^\/$/, '/index.html');
  try {
    const body = await readFile(path.join(out, path.normalize(name)));
    response.writeHead(200, { 'content-type': types[path.extname(name)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 400 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => 'report' in window, null, { timeout: 30_000 });
  const report = await page.evaluate(() => window.report);
  await page.screenshot({ path: path.join(root, '..', 'evidence', 'adapter-in-chromium.png') });
  console.log(JSON.stringify({ ...report, errors }, null, 2));
} finally {
  await browser.close();
  server.close();
  await rm(out, { recursive: true, force: true });
}
