/**
 * Which drawing action a key press means for one chart. Every chart panel listens on the window, so only the
 * active chart's panel may act: one Ctrl+Z must undo on one chart, not on all of them.
 */
/** Alt (Option on a Mac) plus a letter picks a drawing tool. Keyed by the physical key (`KeyboardEvent.code`): Option+letter types a symbol on a Mac. */
export const DRAWING_TOOL_KEYS = {
  KeyT: 'trendLine',
  KeyH: 'horizontalLine',
  KeyJ: 'horizontalRay',
  KeyV: 'verticalLine',
  KeyC: 'crossLine',
} as const;

export type ShortcutToolId = (typeof DRAWING_TOOL_KEYS)[keyof typeof DRAWING_TOOL_KEYS];

/** The letter that picks a tool with Alt, or null for a tool without a shortcut. */
export function toolShortcutLetter(toolId: string): string | null {
  const hit = Object.entries(DRAWING_TOOL_KEYS).find(([, id]) => id === toolId);
  return hit ? hit[0].slice('Key'.length) : null;
}

export type DrawingKeyAction = `tool:${ShortcutToolId}` | 'escape' | 'undo' | 'redo' | 'delete' | 'copy' | 'paste' | 'end-draft' | 'undo-point' | null;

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
  if (ctx.drafting && !mod && !e.altKey && !e.shiftKey) {
    if (e.key === 'Enter') return 'end-draft';
    if (e.key === 'Backspace') return 'undo-point';
  }
  if (e.altKey && !mod && !e.shiftKey) {
    const toolId = DRAWING_TOOL_KEYS[(e.code || `Key${k.toUpperCase()}`) as keyof typeof DRAWING_TOOL_KEYS];
    return toolId ? `tool:${toolId}` : null;
  }
  if (mod && !e.altKey && (k === 'z' || k === 'y')) return k === 'y' || e.shiftKey ? 'redo' : 'undo';
  if (mod && !e.altKey && !e.shiftKey && k === 'c' && ctx.hasSelection) return 'copy';
  if (mod && !e.altKey && !e.shiftKey && k === 'v') return 'paste';
  if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && ctx.hasSelection) return 'delete';
  return null;
}
