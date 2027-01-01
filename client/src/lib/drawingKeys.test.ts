import { describe, expect, it } from 'vitest';
import { DRAWING_TOOL_KEYS, drawingKeyAction, toolShortcut, type DrawingKeyContext, type KeyLike } from './drawingKeys';

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
const ctx = (over: Partial<DrawingKeyContext> = {}): DrawingKeyContext => ({ active: true, editable: false, dragging: false, hasSelection: true, ...over });

describe('drawingKeyAction', () => {
  it('maps the drawing shortcuts for the active chart', () => {
    expect(drawingKeyAction(key('Escape'), ctx())).toBe('escape');
    expect(drawingKeyAction(key('z', { ctrlKey: true }), ctx())).toBe('undo');
    expect(drawingKeyAction(key('Z', { metaKey: true }), ctx())).toBe('undo');
    expect(drawingKeyAction(key('z', { ctrlKey: true, shiftKey: true }), ctx())).toBe('redo');
    expect(drawingKeyAction(key('y', { ctrlKey: true }), ctx())).toBe('redo');
    expect(drawingKeyAction(key('Delete'), ctx())).toBe('delete');
    expect(drawingKeyAction(key('Backspace'), ctx())).toBe('delete');
  });

  it('does nothing for a chart that is not the active one: one Ctrl+Z undoes on one chart only', () => {
    const inactive = ctx({ active: false });
    for (const e of [key('Escape'), key('z', { ctrlKey: true }), key('y', { ctrlKey: true }), key('Delete'), key('Backspace')]) {
      expect(drawingKeyAction(e, inactive)).toBeNull();
    }
    const panels = [true, false, false, false].map((active) => drawingKeyAction(key('z', { ctrlKey: true }), ctx({ active })));
    expect(panels.filter((a) => a === 'undo')).toHaveLength(1);
  });

  it('ignores keys in a text field or during a drag, a delete with nothing selected, and other keys', () => {
    expect(drawingKeyAction(key('z', { ctrlKey: true }), ctx({ editable: true }))).toBeNull();
    expect(drawingKeyAction(key('Escape'), ctx({ dragging: true }))).toBeNull();
    expect(drawingKeyAction(key('Delete'), ctx({ hasSelection: false }))).toBeNull();
    expect(drawingKeyAction(key('Delete', { ctrlKey: true }), ctx())).toBeNull();
    expect(drawingKeyAction(key('z', { ctrlKey: true, altKey: true }), ctx())).toBeNull();
    expect(drawingKeyAction(key('a'), ctx())).toBeNull();
  });
});

describe('tool search key', () => {
  it('opens the search with `;` on the active chart', () => {
    expect(drawingKeyAction(key(';'), ctx())).toBe('search-tools');
    expect(drawingKeyAction(key(';', { shiftKey: true }), ctx({ hasSelection: false }))).toBe('search-tools'); // layouts that need Shift for it
  });

  it('does nothing on another chart, in a text field, during a drag, or with Ctrl, Cmd or Alt', () => {
    for (const over of [{ active: false }, { editable: true }, { dragging: true }]) expect(drawingKeyAction(key(';'), ctx(over))).toBeNull();
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) expect(drawingKeyAction(key(';', mods), ctx())).toBeNull();
  });
});

describe('copy and paste keys', () => {
  it('maps copy with Ctrl or Cmd and a selection, paste with Ctrl or Cmd', () => {
    expect(drawingKeyAction(key('c', { ctrlKey: true }), ctx())).toBe('copy');
    expect(drawingKeyAction(key('C', { metaKey: true }), ctx())).toBe('copy');
    expect(drawingKeyAction(key('v', { ctrlKey: true }), ctx())).toBe('paste');
    expect(drawingKeyAction(key('v', { metaKey: true }), ctx({ hasSelection: false }))).toBe('paste');
    expect(drawingKeyAction(key('c', { ctrlKey: true }), ctx({ hasSelection: false }))).toBeNull();
    expect(drawingKeyAction(key('c'), ctx())).toBeNull();
    expect(drawingKeyAction(key('v'), ctx())).toBeNull();
  });
  it('maps neither with Alt or Shift, in a text field, during a drag or on an inactive chart', () => {
    for (const k of ['c', 'v']) {
      expect(drawingKeyAction(key(k, { ctrlKey: true, altKey: true }), ctx())).toBeNull();
      expect(drawingKeyAction(key(k, { ctrlKey: true, shiftKey: true }), ctx())).toBeNull();
      expect(drawingKeyAction(key(k, { ctrlKey: true }), ctx({ editable: true }))).toBeNull();
      expect(drawingKeyAction(key(k, { ctrlKey: true }), ctx({ dragging: true }))).toBeNull();
      expect(drawingKeyAction(key(k, { ctrlKey: true }), ctx({ active: false }))).toBeNull();
    }
  });
});

describe('keys while an open-ended drawing is placed', () => {
  const drafting = ctx({ drafting: true });
  it('Enter ends it and Backspace removes the last point, even with a selection', () => {
    expect(drawingKeyAction(key('Enter'), drafting)).toBe('end-draft');
    expect(drawingKeyAction(key('Backspace'), drafting)).toBe('undo-point');
    expect(drawingKeyAction(key('Backspace'), ctx({ drafting: true, hasSelection: false }))).toBe('undo-point');
    expect(drawingKeyAction(key('Escape'), drafting)).toBe('escape');
  });
  it('without a draft Backspace still deletes the selection and Enter does nothing', () => {
    expect(drawingKeyAction(key('Backspace'), ctx())).toBe('delete');
    expect(drawingKeyAction(key('Backspace'), ctx({ hasSelection: false }))).toBeNull();
    expect(drawingKeyAction(key('Enter'), ctx())).toBeNull();
  });
  it('does nothing in a text field, on an inactive chart or while dragging', () => {
    for (const over of [{ editable: true }, { active: false }, { dragging: true }]) {
      expect(drawingKeyAction(key('Enter'), ctx({ drafting: true, ...over }))).toBeNull();
      expect(drawingKeyAction(key('Backspace'), ctx({ drafting: true, hasSelection: false, ...over }))).toBeNull();
    }
  });
});

describe('Alt tool shortcuts', () => {
  const tools = [
    ['t', 'KeyT', '†', 'trendLine'],
    ['h', 'KeyH', '˙', 'horizontalLine'],
    ['j', 'KeyJ', '∆', 'horizontalRay'],
    ['v', 'KeyV', '√', 'verticalLine'],
    ['c', 'KeyC', 'ç', 'crossLine'],
  ] as const;

  it.each(tools)('Alt+%s picks its tool, on Windows and on a Mac where Option types a symbol', (letter, code, symbol, tool) => {
    expect(drawingKeyAction(key(letter, { altKey: true, code }), ctx())).toBe(`tool:${tool}`);
    expect(drawingKeyAction(key(symbol, { altKey: true, code }), ctx({ hasSelection: false }))).toBe(`tool:${tool}`);
    expect(drawingKeyAction(key(letter.toUpperCase(), { altKey: true }), ctx())).toBe(`tool:${tool}`); // no code: the key stands in
  });

  it.each(tools)('%s does nothing without Alt, with another modifier, or where drawing keys are off', (letter, code, _symbol, tool) => {
    expect(drawingKeyAction(key(letter, { code }), ctx())).not.toBe(`tool:${tool}`);
    for (const mod of ['ctrlKey', 'metaKey', 'shiftKey'] as const) {
      expect(drawingKeyAction(key(letter, { altKey: true, code, [mod]: true }), ctx())).toBeNull();
    }
    for (const over of [{ active: false }, { editable: true }, { dragging: true }]) {
      expect(drawingKeyAction(key(letter, { altKey: true, code }), ctx(over))).toBeNull();
    }
    expect(drawingKeyAction(key(letter, { code }), ctx())).toBeNull();
  });

  it('other Alt keys are left alone, and the physical key wins over the typed letter', () => {
    expect(drawingKeyAction(key('a', { altKey: true, code: 'KeyA' }), ctx())).toBeNull();
    expect(drawingKeyAction(key('t', { altKey: true, code: 'KeyK' }), ctx())).toBeNull();
    expect(drawingKeyAction(key('z', { altKey: true, code: 'KeyZ' }), ctx())).toBeNull();
  });

  it('names the chord of each tool in the table', () => {
    for (const { code, shift, tool } of DRAWING_TOOL_KEYS) expect(toolShortcut(tool)).toEqual(['Alt', ...(shift ? ['Shift'] : []), code.slice(3)]);
    expect(toolShortcut('rectangle')).toEqual(['Alt', 'Shift', 'R']);
    expect(toolShortcut('ray')).toBeNull();
  });
});

describe('Alt tool shortcuts for Fibonacci, Brush, Note and Rectangle', () => {
  const tools = [
    ['f', 'KeyF', 'ƒ', false, 'fibRetracement'],
    ['b', 'KeyB', '∫', false, 'brush'],
    ['n', 'KeyN', '˜', false, 'note'],
    ['R', 'KeyR', '‰', true, 'rectangle'],
  ] as const;

  it.each(tools)('Alt with %s picks its tool by the physical key', (letter, code, symbol, shiftKey, tool) => {
    expect(drawingKeyAction(key(letter, { altKey: true, shiftKey, code }), ctx())).toBe(`tool:${tool}`);
    expect(drawingKeyAction(key(symbol, { altKey: true, shiftKey, code }), ctx({ hasSelection: false }))).toBe(`tool:${tool}`);
    expect(drawingKeyAction(key(letter, { altKey: true, shiftKey }), ctx())).toBe(`tool:${tool}`); // no code: the key stands in
    expect(drawingKeyAction(key('t', { altKey: true, shiftKey, code }), ctx())).toBe(`tool:${tool}`); // the code wins over the typed letter
  });

  it.each(tools)('%s picks nothing with the other Shift state, with Ctrl or Cmd, or where drawing keys are off', (letter, code, _symbol, shiftKey, tool) => {
    const e = key(letter, { altKey: true, shiftKey, code });
    expect(drawingKeyAction({ ...e, shiftKey: !shiftKey }, ctx())).toBeNull();
    expect(drawingKeyAction({ ...e, ctrlKey: true }, ctx())).toBeNull();
    expect(drawingKeyAction({ ...e, metaKey: true }, ctx())).toBeNull();
    expect(drawingKeyAction({ ...e, altKey: false }, ctx())).not.toBe(`tool:${tool}`);
    for (const over of [{ active: false }, { editable: true }, { dragging: true }]) expect(drawingKeyAction(e, ctx(over))).toBeNull();
  });

  it('gives Alt+Shift with a letter listed without Shift nothing', () => {
    for (const { code, shift } of DRAWING_TOOL_KEYS) {
      if (!shift) expect([code, drawingKeyAction(key(code.slice(3), { altKey: true, shiftKey: true, code }), ctx())]).toEqual([code, null]);
    }
  });
});
