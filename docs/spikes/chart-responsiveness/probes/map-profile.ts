// Attributes chart-perf CPU profiles to source files. Run: timeout 300 node docs/spikes/chart-responsiveness/probes/map-profile.ts <profiles dir>
// It builds the client again with a hidden source map into a temp dir and refuses to map unless the JavaScript is
// byte identical to client/dist (what the profiles were recorded against).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUCKETS, bucketProfile } from '../../../../e2e/capture/perf.ts';
import type { CallFrame, CpuProfile, Source } from '../../../../e2e/capture/perf.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const DIST = path.join(ROOT, 'client', 'dist');
const TOP = Number(process.env.MAP_PROFILE_TOP) || 8;

const dir = process.argv[2];
if (!dir) throw new Error('usage: node map-profile.ts <profiles dir>');
const profiles = readdirSync(dir).filter((f) => f.endsWith('.cpuprofile')).sort();
if (profiles.length === 0) throw new Error(`no .cpuprofile files in ${dir}`);

/** Where a drawing's time becomes a chart position: the functions' lines in the geometry source, read so they cannot go stale. */
const CONVERSION_FILE = 'client/src/lib/drawingGeometry.ts';
const conversionLines = readFileSync(path.join(ROOT, CONVERSION_FILE), 'utf8')
  .split('\n')
  .flatMap((line, i) => (/function (medianInterval|computeMedianInterval|lastAtOrBefore|timeToLogical)\b|gaps\.sort\(/.test(line) ? [i + 1] : []));
const conversionLabels = conversionLines.map((n) => ` ${CONVERSION_FILE}:${n}`);

const out = mkdtempSync(path.join(tmpdir(), 'vost-sourcemap-'));
try {
  execFileSync(
    process.execPath,
    [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'client/vite.config.ts', '--sourcemap', 'hidden', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const scripts = readdirSync(path.join(out, 'assets')).filter((f) => f.endsWith('.js')).sort();
  const differing = scripts.filter((f) => {
    const built = path.join(DIST, 'assets', f);
    return !existsSync(built) || !readFileSync(built).equals(readFileSync(path.join(out, 'assets', f)));
  });
  if (scripts.length === 0 || differing.length > 0) {
    throw new Error(`byte-identity check FAILED: these files of the source map build are not in client/dist byte for byte: ${differing.join(', ') || '(no scripts built)'}. Rebuild and record the profiles again.`);
  }
  console.log(`byte-identity check passed: ${scripts.length} scripts of the source map build equal client/dist`);

  const maps = new Map<string, SourceMap | null>();
  const mapOf = (url: string): SourceMap | null => {
    const name = path.basename(new URL(url).pathname);
    if (!maps.has(name)) {
      const file = path.join(out, 'assets', `${name}.map`);
      maps.set(name, existsSync(file) ? new SourceMap(JSON.parse(readFileSync(file, 'utf8'))) : null);
    }
    return maps.get(name)!;
  };
  const sourceOf = (frame: CallFrame): Source | null => {
    const map = frame.url.startsWith('http') ? mapOf(frame.url) : null;
    const entry = map?.findEntry(frame.lineNumber, frame.columnNumber);
    if (!entry || !('originalSource' in entry)) return null;
    // Sources are relative to the map's own folder, which is as deep below `out` as it would be below client/dist.
    const source = path.relative(ROOT, path.resolve(out, 'assets', entry.originalSource));
    const at = source.indexOf('node_modules/');
    const fromClient = source.indexOf('client/src/');
    const clean = at >= 0 ? source.slice(at) : fromClient >= 0 ? source.slice(fromClient) : source;
    return { path: clean, name: frame.functionName, line: entry.originalLine + 1 };
  };

  for (const file of profiles) {
    const profile = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as CpuProfile;
    const got = bucketProfile(profile, sourceOf);
    const busy = BUCKETS.reduce((sum, b) => sum + got.buckets[b], 0);
    console.log(`\n${file}: busy ${busy.toFixed(0)} ms, idle ${got.idle.toFixed(0)} ms`);
    for (const b of BUCKETS) console.log(`  ${b}\t${got.buckets[b].toFixed(1)} ms\t${busy ? ((100 * got.buckets[b]) / busy).toFixed(0) : 0}%`);
    const conversion = got.functions.filter((f) => conversionLabels.some((l) => f.label.endsWith(l))).reduce((sum, f) => sum + f.ms, 0);
    console.log(`  time-to-position\t${conversion.toFixed(1)} ms\t${busy ? ((100 * conversion) / busy).toFixed(2) : 0}%`);
    for (const f of got.functions.slice(0, TOP)) console.log(`    ${f.ms.toFixed(1)} ms\t[${f.bucket}] ${f.label}`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
