/**
 * The search box of the built-in manual, served as /docs/search.js (scripts/docs/build.ts copies it). Plain browser
 * JavaScript: `rank` and `excerpt` are pure and tested in scripts/docs/search.test.ts; the rest wires the header
 * field. The index (/docs/search-index.json, see scripts/docs/search.ts) is fetched on first use. Index text reaches
 * the page only through `textContent`.
 */

const INDEX_URL = '/docs/search-index.json';
const LIMIT = 20;
const BEFORE = 30;
const LENGTH = 160;

const wordsOf = (query) => query.toLowerCase().split(/\s+/).filter(Boolean);

const hitsIn = (text, word) => text.split(word).length - 1;

/**
 * The sections holding every word of the query: heading matches first, then page title matches, then matches in the
 * text only; within each, the most hits first.
 */
export function rank(index, query, limit = LIMIT) {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  const found = [];
  for (const entry of index) {
    const heading = entry.heading.toLowerCase();
    const page = entry.page.toLowerCase();
    const all = `${heading}\n${page}\n${entry.text.toLowerCase()}`;
    if (!words.every((w) => all.includes(w))) continue;
    const tier = words.some((w) => heading.includes(w)) ? 0 : words.some((w) => page.includes(w)) ? 1 : 2;
    found.push({ entry, tier, hits: words.reduce((n, w) => n + hitsIn(all, w), 0) });
  }
  found.sort((a, b) => a.tier - b.tier || b.hits - a.hits);
  return found.slice(0, limit).map((f) => f.entry);
}

/** A short piece of the text around the first hit, as `{ text, mark }` segments: `mark` is true on a query word. */
export function excerpt(text, words) {
  // Longest first, so a word that starts with another one is marked whole.
  const alternatives = [...words].filter(Boolean).sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = alternatives.length === 0 ? null : new RegExp(`(${alternatives.join('|')})`, 'giu');
  const first = pattern ? text.search(pattern) : -1;
  let start = Math.max(0, first - BEFORE);
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space !== -1 && space < first) start = space + 1;
  }
  let end = Math.min(text.length, start + LENGTH);
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > start + BEFORE * 2) end = space;
  }
  const slice = text.slice(start, end);
  // With one capture group, `split` alternates plain text and matches.
  const segments = (pattern ? slice.split(pattern) : [slice]).map((part, i) => ({ text: part, mark: i % 2 === 1 }));
  if (start > 0) segments.unshift({ text: '… ', mark: false });
  if (end < text.length) segments.push({ text: ' …', mark: false });
  return segments.filter((s) => s.text !== '');
}

function wire(root) {
  const input = root.querySelector('input');
  const panel = root.querySelector('.results');
  const list = root.querySelector('[role=listbox]');
  const message = root.querySelector('[role=status]');
  let index = null;
  let loading = false;
  let active = -1;

  const close = () => {
    panel.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const activate = (i) => {
    const options = list.children;
    active = options.length === 0 ? -1 : (i + options.length) % options.length;
    [...options].forEach((o, n) => o.setAttribute('aria-selected', String(n === active)));
    if (active === -1) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', options[active].id);
    options[active].scrollIntoView({ block: 'nearest' });
  };

  const line = (className, text) => {
    const el = document.createElement('span');
    el.className = className;
    el.textContent = text;
    return el;
  };

  const option = (entry, words, i) => {
    const a = document.createElement('a');
    a.id = `search-option-${i}`;
    a.href = entry.url;
    a.tabIndex = -1;
    a.setAttribute('role', 'option');
    const excerptLine = line('excerpt', '');
    for (const part of excerpt(entry.text, words)) {
      const node = part.mark ? document.createElement('mark') : document.createTextNode('');
      node.textContent = part.text;
      excerptLine.append(node);
    }
    a.append(line('page', entry.page), line('heading', entry.heading), excerptLine);
    return a;
  };

  const show = (text) => {
    message.textContent = text;
    panel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  const render = () => {
    const words = wordsOf(input.value);
    list.replaceChildren();
    activate(-1);
    if (words.length === 0) return close();
    if (index === null) return show(loading ? 'Loading…' : 'Search could not be loaded');
    const found = rank(index, input.value, LIMIT);
    list.append(...found.map((entry, i) => option(entry, words, i)));
    show(found.length === 0 ? 'No results' : '');
    panel.scrollTop = 0;
  };

  // Fetched once; only a failed fetch is tried again.
  const load = async () => {
    if (index !== null || loading) return;
    loading = true;
    try {
      const response = await fetch(INDEX_URL);
      if (!response.ok) throw new Error(`${INDEX_URL}: ${response.status}`);
      index = await response.json();
    } catch (err) {
      console.error(err);
    }
    loading = false;
    if (document.activeElement === input) render();
  };

  input.addEventListener('focus', () => {
    void load();
    render();
  });
  input.addEventListener('input', () => {
    void load();
    render();
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (panel.hidden) render();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      activate(active === -1 && step === -1 ? -1 + list.children.length : active + step);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!panel.hidden) list.children[Math.max(active, 0)]?.click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      input.value = '';
      close();
    }
  });
  // A result on the current page only moves the scroll, so the list has to be closed here.
  list.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!e.target.closest('a')) return;
    close();
    input.blur();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!root.contains(e.target)) close();
  });
  // Tabbing away. A click that focuses nothing has no related target and is left to the pointer handler.
  root.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !root.contains(e.relatedTarget)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    input.focus();
    input.select();
  });
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('header.doc-head .search');
  if (root) wire(root);
}
