// Reads openmarket.xyz/chart's published style sheets with plain HTTP (no browser: the site's bot check blocks
// headless Chromium) and writes the design values it measures into raw/openmarket-tokens.json.
// Only values are kept (custom properties, font families and weights, a few sizes); no stylesheet text is stored.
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

type Rule = { selector: string; body: string };

/** Flat rule list: also reaches the rules inside @media blocks, which hold no further nesting. */
function rulesOf(css: string): Rule[] {
  const out: Rule[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ selector: m[1].trim(), body: m[2] });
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
    if (/^(chart|Navbar|NumberInput|SegmentedControl|SearchField)-/.test(name)) sheets[name] = await get(url);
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
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
  process.stdout.write(`wrote ${OUT}: ${Object.keys(result.appearances.dark).length} dark tokens from ${names.length} style sheets\n`);
}

main().then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`fetch-tokens failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  },
);
