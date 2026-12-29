/**
 * Layout templates: a layout's snapshot kept under a name, to start new layouts from. They live in their own server
 * settings document, apart from the named layouts. A template holds a `LayoutRecord`, so never any drawings. Pure
 * transforms; the store applies them.
 */
import { uid } from '../types';
import { loadJson, saveJson } from './storage';
import { parseLayout, type LayoutRecord } from './layouts';
import { cleanName } from './savedLayouts';

export const LAYOUT_TEMPLATES_KEY = 'layoutTemplates.v1';
export const LAYOUT_TEMPLATES_VERSION = 1;

export interface LayoutTemplate {
  id: string;
  name: string;
  createdAt: number;
  favorite: boolean;
  layout: LayoutRecord;
}

/** A new template at the end of the list. An empty name changes nothing. */
export function addTemplate(list: LayoutTemplate[], name: string, layout: LayoutRecord, now = Date.now()): LayoutTemplate[] {
  const n = cleanName(name);
  if (!n) return list;
  return [...list, { id: uid('tpl-'), name: n, createdAt: now, favorite: false, layout }];
}

function change(list: LayoutTemplate[], id: string, patch: Partial<LayoutTemplate>): LayoutTemplate[] {
  return list.some((t) => t.id === id) ? list.map((t) => (t.id === id ? { ...t, ...patch } : t)) : list;
}

export function renameTemplate(list: LayoutTemplate[], id: string, name: string): LayoutTemplate[] {
  const n = cleanName(name);
  return n ? change(list, id, { name: n }) : list;
}

export function deleteTemplate(list: LayoutTemplate[], id: string): LayoutTemplate[] {
  return list.some((t) => t.id === id) ? list.filter((t) => t.id !== id) : list;
}

export function setFavorite(list: LayoutTemplate[], id: string, favorite: boolean): LayoutTemplate[] {
  return change(list, id, { favorite });
}

/** Templates whose name contains the text (any case), in the order kept; an empty text lists them all. */
export function searchTemplates(list: LayoutTemplate[], text: string): LayoutTemplate[] {
  const q = text.trim().toLowerCase();
  return q ? list.filter((t) => t.name.toLowerCase().includes(q)) : list;
}

/** Reads the stored document. Another version or shape gives no templates; bad entries are dropped. */
export function parseLayoutTemplates(raw: unknown): LayoutTemplate[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const r = raw as Record<string, unknown>;
  if (r.version !== LAYOUT_TEMPLATES_VERSION || !Array.isArray(r.templates)) return [];
  const seen = new Set<string>();
  const list: LayoutTemplate[] = [];
  for (const x of r.templates) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) continue;
    const t = x as Record<string, unknown>;
    if (typeof t.id !== 'string' || !t.id || seen.has(t.id)) continue;
    const name = typeof t.name === 'string' ? cleanName(t.name) : null;
    if (!name || !parseLayout(t.layout)) continue;
    seen.add(t.id);
    const createdAt = typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : 0;
    list.push({ id: t.id, name, createdAt, favorite: t.favorite === true, layout: t.layout as LayoutRecord });
  }
  return list;
}

export function loadLayoutTemplates(): LayoutTemplate[] {
  return parseLayoutTemplates(loadJson<unknown>(LAYOUT_TEMPLATES_KEY, null));
}

export function saveLayoutTemplates(templates: LayoutTemplate[]): { ok: boolean; error?: string } {
  return saveJson(LAYOUT_TEMPLATES_KEY, { version: LAYOUT_TEMPLATES_VERSION, templates });
}
