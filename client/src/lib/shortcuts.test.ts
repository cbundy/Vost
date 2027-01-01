import { describe, expect, it } from 'vitest';
import { getTool } from '../components/chart/tools';
import { drawingKeyAction, type KeyLike } from './drawingKeys';
import { allEntries } from './drawingRail';
import { helpKeyAction } from './helpKey';
import { layoutKeyAction } from './layoutKeys';
import { paletteKeyAction } from './paletteKey';
import { strategyKeyAction } from './strategyKeys';
import { symbolKeyAction } from './symbolKey';
import { chordEvent, keyCap, SHORTCUT_GROUPS, SHORTCUTS, type Shortcut } from './shortcuts';

type Handler = Shortcut['handler'];

/** Each handler in every context it distinguishes, so no action can hide behind one. */
const flags = [false, true];
const RUN: Record<Handler, (e: KeyLike, mac: boolean) => (string | null)[]> = {
  drawing: (e) => flags.flatMap((hasSelection) => flags.map((drafting) => drawingKeyAction(e, { active: true, editable: false, dragging: false, hasSelection, drafting }))),
  layout: (e, mac) => [layoutKeyAction(e, { editable: false, dialogOpen: false, mac })],
  help: (e) => [helpKeyAction(e) ? 'manual' : null],
  strategy: (e) => [strategyKeyAction(e)],
  palette: (e, mac) => [paletteKeyAction(e, mac) ? 'toggle' : null],
  symbol: (e) => [symbolKeyAction(e, { editable: false, blocked: false }) ? 'search' : null],
};

/** The context a listed chord is pressed in: a selection, and a path being drawn only for the path actions. */
function press(s: Shortcut, e: KeyLike, mac: boolean): string | null {
  if (s.handler !== 'drawing') return RUN[s.handler](e, mac)[0];
  const drafting = s.action === 'end-draft' || s.action === 'undo-point';
  return drawingKeyAction(e, { active: true, editable: false, dragging: false, hasSelection: true, drafting });
}

/** Every key a handler could bind, with every modifier. */
const KEYS = [
  ...'abcdefghijklmnopqrstuvwxyz0123456789.,;:/\\\'"[]-=`?+*<> ',
  'Escape', 'Enter', 'Backspace', 'Delete', 'Tab', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
];
const EVERY_EVENT: KeyLike[] = KEYS.flatMap((key) =>
  Array.from({ length: 16 }, (_, m) => ({
    key,
    ...(/^[a-z]$/.test(key) && { code: `Key${key.toUpperCase()}` }),
    ctrlKey: !!(m & 1),
    metaKey: !!(m & 2),
    altKey: !!(m & 4),
    shiftKey: !!(m & 8),
  })),
);

describe('keyboard shortcut list', () => {
  it.each([false, true])('every listed chord does what its row says (mac: %s)', (mac) => {
    for (const s of SHORTCUTS) {
      for (const chord of s.chords) expect([s.label, chord, press(s, chordEvent(chord, mac), mac)]).toEqual([s.label, chord, s.action]);
    }
  });

  it.each(Object.keys(RUN) as Handler[])('lists every action of the %s key handler', (handler) => {
    const actions = new Set(EVERY_EVENT.flatMap((e) => [...RUN[handler](e, false), ...RUN[handler](e, true)]).filter(Boolean));
    expect(actions.size).toBeGreaterThan(0);
    expect(new Set(SHORTCUTS.filter((s) => s.handler === handler).map((s) => s.action))).toEqual(actions);
  });

  it('puts every row in one of the five groups, in the order the page shows them', () => {
    expect(SHORTCUT_GROUPS).toEqual(['General', 'Chart and drawings', 'Layouts', 'Help', 'Strategy maker']);
    expect([...new Set(SHORTCUTS.map((s) => s.group))]).toEqual([...SHORTCUT_GROUPS]);
  });

  it('lists the Alt tool shortcuts under Chart and drawings', () => {
    const alt = SHORTCUTS.filter((s) => s.chords.some((c) => c[0] === 'Alt'));
    expect(alt.map((s) => [s.group, s.label, s.chords[0].join('+')])).toEqual(
      [['Trend Line', 't'], ['Horizontal Line', 'h'], ['Horizontal Ray', 'j'], ['Vertical Line', 'v'], ['Cross Line', 'c'], ['Fibonacci Retracement', 'f'], ['Brush', 'b'], ['Rectangle', 'Shift+r'], ['Note', 'n']].map(([label, k]) => ['Chart and drawings', label, `Alt+${k}`]),
    );
  });

  it('labels each tool row with the tool\u2019s own label, in toolbar order', () => {
    const toolbar = allEntries();
    const rows = SHORTCUTS.flatMap((s) => (s.handler === 'drawing' && s.action.startsWith('tool:') ? [{ id: s.action.slice('tool:'.length), label: s.label }] : []));
    expect(rows.map((r) => r.label)).toEqual(rows.map((r) => getTool(r.id)!.label));
    const order = rows.map((r) => toolbar.findIndex((e) => e.key === r.id));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('shows Ctrl as Cmd on a Mac', () => {
    expect(keyCap('Mod', false)).toBe('Ctrl');
    expect(keyCap('Mod', true)).toBe('Cmd');
    expect([keyCap('Alt', false), keyCap('Alt', true)]).toEqual(['Alt', 'Option']);
    expect([keyCap('z', false), keyCap('Escape', false), keyCap('F1', false)]).toEqual(['Z', 'Esc', 'F1']);
  });
});
