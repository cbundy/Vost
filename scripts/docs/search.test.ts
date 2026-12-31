import { describe, expect, it } from 'vitest';
import { searchSections } from './search.ts';
import { excerpt, rank } from './search-client.js';

const sections = (md: string) => searchSections(md, 'The page', '/docs/page.html');
const textOf = (md: string): string => sections(`# H\n\n${md}\n`)[0].text;

describe('searchSections', () => {
  it('has one entry per heading, plus the text before the first one', () => {
    expect(sections('Lead.\n\n# Title\n\nOne.\n\n## Two\n\nMore.\n')).toEqual([
      { url: '/docs/page.html', page: 'The page', heading: '', text: 'Lead.' },
      { url: '/docs/page.html#title', page: 'The page', heading: 'Title', text: 'One.' },
      { url: '/docs/page.html#two', page: 'The page', heading: 'Two', text: 'More.' },
    ]);
    expect(sections('# Only\n').map((s) => s.url)).toEqual(['/docs/page.html#only']);
  });

  it('numbers repeated headings like the page, nested ones included', () => {
    const md = '## Same\n\n> ## Same\n\n- ## Same\n\n```\n## Same\n```\n\n## Same\n';
    expect(sections(md).map((s) => s.url.split('#')[1])).toEqual(['same', 'same-1', 'same-2', 'same-3']);
  });

  it('gives the heading and the text without markdown syntax', () => {
    const [s] = sections('## The `Build` **setting** of [Vost](README.md)\n\nA *b* ~~c~~ \\* d &amp; e\nf.\n');
    expect(s.heading).toBe('The Build setting of Vost');
    expect(s.text).toBe('A b c * d & e f.');
  });

  it('keeps link labels, drops targets and images', () => {
    expect(textOf('See [the **docker** page](../DEPLOYMENT.md#docker "Docker").\n\n![A shot](../evidence/a.png)')).toBe('See the docker page.');
  });

  it('keeps the text of lists, tables, quotes and code', () => {
    expect(textOf('- one\n  - two\n\n- [ ] three')).toBe('one two three');
    expect(textOf('| A | B |\n|---|---|\n| `c` | [d](x.md) |')).toBe('A B c d');
    expect(textOf('> quoted\n\n```js\nconst a = "[x](y)";\n```')).toBe('quoted const a = "[x](y)";');
  });

  it('keeps raw HTML as the text the page shows', () => {
    expect(textOf('Results · <metric> here\n\n<div>hi</div>')).toBe('Results · <metric> here <div>hi</div>');
  });
});

describe('rank', () => {
  const entry = (heading: string, page: string, text: string) => ({ url: `/${heading}`, page, heading, text });
  const headings = (query: string, index: ReturnType<typeof entry>[], limit?: number) => rank(index, query, limit).map((e) => e.heading);

  it('matches sections holding every word, in any field and any case', () => {
    const index = [entry('Speed', 'Replay', 'Set it.'), entry('Other', 'Chart', 'Replay only.'), entry('None', 'Chart', 'speed')];
    expect(headings('  REPLAY   speed ', index)).toEqual(['Speed']);
  });

  it('puts heading matches before page title matches before text matches, then the most hits', () => {
    const index = [
      entry('Text', 'Chart', 'bar bar bar bar'),
      entry('Title', 'Bar replay', 'x'),
      entry('One bar', 'Chart', 'x'),
      entry('Two bar', 'Chart', 'bar'),
    ];
    expect(headings('bar', index)).toEqual(['Two bar', 'One bar', 'Title', 'Text']);
  });

  it('gives at most 20 results', () => {
    const index = Array.from({ length: 30 }, (_, i) => entry(`h${i}`, 'p', 'word'));
    expect(rank(index, 'word')).toHaveLength(20);
    expect(headings('word', index, 2)).toEqual(['h0', 'h1']);
  });

  it('finds nothing for an empty query', () => {
    const index = [entry('a', 'b', 'c d')];
    expect(rank(index, '')).toEqual([]);
    expect(rank(index, '  \n ')).toEqual([]);
  });
});

describe('excerpt', () => {
  const marked = (parts: { text: string; mark: boolean }[]) => parts.filter((p) => p.mark).map((p) => p.text);
  const whole = (parts: { text: string }[]) => parts.map((p) => p.text).join('');

  it('marks the query words as segments, keeping the case of the text', () => {
    expect(excerpt('The Replay of a replay.', ['replay'])).toEqual([
      { text: 'The ', mark: false },
      { text: 'Replay', mark: true },
      { text: ' of a ', mark: false },
      { text: 'replay', mark: true },
      { text: '.', mark: false },
    ]);
  });

  it('cuts a long text around the first hit, at word boundaries', () => {
    const parts = excerpt(`${'before '.repeat(50)}needle ${'after '.repeat(50)}`, ['needle']);
    const text = whole(parts);
    expect(text).toMatch(/^… (before ){1,5}needle (after )+…$/);
    expect(text.length).toBeLessThanOrEqual(170);
    expect(marked(parts)).toEqual(['needle']);
  });

  it('takes the start of the text when the hit is only in the heading', () => {
    expect(excerpt('Some words.', ['replay'])).toEqual([{ text: 'Some words.', mark: false }]);
    expect(excerpt('', ['replay'])).toEqual([]);
  });

  it('reads the words as plain text, the longest first, and leaves markup as text', () => {
    expect(marked(excerpt('a (x) <b> ab', ['(x)', '<b>', 'a', 'ab']))).toEqual(['a', '(x)', '<b>', 'ab']);
  });
});
