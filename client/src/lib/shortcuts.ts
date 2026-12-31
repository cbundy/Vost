/**
 * The keyboard shortcuts listed on Settings > Keyboard shortcuts. Each row names the handler and the action it
 * stands for; `shortcuts.test.ts` presses every listed chord on that handler and fails on a handler action that has
 * no row, so the list cannot drift from the code.
 */
import { DRAWING_TOOL_KEYS, type DrawingKeyAction, type KeyLike, type ShortcutToolId } from './drawingKeys';
import type { LayoutKeyAction } from './layoutKeys';
import type { StrategyKeyAction } from './strategyKeys';

export const SHORTCUT_GROUPS = ['General', 'Chart and drawings', 'Layouts', 'Help', 'Strategy maker'] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

/** Keys held together, as `KeyboardEvent.key` values; `Mod` is Ctrl, or Cmd on a Mac; `Alt` is Option on a Mac. */
export type Chord = string[];

/** `caps` is what the page shows in place of the chords, for a row that stands for many keys. */
export type Shortcut = { group: ShortcutGroup; label: string; chords: Chord[]; caps?: string[] } & (
  | { handler: 'drawing'; action: NonNullable<DrawingKeyAction> }
  | { handler: 'layout'; action: NonNullable<LayoutKeyAction> }
  | { handler: 'help'; action: 'manual' }
  | { handler: 'palette'; action: 'toggle' }
  | { handler: 'symbol'; action: 'search' }
  | { handler: 'strategy'; action: NonNullable<StrategyKeyAction> }
);

const chart = (label: string, action: NonNullable<DrawingKeyAction>, ...chords: Chord[]): Shortcut =>
  ({ group: 'Chart and drawings', label, handler: 'drawing', action, chords });
const maker = (label: string, action: NonNullable<StrategyKeyAction>, ...chords: Chord[]): Shortcut =>
  ({ group: 'Strategy maker', label, handler: 'strategy', action, chords });

const TOOL_LABELS: Record<ShortcutToolId, string> = {
  trendLine: 'Trend line',
  horizontalLine: 'Horizontal line',
  horizontalRay: 'Horizontal ray',
  verticalLine: 'Vertical line',
  crossLine: 'Cross line',
};

export const SHORTCUTS: Shortcut[] = [
  { group: 'General', label: 'Open the command palette', handler: 'palette', action: 'toggle', chords: [['Mod', 'k']] },
  { group: 'General', label: 'Type to search symbols', handler: 'symbol', action: 'search', chords: [['a']], caps: ['A-Z', '0-9'] },
  ...Object.entries(DRAWING_TOOL_KEYS).map(([code, id]) => chart(TOOL_LABELS[id], `tool:${id}`, ['Alt', code.slice('Key'.length).toLowerCase()])),
  chart('Cancel or deselect', 'escape', ['Escape']),
  chart('Undo', 'undo', ['Mod', 'z']),
  chart('Redo', 'redo', ['Mod', 'y'], ['Mod', 'Shift', 'z']),
  chart('Copy selected drawings', 'copy', ['Mod', 'c']),
  chart('Paste drawings', 'paste', ['Mod', 'v']),
  chart('Delete selected drawings', 'delete', ['Delete'], ['Backspace']),
  chart('Finish a path or polyline', 'end-draft', ['Enter']),
  chart('Remove the last point of a path or polyline', 'undo-point', ['Backspace']),
  { group: 'Layouts', label: 'Save layout', handler: 'layout', action: 'save', chords: [['Mod', 's']] },
  { group: 'Layouts', label: 'Open the layout list', handler: 'layout', action: 'open', chords: [['.']] },
  { group: 'Help', label: 'Open the manual', handler: 'help', action: 'manual', chords: [['F1']] },
  maker('Brush', 'brush', ['b']),
  maker('Eraser', 'eraser', ['e']),
  maker('Put down the tool', 'drop-tool', ['Escape']),
  maker('Undo', 'undo', ['Mod', 'z']),
  maker('Redo', 'redo', ['Mod', 'Shift', 'z']),
];

/** What a key cap reads. */
export function keyCap(key: string, mac: boolean): string {
  if (key === 'Mod') return mac ? 'Cmd' : 'Ctrl';
  if (key === 'Alt') return mac ? 'Option' : 'Alt';
  if (key === 'Escape') return 'Esc';
  return key.length === 1 ? key.toUpperCase() : key;
}

/** The key event a chord produces: what the list's test presses. */
export function chordEvent(chord: Chord, mac: boolean): KeyLike {
  const shiftKey = chord.includes('Shift');
  const mod = chord.includes('Mod');
  const altKey = chord.includes('Alt');
  const key = chord[chord.length - 1];
  return { key: shiftKey && key.length === 1 ? key.toUpperCase() : key, ctrlKey: mod && !mac, metaKey: mod && mac, altKey, shiftKey, ...(altKey && { code: `Key${key.toUpperCase()}` }) };
}
