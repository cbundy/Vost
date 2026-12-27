// Pure helpers of the chart-perf measurement: frame statistics, the TSV writer and CPU profile bucketing.

/** The `p`th percentile (0 to 100) with linear interpolation, so p50 is the median; null when there are no values. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = ((sorted.length - 1) * p) / 100;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

export const median = (values: readonly number[]): number | null => percentile(values, 50);

export const max = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => Math.max(a, b)));

/** One frame at 60 Hz, and the length from which a frame is a visible freeze. */
export const FRAME_BUDGET_MS = 16.7;
export const SLOW_FRAME_MS = 50;

/** How many frame times are over `limit` (a frame of exactly the limit is within it). */
export const countOver = (values: readonly number[], limit: number): number => values.filter((v) => v > limit).length;

export type Cell = string | number | null | undefined;

/** A tab separated table with a header line: numbers to one decimal, a missing value as `-`, rows in the order given. */
export function toTsv<K extends string>(columns: readonly K[], rows: ReadonlyArray<Partial<Record<K, Cell>>>): string {
  const cell = (v: Cell): string => (v === null || v === undefined ? '-' : typeof v === 'number' ? String(Math.round(v * 10) / 10) : v.replace(/[\t\n]/g, ' '));
  return [columns.join('\t'), ...rows.map((r) => columns.map((c) => cell(r[c])).join('\t'))].join('\n') + '\n';
}

export const BUCKETS = ['lightweight-charts', 'chart code', 'react', 'other'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** The bucket of a repository relative source path; null (nothing to map) is `other`. */
export function bucketOfSource(source: string | null): Bucket {
  if (source === null) return 'other';
  if (/(^|\/)node_modules\/(lightweight-charts|fancy-canvas)\//.test(source)) return 'lightweight-charts';
  if (/(^|\/)node_modules\/(react|react-dom|scheduler)\//.test(source)) return 'react';
  if (/(^|\/)client\/src\/components\/(chart\/|ChartPanel\.tsx$|usePineSeries\.ts$|pine\w*(Primitive|Paint)\.ts$)/.test(source)) return 'chart code';
  // The geometry the drawings and Pine primitives are painted with lives in lib, not beside them.
  if (/(^|\/)client\/src\/lib\/(drawing\w*\.ts$|geometry\/|pine\/(drawing|label|table)\w*\.ts$)/.test(source)) return 'chart code';
  return 'other';
}

export interface CallFrame {
  functionName: string;
  url: string;
  /** 0 based, as the profiler gives them. */
  lineNumber: number;
  columnNumber: number;
}

/** A Chrome DevTools CPU profile, as `Profiler.stop` answers it. */
export interface CpuProfile {
  nodes: Array<{ id: number; callFrame: CallFrame; children?: number[] }>;
  samples?: number[];
  timeDeltas?: number[];
}

export interface Source {
  path: string;
  name: string;
  line: number;
}

export interface Attribution {
  /** Self time in ms per bucket. */
  buckets: Record<Bucket, number>;
  idle: number;
  /** Self time in ms per mapped or native function, largest first. */
  functions: Array<{ label: string; bucket: Bucket; ms: number }>;
}

/** Nodes V8 makes up: they have no script and belong to no caller. */
const PSEUDO = new Set(['(root)', '(program)', '(idle)', '(garbage collector)']);

/**
 * Sums a profile's self time by bucket. A native function (a canvas call, say: no script) is charged to the script
 * function that called it. `sourceOf` maps a script frame to its source; a frame it cannot map counts as `other`.
 */
export function bucketProfile(profile: CpuProfile, sourceOf: (frame: CallFrame) => Source | null): Attribution {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parents = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parents.set(c, n.id);
  const self = new Map<number, number>();
  (profile.samples ?? []).forEach((id, i) => self.set(id, (self.get(id) ?? 0) + Math.max(0, profile.timeDeltas?.[i] ?? 0) / 1000));

  const buckets = Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<Bucket, number>;
  const functions = new Map<string, { label: string; bucket: Bucket; ms: number }>();
  let idle = 0;
  for (const [id, ms] of self) {
    const node = nodes.get(id);
    if (!node) continue;
    const own = node.callFrame;
    if (own.functionName === '(idle)') {
      idle += ms;
      continue;
    }
    let owner: CallFrame | null = null;
    if (!PSEUDO.has(own.functionName)) {
      for (let at: number | undefined = id; at !== undefined && !owner; at = parents.get(at)) {
        const frame = nodes.get(at)!.callFrame;
        if (frame.url) owner = frame;
      }
    }
    const source = owner ? sourceOf(owner) : null;
    const bucket = bucketOfSource(source?.path ?? null);
    buckets[bucket] += ms;
    const native = !own.url && !PSEUDO.has(own.functionName) ? `${own.functionName || '(native)'} (native) in ` : '';
    const label = source ? `${native}${source.name || '(anonymous)'} ${source.path}:${source.line}` : own.functionName || '(anonymous)';
    const seen = functions.get(label);
    if (seen) seen.ms += ms;
    else functions.set(label, { label, bucket, ms });
  }
  return { buckets, idle, functions: [...functions.values()].sort((a, b) => b.ms - a.ms) };
}
