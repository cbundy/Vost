import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { anchorsOf } from '../guide-anchors.ts';
import { FONT_FILES, renderManual } from './render.ts';
import type { Source } from './render.ts';

const ROOT = path.resolve(__dirname, '..', '..');
const VERSION = '9.8.7';
const GH = 'https://github.com/cbundy/Vost/blob/v9.8.7';

function memory(files: Record<string, string>): Source {
  return {
    exists: (p) => p in files,
    read: (p) => files[p],
    list: (dir) => Object.keys(files).filter((f) => path.posix.dirname(f) === dir).map((f) => path.posix.basename(f)),
  };
}

/** A minimal manual: an index listing `page.md`, the page itself and the five reference docs. */
function fixture(page: string, extra: Record<string, string> = {}): Source {
  const files: Record<string, string> = {
    'docs/guide/README.md': '# Guide\n\n| Page | About |\n|---|---|\n| [The page](page.md) | x |\n',
    'docs/guide/page.md': page,
    'docs/evidence/a/shot.png': 'png',
    'docs/DATA-SOURCES.md': '# Data sources\n',
    'docs/DEPLOYMENT.md': '# Deployment\n\n## Docker\n',
    'docs/PINE.md': '# Pine\n',
    'docs/STRATEGIES.md': '# Strategies\n',
    'docs/third-party-notices.md': '# Notices\n',
    ...extra,
  };
  return memory(files);
}

const pageOf = (src: Source): string => renderManual(src, VERSION).pages.get('docs/page.html') as string;

describe('renderManual on fixtures', () => {
  it('writes the index, the page and the reference docs', () => {
    const { pages } = renderManual(fixture('# Page\n'), VERSION);
    expect([...pages.keys()].sort()).toEqual([
      'docs/index.html',
      'docs/page.html',
      'docs/ref/DATA-SOURCES.html',
      'docs/ref/DEPLOYMENT.html',
      'docs/ref/PINE.html',
      'docs/ref/STRATEGIES.html',
      'docs/ref/third-party-notices.html',
    ]);
  });

  it('puts the search field in the header, between the version and Back to chart, and loads its script', () => {
    const html = pageOf(fixture('# Page\n'));
    expect(html).toMatch(/<span class="ver">v9\.8\.7<\/span><div class="search"><input type="search" aria-label="Search the manual" placeholder="Search the manual"[^\n]*<a class="back"/);
    expect(html).toContain('<script type="module" src="/docs/search.js"></script>\n</head>');
  });

  it('rewrites a .md link, keeping its anchor, to the absolute served path', () => {
    const html = pageOf(fixture('# Page\n\nSee [docker](../DEPLOYMENT.md#docker) and [home](README.md).\n'));
    expect(html).toContain('<a href="/docs/ref/DEPLOYMENT.html#docker">docker</a>');
    expect(html).toContain('<a href="/docs/">home</a>');
  });

  it('copies a relative image to a served path and lists it', () => {
    const src = fixture('# Page\n\n![A shot](../evidence/a/shot.png)\n');
    const out = renderManual(src, VERSION);
    expect(out.pages.get('docs/page.html')).toContain('<img src="/docs/img/a/shot.png" alt="A shot" loading="lazy">');
    expect([...out.images]).toEqual([['docs/evidence/a/shot.png', 'docs/img/a/shot.png']]);
  });

  it('sends other repo files to the tag-pinned GitHub URL in a new tab', () => {
    const html = pageOf(fixture('# Page\n\n[readme](../../README.md) [spike](../spikes/x/README.md#top) [l](../../LICENSE)\n'));
    expect(html).toContain(`<a href="${GH}/README.md" target="_blank" rel="noopener">readme</a>`);
    expect(html).toContain(`<a href="${GH}/docs/spikes/x/README.md#top" target="_blank" rel="noopener">spike</a>`);
    expect(html).toContain(`href="${GH}/LICENSE"`);
  });

  it('leaves external and in-page links alone', () => {
    const html = pageOf(fixture('# Page\n\n[a](https://example.com/x) [b](#page) [c](mailto:a@b.c)\n'));
    expect(html).toContain('<a href="https://example.com/x">a</a>');
    expect(html).toContain('<a href="#page">b</a>');
    expect(html).toContain('<a href="mailto:a@b.c">c</a>');
  });

  it('escapes raw HTML instead of passing it through', () => {
    const html = pageOf(fixture('# Page\n\nResults · <metric> and <script>alert(1)</script>\n\n<div onclick="x()">hi</div>\n'));
    expect(html).toContain('&lt;metric&gt;');
    expect(html).not.toContain('<metric>');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<div onclick');
  });

  it('gives headings the ids of anchorsOf, repeats numbered', () => {
    const md = '# Page\n\n## Same\n\ntext\n\n## Same\n\n## The `Build` [setting](README.md)\n\n```\n## not a heading\n```\n';
    const html = pageOf(fixture(md));
    const ids = [...html.matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['page', 'same', 'same-1', 'the-build-setting']);
    expect(new Set(ids)).toEqual(anchorsOf(md));
  });

  it('renders a GFM table as a table', () => {
    const html = pageOf(fixture('# Page\n\n| A | B |\n|---|---|\n| 1 | 2 |\n'));
    expect(html).toContain('<table>');
    expect(html).toContain('<td>1</td>');
  });

  it('marks the current page in the navigation and links back to the app', () => {
    const html = pageOf(fixture('# Page\n'));
    expect(html).toContain('<a href="/docs/page.html" aria-current="page">The page</a>');
    expect(html).toContain('<a href="/docs/">Guide index</a>');
    expect(html).toContain('<a class="back" href="/">Back to chart</a></header>');
    expect(html).toContain('v9.8.7');
  });

  it('throws, naming the file, for a missing image', () => {
    expect(() => renderManual(fixture('# Page\n\n![x](../evidence/none.png)\n'), VERSION)).toThrow(/docs\/guide\/page\.md: image .*none\.png/);
  });

  it('throws, naming the file, for a missing link target', () => {
    expect(() => renderManual(fixture('# Page\n\n[x](gone.md)\n'), VERSION)).toThrow(/docs\/guide\/page\.md: link .*gone\.md/);
  });

  it('throws, naming the file, for an anchor the target does not have', () => {
    expect(() => renderManual(fixture('# Page\n\n[x](../DEPLOYMENT.md#nope)\n'), VERSION)).toThrow(/docs\/guide\/page\.md: link .*#nope/);
  });

  it('throws for a guide page the index does not list', () => {
    expect(() => renderManual(fixture('# Page\n', { 'docs/guide/stray.md': '# Stray\n' }), VERSION)).toThrow(/stray\.md: is not listed/);
  });
});

describe('the OpenMarket look of the manual', () => {
  const omCss = readFileSync(path.join(ROOT, 'client/src/themes/openmarket.css'), 'utf8');
  const tokensOf = (css: string): Map<string, string> => {
    const block = /:root\[data-theme='openmarket'\]\s*\{([^}]*)\}/.exec(css)![1];
    return new Map([...block.matchAll(/(--[\w-]+):\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
  };
  const html = pageOf(fixture('# Page\n'));
  const manual = tokensOf(html);

  it('declares every token with the value it has in openmarket.css', () => {
    const app = tokensOf(omCss);
    for (const name of ['--bg', '--panel', '--panel-2', '--border', '--border-2', '--text', '--muted', '--accent', '--accent-2']) expect(manual.has(name), name).toBe(true);
    for (const [name, value] of manual) {
      // --radius and --radius-sm are the :root ones of styles.css, which the app's theme leaves as they are.
      if (name === '--radius' || name === '--radius-sm') continue;
      expect(value.toLowerCase(), name).toBe(app.get(name)?.toLowerCase());
    }
  });

  it.each(['gray', 'light', 'cream'])('declares the %s block with the values it has in modes.css', (mode) => {
    const modes = readFileSync(path.join(ROOT, 'client/src/themes/modes.css'), 'utf8');
    const blockOf = (css: string): string => new RegExp(`:root\\[data-theme='openmarket'\\]\\[data-mode='${mode}'\\]\\s*\\{([^}]*)\\}`).exec(css)![1].replace(/\/\*[\s\S]*?\*\//g, '');
    const decls = (css: string): Map<string, string> => new Map([...blockOf(css).matchAll(/(?<![\w-])((?:--)?[\w-]+):\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim().toLowerCase()]));
    const app = decls(modes);
    const own = decls(html);
    // every colour token the manual's dark block sets is set again, so no dark colour shows in the mode
    for (const [name, value] of manual) if (/^(#|rgb)/.test(value)) expect(own.has(name), name).toBe(true);
    for (const [name, value] of own) expect(value, name).toBe(app.get(name));
    expect(own.get('color-scheme')).toBe(app.get('color-scheme'));
  });

  it('declares Flat\'s Dark tokens with the values they have in flat.css', () => {
    const flat = readFileSync(path.join(ROOT, 'client/src/themes/flat.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selector = ":root[data-theme='openmarket'][data-look='flat'][data-mode='dark']";
    const decls = (css: string): Map<string, string> => {
      const at = css.indexOf(`${selector}{`) >= 0 ? css.indexOf(`${selector}{`) : css.indexOf(`${selector} {`);
      expect(at).toBeGreaterThanOrEqual(0);
      const block = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
      return new Map([...block.matchAll(/(--[\w-]+):\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
    };
    const app = decls(flat);
    const own = decls(html);
    for (const [name, value] of own) expect(value, name).toBe(app.get(name));
    // every token of the manual that Flat darkens is set again
    for (const name of app.keys()) if (manual.has(name)) expect(own.has(name), name).toBe(true);
  });

  it('has no colour of its own in the plain stylesheet: the theme blocks give them all', () => {
    const plain = /:root\{([^}]*)\}/.exec(html)![1];
    expect(plain).toBe('color-scheme:dark');
    for (const old of ['#09090b', '#111114', '#3b82f6', '#60a5fa']) expect(html).not.toContain(old);
    // every token the plain rules read is one the dark block declares
    for (const [, name] of html.matchAll(/var\((--[\w-]+)/g)) expect(manual.has(name), name).toBe(true);
  });

  it('gives Back to chart the look of the app\'s ghost button, in one rule set', () => {
    const rules = [...html.matchAll(/([^{}\n]*\.back[^{}]*)\{([^}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
    const rest = rules.find(([sel]) => sel === 'header.doc-head .back')![1];
    expect(rest).toContain('border:1px solid transparent');
    expect(rest).toContain('border-radius:var(--radius-sm)');
    expect(rest).toContain('padding:5px 10px');
    expect(rest).toContain('color:var(--muted)');
    expect(rules.find(([sel]) => sel === 'header.doc-head .back:hover')![1]).toBe('background:var(--hover);color:var(--text)');
    expect(rules.find(([sel]) => sel === 'header.doc-head .back:focus-visible')![1]).toBe('outline:1px solid var(--accent);outline-offset:0');
    for (const [sel, body] of rules) expect(body, sel).not.toMatch(/--border-2|--panel-2/);
    expect(rules.filter(([sel]) => sel.includes('data-theme'))).toEqual([]);
  });

  it('is off by default: <html> carries no data-theme', () => {
    expect(html).toContain('<html lang="en">\n');
    expect(html).not.toMatch(/<html[^>]*data-theme/);
  });

  it('loads its faces from the server, each a file of an installed package', () => {
    for (const f of FONT_FILES) {
      expect(html).toContain(`url('/docs/fonts/${f.file}')`);
      expect(existsSync(path.join(ROOT, 'node_modules/@fontsource', f.pkg, 'files', f.file)), f.file).toBe(true);
      expect(omCss).toContain(`@fontsource/${f.pkg}/files/${f.file}`);
    }
    expect([...omCss.matchAll(/@font-face/g)].length).toBe(FONT_FILES.length);
  });
});

describe('renderManual on the repo', () => {
  const disk: Source = {
    exists: (p) => existsSync(path.join(ROOT, p)),
    read: (p) => (existsSync(path.join(ROOT, p)) ? readFileSync(path.join(ROOT, p), 'utf8') : undefined),
    list: (dir) => readdirSync(path.join(ROOT, dir)),
  };
  const { pages, images, files } = renderManual(disk, VERSION);
  const guideFiles = readdirSync(path.join(ROOT, 'docs/guide')).filter((f) => f.endsWith('.md'));

  it('has an output page for every guide page, with the index as index.html', () => {
    expect(pages.has('docs/index.html')).toBe(true);
    for (const f of guideFiles.filter((n) => n !== 'README.md')) expect(pages.has(`docs/${f.replace(/\.md$/, '.html')}`)).toBe(true);
    expect(pages.size).toBe(guideFiles.length + 5);
  });

  it('gives every guide heading the id anchorsOf computes', () => {
    for (const f of guideFiles) {
      const out = f === 'README.md' ? 'docs/index.html' : `docs/${f.replace(/\.md$/, '.html')}`;
      const ids = [...(pages.get(out) as string).matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids), f).toEqual(anchorsOf(readFileSync(path.join(ROOT, 'docs/guide', f), 'utf8')));
    }
  });

  it('resolves every /docs link to a page and its anchor, and every image to the copy list', () => {
    const idsOf = new Map<string, Set<string>>();
    for (const [out, html] of pages) idsOf.set(`/${out}`, new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])));
    const copied = new Set([...images.values()].map((o) => `/${o}`));
    for (const [out, html] of pages) {
      for (const m of html.matchAll(/<a href="(\/docs\/[^"#]*)(?:#([^"]*))?"/g)) {
        const url = m[1].endsWith('/') ? `${m[1]}index.html` : m[1];
        expect(idsOf.has(url), `${out}: ${m[1]}`).toBe(true);
        if (m[2]) expect(idsOf.get(url)!.has(m[2]), `${out}: ${m[1]}#${m[2]}`).toBe(true);
      }
      for (const m of html.matchAll(/<img src="([^"]+)"/g)) expect(copied.has(m[1]), `${out}: ${m[1]}`).toBe(true);
    }
    expect(images.size).toBeGreaterThan(200);
    for (const from of images.keys()) expect(existsSync(path.join(ROOT, from)), from).toBe(true);
  });

  it('makes no outside request: only GitHub link hrefs and in-text links leave the server', () => {
    // The one script of a page is the manual's own search box, served next to it.
    const own = '<script type="module" src="/docs/search.js"></script>';
    for (const [out, page] of pages) {
      expect(page.split(own).length, out).toBe(2);
      const html = page.replace(own, '');
      expect(html, out).not.toMatch(/<(script|link|iframe|embed|object)\b/i);
      expect(html, out).not.toMatch(/\b(src|srcset|poster)="(https?:)?\/\//i);
      expect(html, out).not.toMatch(/url\(\s*['"]?(https?:)?\/\//i);
      expect(html, out).not.toMatch(/@import/);
    }
  });

  it('has a search script that fetches only the index of its own server', () => {
    const script = readFileSync(path.join(ROOT, 'scripts/docs/search-client.js'), 'utf8');
    expect(script).not.toMatch(/https?:\/\/|\bimport\b|XMLHttpRequest|WebSocket|sendBeacon|innerHTML/);
    expect([...script.matchAll(/\bfetch\(([^)]*)\)/g)].map((m) => m[1])).toEqual(['INDEX_URL']);
    expect(script).toContain("const INDEX_URL = '/docs/search-index.json';");
  });

  it('indexes every page, and every entry points at a heading of the page it names', () => {
    const entries = JSON.parse(files.get('docs/search-index.json') as string) as { url: string; page: string; heading: string; text: string }[];
    const idsOfUrl = new Map<string, Set<string>>();
    for (const [out, html] of pages) idsOfUrl.set(`/${out.replace(/index\.html$/, '')}`, new Set([...html.matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1])));
    const indexed = new Map<string, Set<string>>([...idsOfUrl.keys()].map((url) => [url, new Set()]));
    for (const e of entries) {
      const [url, id] = e.url.split('#');
      expect(idsOfUrl.has(url), e.url).toBe(true);
      if (id !== undefined) expect(idsOfUrl.get(url)!.has(id), e.url).toBe(true);
      if (id !== undefined) indexed.get(url)!.add(id);
    }
    // every heading of every page has its entry
    expect(indexed).toEqual(idsOfUrl);
  });

  it('shows <metric> as text on the backtesting page', () => {
    const html = pages.get('docs/backtesting.html') as string;
    expect(html).toContain('&lt;metric&gt;');
    expect(html).not.toContain('<metric>');
  });
});
