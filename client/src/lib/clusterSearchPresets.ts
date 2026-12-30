/**
 * Cluster search presets: a query and its range kept under a name, in their own server settings document. Pure
 * transforms; the dialog applies them.
 */
import { isValidRule, newGroup, newRule, type ClusterGroup, type ClusterMode, type ClusterQuery, type ClusterRange } from './clusterSearch';
import { cleanName } from './savedLayouts';
import { loadJson, saveJson } from './storage';

export const CLUSTER_PRESETS_KEY = 'clusterSearchPresets.v1';
export const CLUSTER_PRESETS_VERSION = 1;

export interface ClusterPreset {
  /** Names are unique. */
  name: string;
  query: ClusterQuery;
  range: ClusterRange;
}

/** A copy with new ids, so that a loaded preset's fields start afresh. */
export const copyQuery = ({ mode, groups }: ClusterQuery): ClusterQuery => ({
  mode,
  groups: groups.map((g) => ({ ...newGroup(g.rules.map(({ id: _id, ...rule }) => newRule(rule))), mode: g.mode })),
});

/** Saves under the name, over a preset of that name. An empty name changes nothing. */
export function savePreset(list: ClusterPreset[], name: string, query: ClusterQuery, range: ClusterRange): ClusterPreset[] {
  const n = cleanName(name);
  if (!n) return list;
  const preset = { name: n, query: copyQuery(query), range };
  return list.some((p) => p.name === n) ? list.map((p) => (p.name === n ? preset : p)) : [...list, preset];
}

/** An empty name, or another preset's, changes nothing. */
export function renamePreset(list: ClusterPreset[], from: string, to: string): ClusterPreset[] {
  const n = cleanName(to);
  if (!n || n === from || list.some((p) => p.name === n) || !list.some((p) => p.name === from)) return list;
  return list.map((p) => (p.name === from ? { ...p, name: n } : p));
}

export function deletePreset(list: ClusterPreset[], name: string): ClusterPreset[] {
  return list.some((p) => p.name === name) ? list.filter((p) => p.name !== name) : list;
}

const record = (raw: unknown): Record<string, unknown> | null => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null);
const isMode = (v: unknown): v is ClusterMode => v === 'and' || v === 'or';

function parseGroup(raw: unknown): ClusterGroup | null {
  const g = record(raw);
  if (!g || !isMode(g.mode) || !Array.isArray(g.rules) || g.rules.length === 0) return null;
  const rules = [];
  for (const x of g.rules) {
    const r = record(x);
    if (!r) return null;
    const { type, side, minVolume, minDelta, ratio, minStack } = newRule(r);
    const rule = newRule({ type, side, minVolume, minDelta, ratio, minStack });
    if (!isValidRule(rule)) return null;
    rules.push(rule);
  }
  return { ...newGroup(rules), mode: g.mode };
}

/** Reads the stored document. Another version or shape gives no presets; bad entries are dropped. */
export function parsePresets(raw: unknown): ClusterPreset[] {
  const doc = record(raw);
  if (!doc || doc.version !== CLUSTER_PRESETS_VERSION || !Array.isArray(doc.presets)) return [];
  const list: ClusterPreset[] = [];
  for (const x of doc.presets) {
    const p = record(x);
    const query = record(p?.query);
    if (!p || !query || !isMode(query.mode) || !Array.isArray(query.groups) || (p.range !== 'visible' && p.range !== 'loaded')) continue;
    const name = typeof p.name === 'string' ? cleanName(p.name) : null;
    if (!name || list.some((o) => o.name === name)) continue;
    const groups = query.groups.map(parseGroup);
    if (groups.length === 0 || groups.some((g) => g === null)) continue;
    list.push({ name, range: p.range, query: { mode: query.mode, groups: groups as ClusterGroup[] } });
  }
  return list;
}

export function loadPresets(): ClusterPreset[] {
  return parsePresets(loadJson<unknown>(CLUSTER_PRESETS_KEY, null));
}

export function savePresets(presets: ClusterPreset[]): { ok: boolean; error?: string } {
  return saveJson(CLUSTER_PRESETS_KEY, { version: CLUSTER_PRESETS_VERSION, presets });
}
