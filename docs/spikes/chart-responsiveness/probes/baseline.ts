// The baseline tables of the README: for each row and column, the median of the runs and their spread (lowest to
// highest). Run: timeout 60 node docs/spikes/chart-responsiveness/probes/baseline.ts
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { max, median } from '../../../../e2e/capture/perf.ts';

const raw = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'raw');
const files = readdirSync(raw).filter((f) => /^run\d+-timings\.txt$/.test(f)).sort();
const runs = files.map((f) => {
  const [head, ...lines] = readFileSync(path.join(raw, f), 'utf8').trim().split('\n');
  const columns = head.split('\t');
  return new Map(lines.map((l) => {
    const cells = l.split('\t');
    return [cells.slice(0, 3).join(' '), Object.fromEntries(columns.map((c, i) => [c, cells[i]]))];
  }));
});

/** `median (lowest-highest)` of one cell over the runs, or `-` where no run has it. */
function cell(key: string, column: string): string {
  const values = runs.map((r) => r.get(key)?.[column]).filter((v) => v !== undefined && v !== '-').map(Number);
  if (values.length === 0) return '-';
  const whole = (n: number) => (n < 100 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));
  return `${whole(median(values)!)} (${whole(-max(values.map((v) => -v))!)}-${whole(max(values)!)})`;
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
console.log(`Median of ${runs.length} runs (lowest-highest), all times in ms.`);
table('Continuous interactions', [
  ['frame_median_ms', 'frame median'], ['frame_p95_ms', 'frame p95'], ['frame_max_ms', 'frame max'], ['over_16_7', 'frames > 16.7'],
  ['over_50', 'frames > 50'], ['frames', 'frames'], ['longtask_max_ms', 'longest task'], ['loaf_max_ms', 'longest animation frame'],
  ['input_delay_max_ms', 'input delay'],
], (i) => !switches(i));
table('Switches', [['settle_median_ms', 'settle median'], ['settle_max_ms', 'settle max'], ['longtask_max_ms', 'longest task']], switches);
