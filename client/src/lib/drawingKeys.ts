/**
 * Which drawing action a key press means for one chart. Every chart panel listens on the window, so only the
 * active chart's panel may act: one Ctrl+Z must undo on one chart, not on all of them.
 */
/**
 * Alt (Option on a Mac) plus a letter, some with Shift, picks a drawing tool; listed in toolbar order. Keyed by the
 * physical key (`KeyboardEvent.code`): Option+letter types a symbol on a Mac.
 */
export const DRAWING_TOOL_KEYS = [
  { code: 'KeyT', shift: false, tool: 'trendLine' },
  { code: 'KeyH', shift: false, tool: 'horizontalLine' },
  { code: 'KeyJ', shift: false, tool: 'horizontalRay' },
  { code: 'KeyV', shift: false, tool: 'verticalLine' },
  { code: 'KeyC', shift: false, tool: 'crossLine' },
  { code: 'KeyF', shift: false, tool: 'fibRetracement' },
  { code: 'KeyB', shift: false, tool: 'brush' },
  { code: 'KeyR', shift: true, tool: 'rectangle' },
  { code: 'KeyN', shift: false, tool: 'note' },
] as const;

export type ShortcutToolId = (typeof DRAWING_TOOL_KEYS)[number]['tool'];

/** The keys held to pick a tool, as `['Alt', 'Shift', 'R']`, or null for a tool without a shortcut. */
export function toolShortcut(toolId: string): string[] | null {
  const hit = DRAWING_TOOL_KEYS.find((k) => k.tool === toolId);
  return hit ? ['Alt', ...(hit.shift ? ['Shift'] : []), hit.code.slice('Key'.length)] : null;
}

export type DrawingKeyAction = `tool:${ShortcutToolId}` | 'escape' | 'undo' | 'redo' | 'delete' | 'copy' | 'paste' | 'end-draft' | 'undo-point' | 'search-tools' | null;

export interface DrawingKeyContext {
  /** This chart is the one the top bar and panels act on. */
  active: boolean;
  /** The key went to a text field. */
  editable: boolean;
  /** A drawing is being dragged. */
  dragging: boolean;
  /** A drawing is selected. */
  hasSelection: boolean;
  /** An open-ended drawing (a path, a polyline) is being placed on this chart: Enter ends it, Backspace removes its last point. */
  drafting?: boolean;
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** The physical key; without it `key` stands in. */
  code?: string;
}

export function drawingKeyAction(e: KeyLike, ctx: DrawingKeyContext): DrawingKeyAction {
  if (!ctx.active || ctx.editable || ctx.dragging) return null;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (e.key === 'Escape') return 'escape';
  if (e.key === ';' && !mod && !e.altKey) return 'search-tools';
  if (ctx.drafting && !mod && !e.altKey && !e.shiftKey) {
    if (e.key === 'Enter') return 'end-draft';
    if (e.key === 'Backspace') return 'undo-point';
  }
  if (e.altKey && !mod) {
    const code = e.code || `Key${k.toUpperCase()}`;
    const hit = DRAWING_TOOL_KEYS.find((t) => t.code === code && t.shift === e.shiftKey);
    return hit ? `tool:${hit.tool}` : null;
  }
  if (mod && !e.altKey && (k === 'z' || k === 'y')) return k === 'y' || e.shiftKey ? 'redo' : 'undo';
  if (mod && !e.altKey && !e.shiftKey && k === 'c' && ctx.hasSelection) return 'copy';
  if (mod && !e.altKey && !e.shiftKey && k === 'v') return 'paste';
  if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && ctx.hasSelection) return 'delete';
  return null;
}
