/**
 * The command palette's one list of what it can find and run, built from the sources the rest of the app uses (the
 * rail's tools, the Settings pages, the chart toggles, the saved layouts), and the pure ranking of typed text.
 */
import { SETTINGS_PAGES, type SettingsPageId } from '../components/SettingsDialog';
import { CHART_TOGGLES, type ChartToggleState } from './chartToggles';
import { DRAWING_TOOL_KEYS } from './drawingKeys';
import { allEntries, GROUP_LABELS } from './drawingRail';
import { toRow } from './providers/searchAll';
import { activeMarket, recent, type SavedLayoutsState } from './savedLayouts';

/** The sections, in the order the palette and the list hold them. */
export const COMMAND_GROUPS = {
  market: 'Look at a market',
  tools: 'Tools',
  forget: 'Set and forget',
  build: 'Build your own',
  learn: 'Learn',
  settings: 'Settings',
  layouts: 'Layouts',
} as const;

export type CommandGroup = keyof typeof COMMAND_GROUPS;

export type Command = {
  /** `<source>:<key>`. */
  id: string;
  label: string;
  group: CommandGroup;
  detail?: string;
  /** Matched like the group's name: after every label match. */
  keywords: string[];
  /** Shown before anything is typed. */
  home: boolean;
} & (
  | { kind: 'run'; verb?: string; run(): void }
  /** A switch: running it flips it and leaves the palette open. */
  | { kind: 'toggle'; isOn(): boolean; run(): void }
);

export interface MarketPick {
  providerId: string;
  symbol: string;
  label?: string;
}

export interface CommandActions {
  openMarket(pick: MarketPick): void;
  pickTool(entryKey: string): void;
  openSettings(page?: SettingsPageId): void;
  openLink(href: string): void;
  openLayout(id: string): void;
  openAlerts(): void;
  toggleReplay(): void;
  openPineEditor(): void;
  openAssistant(): void;
  ask(text: string): void;
}

export interface CommandSource {
  /** The current symbol, then the active watchlist's. */
  markets: readonly MarketPick[];
  favoriteTools: readonly string[];
  layouts: SavedLayoutsState;
  chart: { replay: boolean; canReplay: boolean; tape: boolean };
  /** Read at each use, so a switch shows the setting as it is now. */
  settings(): ChartToggleState;
  actions: CommandActions;
}

/** How many tools the empty view shows: favourites, else the first shortcut tools. */
const HOME_TOOLS = 5;

export const marketId = (m: MarketPick): string => `market:${m.providerId}:${m.symbol}`;

export function marketCommand(m: MarketPick, actions: CommandActions): Command {
  const row = toRow(m.providerId, { symbol: m.symbol, label: m.label });
  const name = row.label === m.symbol ? '' : row.label;
  return {
    id: marketId(m),
    label: row.prefixed,
    group: 'market',
    detail: [name, row.market].filter(Boolean).join(' · '),
    keywords: [m.symbol, name].filter(Boolean),
    home: true,
    kind: 'run',
    verb: 'Open',
    run: () => actions.openMarket({ providerId: m.providerId, symbol: m.symbol }),
  };
}

export function askCommand(text: string, actions: CommandActions): Command {
  return { id: 'ask', label: `Ask the assistant: ${text}`, group: 'build', keywords: [], home: false, kind: 'run', run: () => actions.ask(text) };
}

export function buildCommands(src: CommandSource): Command[] {
  const { actions, chart } = src;
  const run = (id: string, group: CommandGroup, label: string, detail: string, verb: string, fn: () => void, extra: { home?: boolean; keywords?: string[] } = {}): Command => ({
    id,
    group,
    label,
    detail,
    verb,
    keywords: extra.keywords ?? [],
    home: extra.home ?? true,
    kind: 'run',
    run: fn,
  });

  const markets = new Map(src.markets.map((m) => [marketId(m), marketCommand(m, actions)]));

  // The Tape view has no drawing tools.
  const entries = chart.tape ? [] : allEntries();
  const favorites = src.favoriteTools.filter((k) => entries.some((e) => e.key === k)).slice(0, HOME_TOOLS);
  const homeTools = new Set<string>(favorites.length > 0 ? favorites : DRAWING_TOOL_KEYS.slice(0, HOME_TOOLS).map((k) => k.tool));
  const tools = entries.map((e) =>
    run(`tool:${e.key}`, 'tools', e.label, GROUP_LABELS[e.group], '', () => actions.pickTool(e.key), { home: homeTools.has(e.key), keywords: [GROUP_LABELS[e.group], e.section, 'drawing'] }),
  );

  const forget = [
    run('action:alerts', 'forget', 'Alerts', 'Price, indicator and drawing alerts', 'Open', actions.openAlerts),
    ...(chart.replay || chart.canReplay
      ? [run('action:replay', 'forget', chart.replay ? 'Leave replay' : 'Replay', 'Replay the chart bar by bar', chart.replay ? 'Leave' : 'Start', actions.toggleReplay)]
      : []),
  ];
  const build = [
    run('action:pine', 'build', 'Pine Editor', 'Write an indicator or a strategy', 'Open', actions.openPineEditor, { keywords: ['script'] }),
    run('action:assistant', 'build', 'Assistant', 'Ask about the chart, alerts and Pine', 'Open', actions.openAssistant, { keywords: ['ask', 'chat'] }),
  ];

  const learn: Command[] = [];
  const pages: Command[] = [run('action:settings', 'settings', 'Open settings', 'Settings', 'Open', () => actions.openSettings(), { home: false })];
  for (const p of SETTINGS_PAGES) {
    if (p.group === 'App') pages.push(run(`page:${p.id}`, 'settings', p.label, 'Settings page', 'Open', () => actions.openSettings(p.id), { home: false }));
    else if (p.id === 'manual') learn.push(run(`page:${p.id}`, 'learn', p.label, 'The guide, built in and working offline', 'Open', () => actions.openLink(p.href), { keywords: ['docs', 'help'] }));
    else learn.push(run(`page:${p.id}`, 'learn', p.label, 'What changed, on GitHub', 'Open', () => actions.openLink(p.href), { home: false, keywords: ['help'] }));
  }

  const toggles = CHART_TOGGLES.map(
    (t): Command => ({
      id: `toggle:${t.key}`,
      label: t.label,
      group: 'settings',
      detail: t.hint,
      keywords: [...t.keywords],
      home: false,
      kind: 'toggle',
      isOn: () => src.settings()[t.key],
      run: () => t.set(src.settings(), !src.settings()[t.key]),
    }),
  );

  const layouts = recent(src.layouts).map((l) => run(`layout:${l.id}`, 'layouts', l.name, activeMarket(l.layout), 'Open', () => actions.openLayout(l.id), { home: false }));

  return [...markets.values(), ...tools, ...forget, ...build, ...learn, ...pages, ...toggles, ...layouts];
}

/** 0 the label starts with the text, 1 a word of it does, 2 it contains it, 3 only its group or a keyword does. */
function score(c: Command, q: string): number | null {
  const label = c.label.toLowerCase();
  if (label.startsWith(q)) return 0;
  for (let i = label.indexOf(q); i > 0; i = label.indexOf(q, i + 1)) {
    if (!/[\p{L}\p{N}]/u.test(label[i - 1])) return 1;
  }
  if (label.includes(q)) return 2;
  return [COMMAND_GROUPS[c.group], ...c.keywords].some((t) => t.toLowerCase().includes(q)) ? 3 : null;
}

/** The matches, best first and then in list order; with nothing typed, the empty view's commands. */
export function rankCommands(query: string, commands: readonly Command[]): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands.filter((c) => c.home);
  return commands
    .flatMap((c) => {
      const s = score(c, q);
      return s === null ? [] : [{ c, s }];
    })
    .sort((a, b) => a.s - b.s)
    .map((x) => x.c);
}

export interface CommandSection {
  /** '' for the lone ask row. */
  title: string;
  commands: Command[];
}

/**
 * What the palette lists. Sections come in the order of their best row, except the markets, which are last so that
 * rows arriving from the search never move the ones above. `found` are the search's markets; while `searching` the
 * ask row is held back.
 */
export function paletteSections(query: string, commands: readonly Command[], found: readonly Command[], searching: boolean, actions: CommandActions): CommandSection[] {
  const text = query.trim();
  const ranked = rankCommands(text, commands);
  const groups = new Map<CommandGroup, Command[]>();
  for (const c of ranked) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  if (text) {
    const own = groups.get('market') ?? [];
    const ids = new Set(own.map((c) => c.id));
    const markets = [...own, ...found.filter((c) => !ids.has(c.id))];
    groups.delete('market');
    if (markets.length > 0) groups.set('market', markets);
  }
  const sections = [...groups].map(([g, list]) => ({ title: COMMAND_GROUPS[g], commands: list }));
  if (sections.length === 0 && text && !searching) return [{ title: '', commands: [askCommand(text, actions)] }];
  return sections;
}
