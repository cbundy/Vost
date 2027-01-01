import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterEachCleanup, stubStorage, track } from '../state/stateTestKit';
import type { Command, CommandActions, CommandSource } from './commands';
import { labelScore, rankByLabel } from './labelRank';

afterEach(afterEachCleanup);

async function setup(over: Partial<CommandSource> = {}) {
  vi.resetModules();
  stubStorage();
  const commands = await import('./commands');
  const { useStore } = await import('../state/store');
  track(useStore);
  const names: (keyof CommandActions)[] = ['openMarket', 'pickTool', 'openSettings', 'openLink', 'openLayout', 'openAlerts', 'toggleReplay', 'openPineEditor', 'openAssistant', 'ask'];
  const actions = Object.fromEntries(names.map((n) => [n, vi.fn()])) as unknown as CommandActions;
  const source: CommandSource = {
    markets: [{ providerId: 'demo', symbol: 'DEMO' }, { providerId: 'demo', symbol: 'DEMO' }],
    favoriteTools: [],
    layouts: useStore.getState().savedLayouts,
    chart: { replay: false, canReplay: true, tape: false },
    settings: useStore.getState,
    actions,
    ...over,
  };
  const all = commands.buildCommands(source);
  return { ...commands, all, actions, useStore, source };
}

const labels = (list: Command[]) => list.map((c) => c.label);

describe('command list', () => {
  it('holds every rail entry and every Settings page, from those lists', async () => {
    const { all } = await setup();
    const { allEntries } = await import('./drawingRail');
    const { SETTINGS_PAGES } = await import('../components/SettingsDialog');
    const ids = new Set(all.map((c) => c.id));
    expect(allEntries().filter((e) => !ids.has(`tool:${e.key}`))).toEqual([]);
    expect(SETTINGS_PAGES.filter((p) => !ids.has(`page:${p.id}`))).toEqual([]);
    expect(ids.size).toBe(all.length);
  });

  it('gives every tool command its family name, the measure its own', async () => {
    const { all } = await setup();
    const { allEntries } = await import('./drawingRail');
    const detail = new Map(all.map((c) => [c.id, c.detail]));
    for (const e of allEntries()) expect([e.key, detail.get(`tool:${e.key}`)]).toEqual([e.key, expect.stringMatching(/./)]);
    expect(detail.get('tool:measure')).toBe('Measure');
    expect(detail.get('tool:brush')).toBe('Brush');
    expect(detail.get('tool:cursor.cross')).toBe('Cursor');
  });

  it('runs each command through its action', async () => {
    const { all, actions } = await setup();
    const run = (id: string) => all.find((c) => c.id === id)!.run();
    run('tool:trendLine');
    run('page:charts');
    run('page:manual');
    run('market:demo:DEMO');
    expect(actions.pickTool).toHaveBeenCalledWith('trendLine');
    expect(actions.openSettings).toHaveBeenCalledWith('charts');
    expect(actions.openLink).toHaveBeenCalledWith('/docs/');
    expect(actions.openMarket).toHaveBeenCalledWith({ providerId: 'demo', symbol: 'DEMO' });
  });

  it('lists the recent layouts but not the current one', async () => {
    const { useStore, source, buildCommands, actions } = await setup();
    const first = useStore.getState().savedLayouts.currentId;
    useStore.getState().createLayout('Second');
    const layouts = buildCommands({ ...source, layouts: useStore.getState().savedLayouts }).filter((c) => c.group === 'layouts');
    expect(layouts.map((c) => c.id)).toEqual([`layout:${first}`]);
    layouts[0].run();
    expect(actions.openLayout).toHaveBeenCalledWith(first);
  });

  it('leaves out what Vost cannot do now', async () => {
    const { all } = await setup({ chart: { replay: false, canReplay: false, tape: true } });
    expect(all.filter((c) => c.group === 'tools' || c.id === 'action:replay')).toEqual([]);
  });

  it('shows the favourite tools before anything is typed, else the shortcut tools', async () => {
    const plain = await setup();
    const home = (s: typeof plain) => s.rankCommands('', s.all).filter((c) => c.group === 'tools').map((c) => c.id);
    expect(home(plain)).toEqual(['tool:trendLine', 'tool:horizontalLine', 'tool:horizontalRay', 'tool:verticalLine', 'tool:crossLine']);
    expect(home(await setup({ favoriteTools: ['rectangle', 'gone'] }))).toEqual(['tool:rectangle']);
  });
});

describe('ranking', () => {
  it('gives the groups in order for no text, with no Trade or tour row', async () => {
    const { paletteSections, all, actions } = await setup();
    const sections = paletteSections('', all, [], false, actions);
    expect(sections.map((s) => s.title)).toEqual(['Look at a market', 'Tools', 'Set and forget', 'Build your own', 'Learn']);
    expect(labels(sections.flatMap((s) => s.commands)).filter((l) => /trade|tour|kata/i.test(l))).toEqual([]);
  });

  it('puts a label prefix before a word start, a substring and a group or keyword match', async () => {
    const { rankCommands } = await setup();
    const c = (label: string, keywords: string[] = []): Command => ({ id: label, label, group: 'tools', keywords, home: false, kind: 'run', run: () => {} });
    const list = [c('Other', ['ray']), c('Array'), c('X ray'), c('Ray'), c('Unrelated')];
    expect(labels(rankCommands('RAY', list))).toEqual(['Ray', 'X ray', 'Array', 'Other']);
  });

  it('finds commands by what is typed', async () => {
    const { rankCommands, all } = await setup();
    expect(rankCommands('line', all)[0].label).toBe('Trend Line');
    const charts = rankCommands('charts', all);
    expect(charts[0].id).toBe('page:charts');
    expect(charts.length).toBeGreaterThan(1);
    const settings = rankCommands('settings', all).map((c) => c.id);
    expect(settings).toEqual(expect.arrayContaining(['page:appearance', 'page:charts', 'page:shortcuts', 'page:performance']));
  });

  it('flips the countdown on the store, and back', async () => {
    const { rankCommands, all, useStore } = await setup();
    const toggle = rankCommands('countdown', all)[0];
    if (toggle.kind !== 'toggle') throw new Error('not a switch');
    const before = useStore.getState().barCountdown;
    expect(toggle.isOn()).toBe(before);
    toggle.run();
    expect(useStore.getState().barCountdown).toBe(!before);
    expect(toggle.isOn()).toBe(!before);
    toggle.run();
    expect(useStore.getState().barCountdown).toBe(before);
  });

  it('lists the Draw by holding box switch, which flips the pref', async () => {
    const { all, useStore } = await setup();
    const toggle = all.find((c) => c.id === 'toggle:drawByHoldingIntro');
    if (toggle?.kind !== 'toggle') throw new Error('not a switch');
    expect(toggle.label).toBe('Show Draw by holding at start');
    const before = useStore.getState().drawByHoldingIntro;
    expect(toggle.isOn()).toBe(before);
    toggle.run();
    expect(useStore.getState().drawByHoldingIntro).toBe(!before);
    expect(toggle.isOn()).toBe(!before);
  });

  it('offers only the ask row for unknown text, once the market search has answered', async () => {
    const { paletteSections, all, actions } = await setup();
    expect(paletteSections('zzqq', all, [], true, actions)).toEqual([]);
    const sections = paletteSections(' zzqq ', all, [], false, actions);
    expect(labels(sections.flatMap((s) => s.commands))).toEqual(['Ask the assistant: zzqq']);
    sections[0].commands[0].run();
    expect(actions.ask).toHaveBeenCalledWith('zzqq');
  });

  it('keeps the markets last and each one once', async () => {
    const { paletteSections, marketCommand, all, actions } = await setup();
    const found = [marketCommand({ providerId: 'demo', symbol: 'DEMO' }, actions), marketCommand({ providerId: 'binance', symbol: 'DEMOUSDT' }, actions)];
    const sections = paletteSections('de', all, found, false, actions);
    const last = sections[sections.length - 1];
    expect(last.title).toBe('Look at a market');
    expect(last.commands.map((c) => c.id)).toEqual(['market:demo:DEMO', 'market:binance:DEMOUSDT']);
    expect(sections.filter((s) => s.title === 'Look at a market')).toHaveLength(1);
  });
});

describe('label ranking', () => {
  it('scores a label start, then a word start, then a substring', () => {
    expect(['Fib Channel', 'Trend-Based Fib Time', 'Confibulator', 'Rectangle'].map((l) => labelScore(l, 'FIB'))).toEqual([0, 1, 2, null]);
  });

  it('orders matches best first, then in list order, and keeps all of them with nothing typed', () => {
    const items = ['Confib', 'Pitch fib', 'Fib B', 'Nothing', 'Fib A'];
    expect(rankByLabel(' fib ', items, (s) => s)).toEqual(['Fib B', 'Fib A', 'Pitch fib', 'Confib']);
    expect(rankByLabel('', items, (s) => s)).toEqual(items);
  });
});
