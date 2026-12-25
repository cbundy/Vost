/**
 * The watchlist document (`watchlists.v1`) and the operations on it that need no browser: the page
 * (`client/src/lib/watchlist.ts`) and the server's MCP tools share them.
 */
import { uid } from './uid.ts';

export interface WatchItem {
  providerId: string;
  symbol: string;
  label: string;
  tags: string[];
  note: string;
  addedAt: number;
}
export interface WatchSection {
  id: string;
  name: string;
  collapsed?: boolean;
  items: WatchItem[];
}
export interface WatchList {
  id: string;
  name: string;
  sections: WatchSection[];
}
export interface TagDef {
  id: string;
  name: string;
  color: string;
}
export interface WatchlistState {
  version: 1;
  activeListId: string;
  lists: WatchList[];
  tags: TagDef[];
}

export const WATCHLISTS_KEY = 'watchlists.v1';

/** What seeding needs to know of a data provider. */
export interface SeedProvider {
  id: string;
  name: string;
  popularSymbols: ReadonlyArray<{ symbol: string; label?: string }>;
}

/* ---------------------------- helpers ----------------------------- */

export const newSection = (name = ''): WatchSection => ({ id: uid(), name, items: [] });

export const mapList = (s: WatchlistState, listId: string, fn: (l: WatchList) => WatchList): WatchlistState => ({
  ...s,
  lists: s.lists.map((l) => (l.id === listId ? fn(l) : l)),
});

export const mapSection = (
  s: WatchlistState,
  listId: string,
  sectionId: string,
  fn: (sec: WatchSection) => WatchSection,
): WatchlistState =>
  mapList(s, listId, (l) => ({ ...l, sections: l.sections.map((sec) => (sec.id === sectionId ? fn(sec) : sec)) }));

export const hasItem = (l: WatchList, providerId: string, symbol: string) =>
  l.sections.some((sec) => sec.items.some((it) => it.providerId === providerId && it.symbol === symbol));

export function emptyState(): WatchlistState {
  const list: WatchList = { id: uid(), name: 'Default', sections: [newSection()] };
  return { version: 1, activeListId: list.id, lists: [list], tags: [] };
}

/* ------------------------------ lists ------------------------------ */

export function createList(s: WatchlistState, name: string): WatchlistState {
  const list: WatchList = { id: uid(), name, sections: [newSection()] };
  return { ...s, lists: [...s.lists, list], activeListId: list.id };
}

/* ------------------------------ items ------------------------------ */

export function addItem(
  s: WatchlistState,
  listId: string,
  item: { providerId: string; symbol: string; label?: string },
  sectionId?: string,
  now: number = Date.now(),
): WatchlistState {
  const list = s.lists.find((l) => l.id === listId);
  if (!list || hasItem(list, item.providerId, item.symbol)) return s;
  const target = list.sections.find((sec) => sec.id === sectionId) ?? list.sections[0];
  const full: WatchItem = {
    providerId: item.providerId,
    symbol: item.symbol,
    label: item.label ?? item.symbol,
    tags: [],
    note: '',
    addedAt: now,
  };
  return mapSection(s, listId, target.id, (sec) => ({ ...sec, items: [...sec.items, full] }));
}

export function removeItem(s: WatchlistState, listId: string, providerId: string, symbol: string): WatchlistState {
  return mapList(s, listId, (l) => ({
    ...l,
    sections: l.sections.map((sec) => ({
      ...sec,
      items: sec.items.filter((it) => !(it.providerId === providerId && it.symbol === symbol)),
    })),
  }));
}

/* ---------------------------- validation --------------------------- */

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isStr = (v: unknown): v is string => typeof v === 'string';

export function parseItem(v: unknown): WatchItem | null {
  if (!isObj(v) || !isStr(v.providerId) || !isStr(v.symbol) || !v.symbol) return null;
  return {
    providerId: v.providerId,
    symbol: v.symbol,
    label: isStr(v.label) ? v.label : v.symbol,
    tags: Array.isArray(v.tags) ? v.tags.filter(isStr) : [],
    note: isStr(v.note) ? v.note : '',
    addedAt: typeof v.addedAt === 'number' && Number.isFinite(v.addedAt) ? v.addedAt : 0,
  };
}

export function parseSection(v: unknown): WatchSection | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !Array.isArray(v.items)) return null;
  const items: WatchItem[] = [];
  for (const raw of v.items) {
    const it = parseItem(raw);
    if (!it) return null;
    items.push(it);
  }
  const sec: WatchSection = { id: v.id, name: v.name, items };
  if (typeof v.collapsed === 'boolean') sec.collapsed = v.collapsed;
  return sec;
}

export function parseList(v: unknown): WatchList | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !Array.isArray(v.sections) || v.sections.length === 0) return null;
  const sections: WatchSection[] = [];
  for (const raw of v.sections) {
    const sec = parseSection(raw);
    if (!sec) return null;
    sections.push(sec);
  }
  return { id: v.id, name: v.name, sections };
}

export function parseTag(v: unknown): TagDef | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !isStr(v.color)) return null;
  return { id: v.id, name: v.name, color: v.color };
}

/** Validates an unknown value as a WatchlistState; null when invalid. */
export function parseWatchlistState(v: unknown): WatchlistState | null {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.lists) || v.lists.length === 0 || !Array.isArray(v.tags)) return null;
  const lists: WatchList[] = [];
  for (const raw of v.lists) {
    const l = parseList(raw);
    if (!l) return null;
    lists.push(l);
  }
  const tags: TagDef[] = [];
  for (const raw of v.tags) {
    const t = parseTag(raw);
    if (!t) return null;
    tags.push(t);
  }
  const activeListId = isStr(v.activeListId) && lists.some((l) => l.id === v.activeListId) ? v.activeListId : lists[0].id;
  return { version: 1, activeListId, lists, tags };
}

/* ------------------------------ seeding ----------------------------- */

/** One list "Default" with a section per provider holding its popular symbols. */
export function seedWatchlists(providers: readonly SeedProvider[]): WatchlistState {
  const now = Date.now();
  const sections: WatchSection[] = providers.map((p) => ({
    id: uid(),
    name: p.name,
    items: p.popularSymbols.map((sym) => ({
      providerId: p.id,
      symbol: sym.symbol,
      label: sym.label ?? sym.symbol,
      tags: [],
      note: '',
      addedAt: now,
    })),
  }));
  if (sections.length === 0) sections.push(newSection());
  const list: WatchList = { id: uid(), name: 'Default', sections };
  return { version: 1, activeListId: list.id, lists: [list], tags: [] };
}
