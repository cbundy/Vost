import { describe, expect, it } from 'vitest';
import { newGroup, newRule, singleRuleQuery, type ClusterQuery } from './clusterSearch';
import { CLUSTER_PRESETS_KEY, deletePreset, loadPresets, parsePresets, renamePreset, savePreset, savePresets } from './clusterSearchPresets';
import { cleanName } from './savedLayouts';
import { loadJson, seedStorageForTest } from './storage';

const query: ClusterQuery = { mode: 'or', groups: [newGroup([newRule({ side: 'buy' })]), { ...newGroup([newRule({ type: 'delta', minDelta: 7 }), newRule({ type: 'auction' })]), mode: 'or' }] };
/** A query without the ids, which a copy does not keep. */
const plain = ({ mode, groups }: ClusterQuery) => ({ mode, groups: groups.map((g) => ({ mode: g.mode, rules: g.rules.map(({ id: _id, ...rule }) => rule) })) });

describe('cluster search presets', () => {
  it('round trips through the stored document', () => {
    seedStorageForTest();
    savePresets(savePreset([], ' Buy walls ', query, 'visible'));
    expect(loadJson<{ version: number }>(CLUSTER_PRESETS_KEY, { version: 0 }).version).toBe(1);
    const [preset] = loadPresets();
    expect(preset).toMatchObject({ name: 'Buy walls', range: 'visible' });
    expect(plain(preset.query)).toEqual(plain(query));
  });

  it('saves over a name, renames and deletes', () => {
    let list = savePreset([], 'a', query, 'loaded');
    list = savePreset(list, 'b', query, 'loaded');
    list = savePreset(list, 'a', singleRuleQuery({ side: 'sell' }), 'visible');
    expect(list.map((p) => [p.name, p.range, p.query.groups.length])).toEqual([
      ['a', 'visible', 1],
      ['b', 'loaded', 2],
    ]);
    expect(savePreset(list, '  ', query, 'loaded')).toBe(list);
    expect(renamePreset(list, 'a', 'b')).toBe(list);
    expect(renamePreset(list, 'a', ' ')).toBe(list);
    expect(renamePreset(list, 'a', 'c').map((p) => p.name)).toEqual(['c', 'b']);
    expect(deletePreset(list, 'a').map((p) => p.name)).toEqual(['b']);
    expect(deletePreset(list, 'z')).toBe(list);
  });

  it('keeps a name that another one starts with apart, under the cleaned name', () => {
    const list = savePreset(savePreset([], 'Buy', query, 'loaded'), ' Buy stacks ', query, 'visible');
    expect(list.map((p) => p.name)).toEqual(['Buy', 'Buy stacks']);
    expect(list.find((p) => p.name === cleanName(' Buy stacks '))?.range).toBe('visible');
  });

  it('drops bad entries, keeping the good ones', () => {
    const good = { name: 'good', range: 'loaded', query: singleRuleQuery() };
    const withRule = (name: string, patch: object) => ({ name, range: 'loaded', query: { mode: 'and', groups: [{ mode: 'and', rules: [{ ...newRule(), ...patch }] }] } });
    seedStorageForTest({
      [CLUSTER_PRESETS_KEY]: {
        version: 1,
        presets: [
          null,
          { name: 'no query', range: 'loaded' },
          { ...good, name: ' ' },
          { ...good, name: 'bad range', range: 'all' },
          { ...good, name: 'no groups', query: { mode: 'and', groups: [] } },
          withRule('bad type', { type: 'size' }),
          withRule('bad side', { side: 'both' }),
          withRule('ratio 1', { ratio: 1 }),
          withRule('text', { minStack: '3' }),
          withRule('delta 0', { minDelta: 0 }),
          good,
          { ...good, range: 'visible' },
        ],
      },
    });
    expect(loadPresets().map((p) => [p.name, p.range])).toEqual([['good', 'loaded']]);
    expect(parsePresets({ version: 2, presets: [good] })).toEqual([]);
    expect(parsePresets('x')).toEqual([]);
  });
});
