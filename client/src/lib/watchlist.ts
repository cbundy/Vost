/**
 * Watchlist model: pure, immutable operations plus persistence, seeding and
 * import/export. No UI or store logic lives here.
 */
import {
  WATCHLISTS_KEY,
  isObj,
  isStr,
  mapList,
  mapSection,
  newSection,
  parseList,
  parseTag,
  parseWatchlistState,
  seedWatchlists,
  type TagDef,
  type WatchItem,
  type WatchList,
  type WatchSection,
  type WatchlistState,
} from '../../../shared/watchlist.ts';
import { uid } from '../types';
import type { DataProvider } from './providers/http';
import { loadJson, saveJson } from './storage';

export { WATCHLISTS_KEY, addItem, createList, emptyState, parseWatchlistState, removeItem, seedWatchlists } from '../../../shared/watchlist.ts';
export type { TagDef, WatchItem, WatchList, WatchSection, WatchlistState } from '../../../shared/watchlist.ts';

/* ---------------------------- helpers ----------------------------- */

const mapItem = (
  s: WatchlistState,
  listId: string,
  providerId: string,
  symbol: string,
  fn: (it: WatchItem) => WatchItem,
): WatchlistState =>
  mapList(s, listId, (l) => ({
    ...l,
    sections: l.sections.map((sec) => ({
      ...sec,
      items: sec.items.map((it) => (it.providerId === providerId && it.symbol === symbol ? fn(it) : it)),
    })),
  }));

/* ------------------------------ lists ------------------------------ */

export function renameList(s: WatchlistState, listId: string, name: string): WatchlistState {
  return mapList(s, listId, (l) => ({ ...l, name }));
}

export function deleteList(s: WatchlistState, listId: string): WatchlistState {
  const idx = s.lists.findIndex((l) => l.id === listId);
  if (idx < 0 || s.lists.length <= 1) return s;
  const lists = s.lists.filter((l) => l.id !== listId);
  const activeListId =
    s.activeListId === listId ? lists[Math.min(idx, lists.length - 1)].id : s.activeListId;
  return { ...s, lists, activeListId };
}

export function duplicateList(s: WatchlistState, listId: string): WatchlistState {
  const src = s.lists.find((l) => l.id === listId);
  if (!src) return s;
  const copy: WatchList = {
    id: uid(),
    name: `${src.name} copy`,
    sections: src.sections.map((sec) => ({
      ...sec,
      id: uid(),
      items: sec.items.map((it) => ({ ...it, tags: [...it.tags] })),
    })),
  };
  return { ...s, lists: [...s.lists, copy], activeListId: copy.id };
}

export function setActiveList(s: WatchlistState, listId: string): WatchlistState {
  return s.lists.some((l) => l.id === listId) ? { ...s, activeListId: listId } : s;
}

/* ----------------------------- sections ---------------------------- */

export function addSection(s: WatchlistState, listId: string, name: string): WatchlistState {
  return mapList(s, listId, (l) => ({ ...l, sections: [...l.sections, newSection(name)] }));
}

export function renameSection(s: WatchlistState, listId: string, sectionId: string, name: string): WatchlistState {
  return mapSection(s, listId, sectionId, (sec) => ({ ...sec, name }));
}

/** Removes a section; its items move to the previous section (or the next one when it was first). A list keeps at least one section. */
export function removeSection(s: WatchlistState, listId: string, sectionId: string): WatchlistState {
  return mapList(s, listId, (l) => {
    const idx = l.sections.findIndex((sec) => sec.id === sectionId);
    if (idx < 0 || l.sections.length <= 1) return l;
    const removed = l.sections[idx];
    const targetIdx = idx > 0 ? idx - 1 : 1;
    const sections = l.sections
      .map((sec, i) => (i === targetIdx ? { ...sec, items: [...sec.items, ...removed.items] } : sec))
      .filter((sec) => sec.id !== sectionId);
    return { ...l, sections };
  });
}

export function moveSection(s: WatchlistState, listId: string, sectionId: string, toIndex: number): WatchlistState {
  return mapList(s, listId, (l) => {
    const from = l.sections.findIndex((sec) => sec.id === sectionId);
    if (from < 0) return l;
    const sections = [...l.sections];
    const [sec] = sections.splice(from, 1);
    sections.splice(Math.max(0, Math.min(toIndex, sections.length)), 0, sec);
    return { ...l, sections };
  });
}

/* ------------------------------ items ------------------------------ */

/** Moves an item to `toIndex` of `toSectionId` (within or across sections). */
export function moveItem(
  s: WatchlistState,
  listId: string,
  providerId: string,
  symbol: string,
  toSectionId: string,
  toIndex: number,
): WatchlistState {
  return mapList(s, listId, (l) => {
    if (!l.sections.some((sec) => sec.id === toSectionId)) return l;
    let moved: WatchItem | undefined;
    const stripped = l.sections.map((sec) => {
      const found = sec.items.find((it) => it.providerId === providerId && it.symbol === symbol);
      if (!found) return sec;
      moved = found;
      return { ...sec, items: sec.items.filter((it) => it !== found) };
    });
    if (!moved) return l;
    const item = moved;
    return {
      ...l,
      sections: stripped.map((sec) => {
        if (sec.id !== toSectionId) return sec;
        const items = [...sec.items];
        items.splice(Math.max(0, Math.min(toIndex, items.length)), 0, item);
        return { ...sec, items };
      }),
    };
  });
}

export function setNote(s: WatchlistState, listId: string, providerId: string, symbol: string, note: string): WatchlistState {
  return mapItem(s, listId, providerId, symbol, (it) => ({ ...it, note }));
}

export function setItemTags(
  s: WatchlistState,
  listId: string,
  providerId: string,
  symbol: string,
  tags: string[],
): WatchlistState {
  return mapItem(s, listId, providerId, symbol, (it) => ({ ...it, tags: [...new Set(tags)] }));
}

/* ------------------------------- tags ------------------------------ */

export function createTag(s: WatchlistState, name: string, color: string): WatchlistState {
  return { ...s, tags: [...s.tags, { id: uid(), name, color }] };
}

export function renameTag(s: WatchlistState, tagId: string, name: string): WatchlistState {
  return { ...s, tags: s.tags.map((t) => (t.id === tagId ? { ...t, name } : t)) };
}

export function setTagColor(s: WatchlistState, tagId: string, color: string): WatchlistState {
  return { ...s, tags: s.tags.map((t) => (t.id === tagId ? { ...t, color } : t)) };
}

export function deleteTag(s: WatchlistState, tagId: string): WatchlistState {
  return {
    ...s,
    tags: s.tags.filter((t) => t.id !== tagId),
    lists: s.lists.map((l) => ({
      ...l,
      sections: l.sections.map((sec) => ({
        ...sec,
        items: sec.items.map((it) => (it.tags.includes(tagId) ? { ...it, tags: it.tags.filter((t) => t !== tagId) } : it)),
      })),
    })),
  };
}

/** Returns a copy of the list keeping only items carrying `tagId` (sections are kept, possibly empty). */
export function filterByTag(list: WatchList, tagId: string): WatchList {
  return {
    ...list,
    sections: list.sections.map((sec) => ({ ...sec, items: sec.items.filter((it) => it.tags.includes(tagId)) })),
  };
}

/* --------------------------- persistence --------------------------- */

/**
 * Drops items whose provider is not in `providers` (a provider that was removed). A section emptied only by
 * that is removed; a list left with no section keeps one empty section. Sections already empty stay.
 * Returns the same object when nothing changed.
 */
export function pruneUnknownProviders(s: WatchlistState, providers: readonly DataProvider[]): WatchlistState {
  const known = new Set(providers.map((p) => p.id));
  let changed = false;
  const lists = s.lists.map((l) => {
    let listChanged = false;
    const sections: WatchSection[] = [];
    for (const sec of l.sections) {
      const items = sec.items.filter((it) => known.has(it.providerId));
      if (items.length === sec.items.length) {
        sections.push(sec);
        continue;
      }
      listChanged = true;
      if (items.length > 0) sections.push({ ...sec, items });
    }
    if (!listChanged) return l;
    changed = true;
    return { ...l, sections: sections.length > 0 ? sections : [newSection()] };
  });
  return changed ? { ...s, lists } : s;
}

/** Loads the stored watchlists (or seeds them). Items of providers that are gone are dropped and the cleaned state is saved. */
export function loadWatchlists(providers: readonly DataProvider[]): WatchlistState {
  const stored = parseWatchlistState(loadJson<unknown>(WATCHLISTS_KEY, null));
  if (!stored) return seedWatchlists(providers);
  const cleaned = pruneUnknownProviders(stored, providers);
  if (cleaned !== stored) saveWatchlists(cleaned);
  return cleaned;
}

export function saveWatchlists(s: WatchlistState): { ok: boolean; error?: string } {
  return saveJson(WATCHLISTS_KEY, s);
}

/* -------------------------- import / export ------------------------ */

export function exportList(list: WatchList, tags: TagDef[]): string {
  const used = new Set(list.sections.flatMap((sec) => sec.items.flatMap((it) => it.tags)));
  return JSON.stringify({ version: 1, list, tags: tags.filter((t) => used.has(t.id)) }, null, 2);
}

/** Imports an exported list as a new list. Never throws; returns an error string on invalid input. */
export function importList(json: string, s: WatchlistState, providers?: readonly DataProvider[]): WatchlistState | string {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return 'Invalid JSON';
  }
  if (!isObj(data) || data.version !== 1) return 'Unsupported watchlist version';
  const parsedAll = parseList(data.list);
  if (!parsedAll) return 'Invalid watchlist';
  const parsed = providers ? pruneUnknownProviders({ ...s, lists: [parsedAll] }, providers).lists[0] : parsedAll;
  const incomingTags: TagDef[] = [];
  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags)) return 'Invalid tags';
    for (const raw of data.tags) {
      const t = parseTag(raw);
      if (!t) return 'Invalid tags';
      incomingTags.push(t);
    }
  }
  // Merge tags: reuse an existing tag with the same name, otherwise add with a fresh id.
  const tags = [...s.tags];
  const tagMap = new Map<string, string>();
  for (const t of incomingTags) {
    const existing = tags.find((e) => e.name === t.name);
    if (existing) tagMap.set(t.id, existing.id);
    else {
      const id = uid();
      tags.push({ ...t, id });
      tagMap.set(t.id, id);
    }
  }
  const seen = new Set<string>();
  const sections = parsed.sections.map((sec) => ({
    ...sec,
    id: uid(),
    items: sec.items.flatMap((it) => {
      const key = `${it.providerId}\u0000${it.symbol}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const itemTags = [...new Set(it.tags.map((t) => tagMap.get(t)).filter(isStr))];
      return [{ ...it, tags: itemTags }];
    }),
  }));
  const list: WatchList = { id: uid(), name: parsed.name, sections };
  return { ...s, tags, lists: [...s.lists, list], activeListId: list.id };
}
