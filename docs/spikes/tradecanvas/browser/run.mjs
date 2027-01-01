// Builds `page.ts`, serves it to headless Chromium, and saves what the page measured and a picture of it in `../evidence/`.
// Run from the repo root: node docs/spikes/tradecanvas/browser/run.mjs
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';

const root = import.meta.dirname;
const out = await mkdtemp(path.join(tmpdir(), 'tradecanvas-probe-'));
await build({ root, base: './', logLevel: 'error', configFile: false, build: { outDir: out, emptyOutDir: true, target: 'es2022' } });

const types = { '.html': 'text/html', '.js': 'text/javascript' };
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
  const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => 'report' in window, null, { timeout: 30_000 }).catch((error) => {
    throw new Error(`the page made no report: ${errors.join('; ')}`, { cause: error });
  });
  const report = await page.evaluate(() => window.report);
  // The user's own input, on the adapter's chart.
  const box = await page.locator('#adapter').boundingBox();
  const range = () => page.evaluate(() => window.visibleRange());
  const moved = async (act) => {
    await act();
    await page.waitForTimeout(600);
    return range();
  };
  await page.screenshot({ path: path.join(root, '..', 'evidence', 'adapter-in-chromium.png'), fullPage: true });
  await page.mouse.move(box.x + 300, box.y + 140);
  report.input = {
    before: await range(),
    afterDrag: await moved(async () => {
      await page.mouse.down();
      await page.mouse.move(box.x + 420, box.y + 140, { steps: 8 });
      await page.waitForTimeout(300);
      await page.mouse.up();
    }),
    afterWheel: await moved(() => page.mouse.wheel(0, -300)),
  };
  const output = `${JSON.stringify({ ...report, errors }, null, 2)}\n`;
  await writeFile(path.join(root, '..', 'evidence', 'browser-output.json'), output);
  process.stdout.write(output);
} finally {
  await browser.close();
  server.close();
  await rm(out, { recursive: true, force: true });
}
