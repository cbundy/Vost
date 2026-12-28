// The baseline and ranking tables of the README: for each row and column, the median of the runs and their spread
// (lowest to highest). Run: timeout 60 node docs/spikes/chart-responsiveness/probes/baseline.ts [prefix [old-prefix]]
// It reads raw/<prefix><n>-timings.txt (`run` when left out). With an old prefix every cell is `old -> new` medians, and
// `-` stands for a row or value the old runs do not have.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { max, median } from '../../../../e2e/capture/perf.ts';

const raw = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'raw');
const [prefix = 'run', oldPrefix] = process.argv.slice(2);

function read(name: string) {
  const files = readdirSync(raw).filter((f) => f.startsWith(name) && /^\d+-timings\.txt$/.test(f.slice(name.length))).sort();
  if (files.length === 0) throw new Error(`no raw/${name}<n>-timings.txt files`);
  const runs = files.map((f) => {
    const [head, ...lines] = readFileSync(path.join(raw, f), 'utf8').trim().split('\n');
    const columns = head.split('\t');
    return new Map(lines.map((l) => {
      const cells = l.split('\t');
      return [cells.slice(0, 3).join(' '), Object.fromEntries(columns.map((c, i) => [c, cells[i]]))];
    }));
  });
  return { files, runs };
}

const { files, runs } = read(prefix);
const old = oldPrefix === undefined ? null : read(oldPrefix).runs;

const whole = (n: number) => (n < 100 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));
const values = (of: typeof runs, key: string, column: string) => of.map((r) => r.get(key)?.[column]).filter((v) => v !== undefined && v !== '-').map(Number);

/** One cell: `median (lowest-highest)` over the runs, or `old -> new` medians when comparing; `-` where no run has it. */
function cell(key: string, column: string): string {
  const got = values(runs, key, column);
  if (old) {
    const before = values(old, key, column);
    const of = (v: number[]) => (v.length === 0 ? '-' : whole(median(v)!));
    return `${of(before)} -> ${of(got)}`;
  }
  if (got.length === 0) return '-';
  return `${whole(median(got)!)} (${whole(-max(got.map((v) => -v))!)}-${whole(max(got)!)})`;
}

function table(title: string, columns: Array<[string, string]>, wanted: (interaction: string) => boolean): void {
  console.log(`\n### ${title}\n`);
  console.log(`| Chart | CPU | Interaction | ${columns.map(([, label]) => label).join(' | ')} |`);
  console.log(`|---|---|---|${columns.map(() => '---|').join('')}`);
  for (const key of runs[0].keys()) {
    const [profile, throttle, interaction] = key.split(' ');
    if (wanted(interaction)) console.log(`| ${profile} | ${throttle} | ${interaction} | ${columns.map(([c]) => cell(key, c)).join(' | ')} |`);
  }
}

const switches = (i: string) => /^(symbol|tf|bars)-/.test(i);
console.log(old ? `Old -> new: medians of ${old.length} and ${runs.length} runs, all times in ms.` : `Median of ${runs.length} runs (lowest-highest), all times in ms.`);
table('Continuous interactions', [
  ['frame_median_ms', 'frame median'], ['frame_p95_ms', 'frame p95'], ['frame_max_ms', 'frame max'], ['over_16_7', 'frames > 16.7'],
  ['over_50', 'frames > 50'], ['frames', 'frames'], ['longtask_max_ms', 'longest task'], ['loaf_max_ms', 'longest animation frame'],
  ['input_delay_max_ms', 'input delay'],
], (i) => !switches(i));
table('Switches', [['settle_median_ms', 'settle median'], ['settle_max_ms', 'settle max'], ['longtask_max_ms', 'longest task']], switches);

// The ranking: each heavy chart interaction at 1x against its proposed budget, with where its CPU time went.
const FRAME_TARGET_MS = 16.7;
const SETTLE_TARGET_MS = 100;
/**
 * medianInterval, its sort and timeToLogical (the time to chart position conversion of drawings) by their lines at the
 * baseline commit, for attributions without a `time-to-position` line; map-profile.ts writes that line since fix 1.
 */
const CONVERSION = /client\/src\/lib\/drawingGeometry\.ts:(13|21|45)$/;

/** Per interaction: the share of busy CPU time (percent) of each bucket and of the conversion, in every run. */
const shares = new Map<string, Array<Record<string, number>>>();
for (const f of files) {
  let current: Record<string, number> = {};
  let busy = 0;
  let summed = false;
  for (const line of readFileSync(path.join(raw, f.replace('timings', 'attribution')), 'utf8').split('\n')) {
    const head = /^chart-perf-(.+)-desktop\.cpuprofile: busy (\d+) ms/.exec(line);
    const bucket = /^ {2}(lightweight-charts|chart code|react|other)\t([\d.]+) ms/.exec(line);
    const total = /^ {2}time-to-position\t([\d.]+) ms/.exec(line);
    const fn = /^ {4}([\d.]+) ms\t\[[^\]]+\] (.+)$/.exec(line);
    if (head) {
      busy = Number(head[2]);
      current = { conversion: 0 };
      summed = false;
      shares.set(head[1], [...(shares.get(head[1]) ?? []), current]);
    } else if (bucket) current[bucket[1]] = (100 * Number(bucket[2])) / busy;
    else if (total) {
      current.conversion = (100 * Number(total[1])) / busy;
      summed = true;
    } else if (!summed && fn && CONVERSION.test(fn[2])) current.conversion += (100 * Number(fn[1])) / busy;
  }
}

const value = (key: string, column: string) => median(runs.map((r) => Number(r.get(key)![column])))!;
const ranked = [...runs[0].keys()]
  .filter((key) => key.startsWith('heavy 1x '))
  .map((key) => {
    const interaction = key.split(' ')[2];
    const column = switches(interaction) ? 'settle_median_ms' : 'frame_p95_ms';
    const target = switches(interaction) ? SETTLE_TARGET_MS : FRAME_TARGET_MS;
    return { key, interaction, column, target, over: value(key, column) / target };
  })
  .sort((a, b) => b.over - a.over);
console.log('\n### Ranked\n');
console.log('| # | Interaction (heavy, 1x) | Measured | Budget | Times over | Chart library | Our chart code | of which time-to-position | React | Other |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
ranked.forEach((r, n) => {
  const share = (name: string) => `${Math.round(median(shares.get(r.interaction)!.map((s) => s[name]))!)}%`;
  const measured = `${r.column === 'frame_p95_ms' ? 'frame p95' : 'settle'} ${cell(r.key, r.column)} ms`;
  console.log(`| ${n + 1} | ${r.interaction} | ${measured} | ${r.target} ms | ${Math.round(r.over)}x | ${share('lightweight-charts')} | ${share('chart code')} | ${share('conversion')} | ${share('react')} | ${share('other')} |`);
});
