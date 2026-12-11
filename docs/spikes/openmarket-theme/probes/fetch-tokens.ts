// Reads openmarket.xyz/chart's published style sheets with plain HTTP (no browser: the site's bot check blocks
// headless Chromium) and writes the design values it measures into raw/openmarket-tokens.json.
// Only values are kept (custom properties, font families and weights, sizes of the page frame, selector and id
// names, the order of template ids); no stylesheet or script text is stored.
// It also reads the compiled component chunks of the page frame (top bar, toolbars, right drawer, footer), found
// by file-name prefix through the page's preload table, for the order of their controls.
// Run from the repo root: timeout 300 node docs/spikes/openmarket-theme/probes/fetch-tokens.ts
// Erasable TypeScript only (Node type stripping), exits on its own.
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://openmarket.xyz';
const PAGE = `${BASE}/chart`;
const OUT = path.join(import.meta.dirname, '..', 'raw', 'openmarket-tokens.json');
const STEP_TIMEOUT_MS = 30_000;

async function get(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(STEP_TIMEOUT_MS), headers: { accept: 'text/html,text/css,*/*' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** Preloaded sheets that hold the page frame's sizes (and the colour sheets the first run already read). */
const FRAME_SHEET = /^(chart|Navbar|NumberInput|SegmentedControl|SearchField|TradeRailShell|TBPanelWrapper|ScrollableContainer|TBSensitivityBar)-/;
/** Component chunks (by file-name prefix, found through `preload-table-*.js`) read for the order of the frame's controls. */
const FRAME_CHUNKS = ['Navbar', 'TradeRailShell', 'WidgetToolbar', 'TBPanelWrapper', 'chart'];
const CHUNK_BASE = 'https://assets.openmarket.xyz/chart/assets/';

type Rule = { selector: string; body: string };
type MediaRule = Rule & { media: string };

/** Flat rule list: also reaches the rules inside @media blocks, which hold no further nesting. */
function rulesOf(css: string): Rule[] {
  const out: Rule[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
}

/** Rules with the @media condition they sit in; @keyframes and @font-face blocks are skipped, nested rules dropped from the body. */
function rulesWithMedia(css: string, media = ''): MediaRule[] {
  const out: MediaRule[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    const prelude = css.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const inner = css.slice(open + 1, j - 1);
    if (/^@(media|supports|layer)/.test(prelude)) out.push(...rulesWithMedia(inner, prelude.startsWith('@media') ? prelude.replace(/\s+/g, '') : media));
    else if (!prelude.startsWith('@') && !prelude.startsWith('&')) {
      const own = inner.replace(/[^{};]+\{[^{}]*\}/g, '');
      for (const sel of prelude.split(',')) out.push({ selector: sel.trim(), body: own, media });
    }
    i = j;
  }
  return out;
}

function declarations(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of body.split(';')) {
    const i = d.indexOf(':');
    if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return out;
}

/** Custom properties of the rules whose selector is exactly `selector`; the first definition of a name wins. */
function customProps(rules: Rule[], selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) {
    if (r.selector !== selector) continue;
    for (const [k, v] of Object.entries(declarations(r.body))) if (k.startsWith('--') && !(k in out)) out[k] = v;
  }
  return out;
}

function firstDeclarations(rules: Rule[], selector: string, names: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) {
    if (r.selector !== selector) continue;
    const d = declarations(r.body);
    for (const n of names) if (n in d && !(n in out)) out[n] = d[n];
  }
  return out;
}


/** Which rules of which sheet belong to which region of the page frame. */
const FRAME_REGIONS: { region: string; sheet: RegExp; selector: RegExp }[] = [
  { region: 'globalNav', sheet: /^Navbar-/, selector: /^\.(global-nav|workspace-tab|top-bar-layouts|reach-out-btn|screenshot-btn|read-only-btn|tb-wallet|notification-bell|th-trade|profile-avatar|layouts-menu-frame|profile-menu-frame)/ },
  { region: 'globalNav', sheet: /^index-/, selector: /(^|\s)\.navbar\b/ },
  { region: 'chartToolbar', sheet: /^chart-/, selector: /^\.(ticker-bar|tb-(symbol|interval|chart-type|layout|options|panels|indicators|layers|ms|replay|standin|dial)|go-live-btn|mobile-trigger|chevron-btn|interval-btn|sliding-pill)/ },
  { region: 'leftToolbar', sheet: /^chart-/, selector: /^\.(tool-sidebar|tool-item\b|tool-item__(image|subtool|lock|submenu-arrow)|tool-widget|separator-chart-horizontal)/ },
  { region: 'frameLayout', sheet: /^chart-/, selector: /^\.(app-container|chart-with-toolbar|chart-area|chart-main-row|main-content-row|chart-surfaces|chart-layout|desktop-bottom-dock)/ },
  { region: 'rightDrawer', sheet: /^TradeRailShell-/, selector: /./ },
  { region: 'rightDrawer', sheet: /^chart-/, selector: /^\.(dock-drawer|chat-column|chart-and-chat-column|side-panel|hl-footer-trade-rail)/ },
  { region: 'rightDrawer', sheet: /^TBPanelWrapper-/, selector: /./ },
  { region: 'footer', sheet: /^chart-/, selector: /^\.(footer-(wrapper|container|bar|scrollable|left|right|plan|chat-toggle|chat-unread|community|undo|go-to|timezone|support|agents)|conn-chip|connection-btn|toolbar-sep|timezone-select|session-strip)/ },
  { region: 'phone', sheet: /^(chart|Navbar)-/, selector: /^(?!.*(:not\(|:where\(|titan-charts|polymarket|tc-|stats-|pbn|vbn|hlf|ink-))(.*\b(mobile|phone)\b.*)$/ },
  { region: 'phone', sheet: /^index-/, selector: /\.is-mobile .*(navbar|nav-button|layout-dropdown|help-button|settings-button|square-btn)/ },
];
const SIZE_PROP = /^(width|height|min-width|min-height|max-width|max-height|padding(-[a-z]+)?|margin(-[a-z]+)?|gap|row-gap|column-gap|border(-[a-z]+)?|border-radius|font-size|font-weight|top|right|bottom|left|inset|flex-direction|--[a-z0-9-]*(-h|-w|height|width|size|gap|pad|radius))$/;

type Sizes = Record<string, Record<string, Record<string, Record<string, string>>>>;

/** Sizes per region, sheet and selector (the sheet's per-component scope suffix removed). */
function frameSizes(sheets: Record<string, string>): Sizes {
  const out: Sizes = {};
  for (const [name, css] of Object.entries(sheets)) {
    const prefix = name.replace(/-[A-Za-z0-9_-]{8}\.css$/, '-*.css');
    for (const r of rulesWithMedia(css)) {
      const selector = r.selector.replace(/\[data-v-[0-9a-f]+\]/g, '').replace(/\s+/g, ' ');
      if (selector.length > 160 || /tooltip|:before|:after|::/.test(selector)) continue;
      for (const f of FRAME_REGIONS) {
        if (!f.sheet.test(name) || !f.selector.test(selector)) continue;
        const props: Record<string, string> = {};
        for (const [k, v] of Object.entries(declarations(r.body))) if (SIZE_PROP.test(k)) props[k] = v;
        if (Object.keys(props).length === 0) continue;
        const key = r.media ? `${selector} ${r.media}` : selector;
        const bucket = ((out[f.region] ??= {})[prefix] ??= {});
        bucket[key] = { ...bucket[key], ...props };
      }
    }
  }
  return out;
}

/** The chunk file names from the page's preload table (its first argument is the list of names). */
function preloadNames(table: string): string[] {
  const m = table.match(/\(\[((?:"[^"]+\.js",?)+)\]/);
  if (!m) throw new Error('preload table: name list not found');
  return [...m[1].matchAll(/"([^"]+\.js)"/g)].map((x) => x[1]);
}

const unique = <T>(list: T[]): T[] => [...new Set(list)];

/** Ids and class names (the `${...}` parts of template names replaced by `*`), component names and tool names, in the order a chunk slice names them. */
function tokensOf(js: string, componentNames: Map<string, string>) {
  const ids: string[] = [];
  const components: string[] = [];
  const tools: string[] = [];
  for (const m of js.matchAll(/class:`([^`]+)`|data-testid":`([^`]+)`|[^\w$.][A-Za-z]\(([\w$]{1,4})[,)]|(?<![\w$])name:`([A-Z][A-Za-z/ ]{2,30})`/g)) {
    if (m[1] || m[2]) for (const t of (m[1] ?? m[2]).split(/\s+/)) ids.push(t.replace(/\$\{[^}]*\}/g, '*'));
    else if (m[3] && componentNames.has(m[3])) components.push(componentNames.get(m[3])!);
    else if (m[4]) tools.push(m[4]);
  }
  return { ids: unique(ids), components: unique(components), tools: unique(tools) };
}

/** Component identifier to component name in a chunk (the minified `X=Q(L({__name:`Name`` form). */
function componentMap(js: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of js.matchAll(/([\w$]{1,4})=[\w$]{1,4}\([\w$]{1,4}\(\{(?:inheritAttrs:!1,)?__name:`(\w+)`/g)) out.set(m[1], m[2]);
  return out;
}

/** From the first marker to the first end marker after it (the end of the chunk when none is given). */
function between(js: string, start: string, end?: string | RegExp): string {
  const from = js.indexOf(start);
  if (from < 0) return '';
  const rest = js.slice(from + start.length);
  const to = end === undefined ? -1 : typeof end === 'string' ? rest.indexOf(end) : rest.search(end);
  return js.slice(from, to >= 0 ? from + start.length + to : undefined);
}

async function frameOrder(html: string) {
  const tableUrl = html.match(/data-kiyo-preload="([^"]*preload-table-[^"]+\.js)"/)?.[1];
  if (!tableUrl) throw new Error('preload table link not found');
  const names = preloadNames(await get(new URL(tableUrl, BASE).href));
  const chunks: Record<string, string> = {};
  const files: Record<string, string> = {};
  for (const prefix of FRAME_CHUNKS) {
    const file = names.find((n) => n.startsWith(`${prefix}-`) && /^[^-]+-[A-Za-z0-9_-]{8}\.js$/.test(n));
    if (!file) throw new Error(`frame chunk ${prefix}-*.js not in the preload table`);
    files[prefix] = file;
    chunks[prefix] = await get(CHUNK_BASE + file);
  }
  const chart = chunks.chart;
  const regions: { region: string; text: string; ns: Map<string, string> }[] = [
    { region: 'globalNav', text: between(chunks.Navbar, 'class:`global-nav navbar-content`'), ns: componentMap(chunks.Navbar) },
    { region: 'chartToolbar', text: between(chart, '__name:`TickerBar`', '__name:`'), ns: componentMap(chart) },
    { region: 'leftToolbar', text: between(chart, '"data-testid":`left-toolbar`', 'class:`chart-skeleton-container`'), ns: componentMap(chart) },
    { region: 'footer', text: between(chart, '__name:`Footer`', /__name:`(?!Footer`)/), ns: componentMap(chart) },
    { region: 'rightDrawer', text: chunks.TradeRailShell, ns: componentMap(chunks.TradeRailShell) },
    { region: 'favoritesBar', text: between(chart, '__name:`ToolsItemWidget`', '__name:`'), ns: componentMap(chart) },
    { region: 'symbolWidgetBar', text: chunks.WidgetToolbar, ns: componentMap(chunks.WidgetToolbar) },
    { region: 'panelWrapper', text: chunks.TBPanelWrapper, ns: componentMap(chunks.TBPanelWrapper) },
  ];
  const order: Record<string, { ids: string[]; components: string[]; tools: string[] }> = {};
  for (const r of regions) {
    if (!r.text) throw new Error(`frame region ${r.region}: marker not found`);
    order[r.region] = tokensOf(r.text, r.ns);
  }
  return { files, order };
}

async function main(): Promise<void> {
  const html = await get(PAGE);
  const sheetUrls = [...html.matchAll(/href="([^"]+\.css)"/g)].map((m) => new URL(m[1], PAGE).href);
  const unique = [...new Set(sheetUrls)];
  const sheets: Record<string, string> = {};
  for (const url of unique) sheets[url.split('/').pop()!] = await get(url);
  // Per-route chunks the page only preloads (the chart and navbar styles) hold the legend and bar sizes.
  const preloaded = [...html.matchAll(/data-kiyo-preload="([^"]+\.css)"/g)].map((m) => new URL(m[1], 'https://assets.openmarket.xyz').href);
  for (const url of preloaded) {
    const name = url.split('/').pop()!;
    if (FRAME_SHEET.test(name)) sheets[name] = await get(url);
  }

  const names = Object.keys(sheets);
  const index = names.find((n) => n.startsWith('index-'));
  const quasar = names.find((n) => n.startsWith('quasar-'));
  if (!index || !quasar) throw new Error(`stylesheets missing: ${names.join(', ')}`);
  const indexRules = rulesOf(sheets[index]);
  const quasarRules = rulesOf(sheets[quasar]);

  const fontsCss = await get(`${BASE}/chart/fonts/fonts.css`);
  const fonts: Record<string, { weights: string[]; styles: string[]; display: string[] }> = {};
  for (const m of fontsCss.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const d = declarations(m[1]);
    const family = (d['font-family'] ?? '').replace(/['"]/g, '');
    const f = (fonts[family] ??= { weights: [], styles: [], display: [] });
    for (const [key, list] of [['font-weight', f.weights], ['font-style', f.styles], ['font-display', f.display]] as const) {
      if (d[key] && !list.includes(d[key])) list.push(d[key]);
    }
  }

  const result = {
    fetchedAt: new Date().toISOString(),
    page: PAGE,
    stylesheets: names,
    appearances: {
      dark: customProps(indexRules, 'body[data-appearance=dark]'),
      gray: customProps(indexRules, 'body[data-appearance=gray]'),
      cream: customProps(indexRules, 'body[data-appearance=cream]'),
    },
    root: customProps(indexRules, ':root'),
    quasarBody: firstDeclarations(quasarRules, 'body', ['font-family', 'font-size', 'line-height']),
    quasarButton: {
      ...firstDeclarations(quasarRules, '.q-btn', ['font-size', 'font-weight', 'line-height', 'text-transform']),
      rectangleRadius: firstDeclarations(quasarRules, '.q-btn--rectangle', ['border-radius'])['border-radius'],
    },
    fonts,
    frame: { sizes: frameSizes(sheets), ...(await frameOrder(html)) },
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
  process.stdout.write(`wrote ${OUT}: ${Object.keys(result.appearances.dark).length} dark tokens from ${names.length} style sheets, ${Object.keys(result.frame.order).length} frame regions\n`);
}

main().then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`fetch-tokens failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  },
);
