import { history, historyField, undo } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import { afterEach, describe, expect, it } from 'vitest';
import { editorTheme, setMode } from '../lib/theme';
import { editorThemeExtension } from './PineEditor';

describe('the Pine editor theme compartment', () => {
  afterEach(() => setMode('dark'));

  it('reconfigures to the new mode and keeps the document, selection and undo history', () => {
    const slot = new Compartment();
    let state = EditorState.create({ doc: 'plot(close)', selection: { anchor: 3, head: 5 }, extensions: [history(), slot.of(editorThemeExtension())] });
    state = state.update({ changes: { from: 11, insert: '\n' } }).state;
    const before = slot.get(state);
    const ground = editorTheme().background;
    setMode('light');
    expect(editorTheme().background).not.toBe(ground);
    state = state.update({ effects: slot.reconfigure(editorThemeExtension()) }).state;
    expect(slot.get(state)).not.toBe(before);
    expect(state.doc.toString()).toBe('plot(close)\n');
    expect([state.selection.main.from, state.selection.main.to]).toEqual([3, 5]);
    // the history survived: undo still removes the typed newline
    expect(state.field(historyField)).toBeDefined();
    let undone = state;
    undo({ state, dispatch: (tr) => (undone = tr.state) });
    expect(undone.doc.toString()).toBe('plot(close)');
  });
});
