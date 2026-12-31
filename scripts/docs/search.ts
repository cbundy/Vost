/**
 * The manual's search index: the plain text of every section of a rendered markdown file, with the URL of its
 * heading. It reads the same markdown tokens as the page renderer (scripts/docs/render.ts), in the same order and
 * with the same heading ids, so a result never points at a missing anchor. The box that searches it is
 * scripts/docs/search-client.js.
 */
import { Marked } from 'marked';
import type { Token, Tokens } from 'marked';
import { headingIds } from '../guide-anchors.ts';

export interface SearchEntry {
  /** The page's served URL, with `#id` of the section's heading (none for text before the first heading). */
  url: string;
  page: string;
  heading: string;
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Character references in markdown text, as the browser shows them. Code and raw HTML are shown as written. */
const decode = (s: string): string =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, ref: string) => {
    if (ref[0] !== '#') return ENTITIES[ref] ?? all;
    const code = ref[1].toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** The words an inline run shows: markup and link targets go, images go whole. */
function inlineText(tokens: Token[]): string {
  return tokens
    .map((t) => {
      if (t.type === 'image' || t.type === 'checkbox') return '';
      if (t.type === 'br') return ' ';
      if (t.type === 'html' || t.type === 'codespan' || t.type === 'escape') return (t as Tokens.Codespan).text;
      const { tokens: inner, text } = t as Tokens.Text;
      return inner ? inlineText(inner) : decode(text ?? '');
    })
    .join('');
}

export function searchSections(md: string, title: string, url: string): SearchEntry[] {
  const idOf = headingIds();
  const sections: { url: string; heading: string; parts: string[] }[] = [{ url, heading: '', parts: [] }];
  const add = (text: string): void => {
    sections[sections.length - 1].parts.push(text);
  };
  const walk = (tokens: Token[]): void => {
    for (const token of tokens) {
      switch (token.type) {
        case 'heading':
          sections.push({ url: `${url}#${idOf(token.text)}`, heading: inlineText(token.tokens ?? []).trim(), parts: [] });
          break;
        case 'blockquote':
          walk(token.tokens ?? []);
          break;
        case 'list':
          for (const item of (token as Tokens.List).items) walk(item.tokens);
          break;
        case 'table': {
          const { header, rows } = token as Tokens.Table;
          for (const cell of [header, ...rows].flat()) add(inlineText(cell.tokens));
          break;
        }
        // A fenced block and raw HTML are shown as written.
        case 'code':
        case 'html':
          add(token.text);
          break;
        case 'paragraph':
        case 'text':
          add(inlineText([token]));
          break;
      }
    }
  };
  walk(new Marked({ gfm: true }).lexer(md));
  return sections
    .map(({ url: at, heading, parts }) => ({ url: at, page: title, heading, text: parts.join(' ').replace(/\s+/g, ' ').trim() }))
    .filter((s) => s.heading !== '' || s.text !== '');
}
