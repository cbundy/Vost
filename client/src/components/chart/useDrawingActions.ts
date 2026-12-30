import { useMemo, type MutableRefObject, type RefObject } from 'react';
import { prune } from '../../lib/drawingSelection';
import { MOUSE_HIT } from '../../lib/drawingGeometry';
import { copyDrawings, isClipboardEmpty, readDrawings } from '../../lib/drawingClipboard';
import { cloneMany, paste, removeMany, moveTo, redo, rename, reorderMany, scopeFor, setCells, setHidden, setLocked, setScope, setStyleFields, shownIn, undo, withScope, type ChartPlace, type Drawing, type DrawingsState, type ReorderTo, type ScopeKind } from '../../lib/drawings';
import { useStore } from '../../state/store';
import type { DrawingPrimitive } from './drawingPrimitive';
import { TABLE_MAX, deleteColumn, deleteRow, insertColumn, insertRow, tableSize } from '../../lib/geometry/table';
import { cellUnder } from './tableEditing';
import { cellsOf } from './tools/table';
import { CELL_TOOLS, getTool } from './tools';

/** What the right-click menu shows about the selection the pointer is over (one drawing, or several). */
export type DrawingInfo = {
  /** The selected drawings in paint order. */
  ids: string[];
  count: number;
  /** One drawing's name or its tool's label, else "N drawings". */
  title: string;
  /** The one drawing's name; empty for several. */
  name: string;
  /** Every selected drawing is locked. */
  locked: boolean;
  /** Every selected drawing is hidden (a hidden drawing cannot be right-clicked, so this is false in practice). */
  hidden: boolean;
  /** Settings and Rename are for a single drawing. */
  hasSettings: boolean;
  /** For a single table: the cell under the pointer and what rows and columns may still be added or removed. */
  table?: { row: number; col: number; canAddRow: boolean; canAddColumn: boolean; canDeleteRow: boolean; canDeleteColumn: boolean };
};

/** The ways the right-click menu changes a table's rows and columns. */
export type TableEdit = 'addRow' | 'addColumn' | 'deleteRow' | 'deleteColumn';

type Deps = {
  getState(): DrawingsState;
  /** Where the chart is, which decides what it shows. */
  getHere(): ChartPlace;
  setState(next: DrawingsState, persist: boolean): void;
  selectedRef: MutableRefObject<string[]>;
  primRef: MutableRefObject<DrawingPrimitive | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  hiddenRef: MutableRefObject<boolean>;
  sync(): void;
  /** Opens the drawing's settings dialog, or the note input for a note. */
  edit(id: string): void;
  /** Scrolls the chart so the drawing's time span is in view. */
  locate(id: string): void;
  deleteAll(): void;
};

/**
 * What the user can do to the selected drawing and to the chart's drawings: the keyboard shortcuts and the
 * right-click menu both go through these. Each edit is one undo step.
 */
export function useDrawingActions({ getState, getHere, setState, selectedRef, primRef, containerRef, hiddenRef, sync, edit, locate, deleteAll }: Deps) {
  return useMemo(() => {
    const select = (ids: string[]) => {
      selectedRef.current = ids;
      sync();
    };
    /** The selected drawings in paint order. */
    const selected = () => {
      const set = new Set(selectedRef.current);
      return getState().drawings.filter((d) => set.has(d.id));
    };
    const find = (id: string) => getState().drawings.find((d) => d.id === id);
    const apply = (next: DrawingsState) => {
      if (next !== getState()) setState(next, true);
    };
    /** The menu model of one drawing (no pointer cell). */
    const infoOf = (d: Drawing): DrawingInfo => {
      const tool = getTool(d.tool);
      return { ids: [d.id], count: 1, title: d.name ?? tool?.label ?? d.tool, name: d.name ?? '', locked: d.locked === true, hidden: d.hidden === true, hasSettings: !!tool && (!!tool.settings || !!tool.text) };
    };
    return {
      /** Describes one drawing for a menu without a pointer (the floating toolbar's), or null when it is gone. */
      infoFor(id: string): DrawingInfo | null {
        const d = find(id);
        return d ? infoOf(d) : null;
      },
      /** Selects (keeping a selection the drawing is in) and describes the drawing under a screen position; null over empty chart or while drawings are hidden. */
      drawingAt(clientX: number, clientY: number): DrawingInfo | null {
        const el = containerRef.current;
        const prim = primRef.current;
        if (!el || !prim || hiddenRef.current) return null;
        const r = el.getBoundingClientRect();
        const hit = prim.hit({ x: clientX - r.left, y: clientY - r.top }, MOUSE_HIT);
        const d = hit && find(hit.id);
        if (!d) return null;
        if (!selectedRef.current.includes(d.id)) select([d.id]);
        else sync();
        const list = selected();
        if (list.length > 1) {
          return { ids: list.map((x) => x.id), count: list.length, title: `${list.length} drawings`, name: '', locked: list.every((x) => x.locked === true), hidden: list.every((x) => x.hidden === true), hasSettings: false };
        }
        const info = infoOf(d);
        const cell = CELL_TOOLS.has(d.tool) ? cellUnder(prim, d, { x: clientX - r.left, y: clientY - r.top }, true) : null;
        if (cell) {
          const { rows, cols } = tableSize(cellsOf(d.cells ?? []));
          info.table = { ...cell, canAddRow: rows < TABLE_MAX, canAddColumn: cols < TABLE_MAX, canDeleteRow: rows > 1, canDeleteColumn: cols > 1 };
        }
        return info;
      },
      /** Adds a row below or a column right of a table's cell, or deletes that cell's row or column, as one undo step. */
      editTable(id: string, edit: TableEdit, row: number, col: number) {
        const d = find(id);
        if (!d || !CELL_TOOLS.has(d.tool)) return;
        const cells = cellsOf(d.cells ?? []);
        const next = edit === 'addRow' ? insertRow(cells, row + 1) : edit === 'addColumn' ? insertColumn(cells, col + 1) : edit === 'deleteRow' ? deleteRow(cells, row) : deleteColumn(cells, col);
        apply(setCells(getState(), id, next));
      },
      edit,
      locate,
      /** Writes style values of a drawing as one undo step (an `undefined` value removes its key). */
      setStyleFields: (id: string, partial: Readonly<Record<string, unknown>>) => apply(setStyleFields(getState(), id, partial)),
      rename: (id: string, name: string) => apply(rename(getState(), id, name)),
      /** Changes where one drawing shows, seen from this chart, as one undo step. */
      setScope: (id: string, kind: ScopeKind) => apply(setScope(getState(), id, scopeFor(kind, getHere()))),
      /** Locks them all, or unlocks them when every one is locked already. */
      toggleLock(ids: readonly string[]) {
        const list = getState().drawings.filter((d) => ids.includes(d.id));
        if (list.length > 0) apply(setLocked(getState(), ids, !list.every((d) => d.locked === true)));
      },
      /** Hides or shows drawings as one undo step; hidden drawings leave the selection. */
      setHidden: (ids: readonly string[], hidden: boolean) => apply(setHidden(getState(), ids, hidden)),
      toggleHidden(id: string) {
        const d = find(id);
        if (d) apply(setHidden(getState(), [id], d.hidden !== true));
      },
      /** Moves a drawing to a paint-order index among those the chart shows (0 is the bottom) as one undo step. */
      moveTo: (id: string, index: number) => apply(moveTo(getState(), id, index, getHere())),
      /** Selects exactly these drawings (the Objects panel's click). */
      selectIds(ids: readonly string[]) {
        const live = new Set(shownIn(getState().drawings, getHere()).filter((d) => d.hidden !== true).map((d) => d.id));
        select(ids.filter((id) => live.has(id)));
      },
      reorder: (ids: readonly string[], to: ReorderTo) => apply(reorderMany(getState(), ids, to, getHere())),
      /** Copies drawings just above themselves and selects the copies. */
      clone(ids: readonly string[]) {
        const st = getState();
        const next = cloneMany(st, ids);
        if (next === st) return;
        const old = new Set(st.drawings.map((d) => d.id));
        setState(next, true);
        select(next.drawings.filter((d) => !old.has(d.id)).map((d) => d.id));
      },
      /** Puts drawings (the selection by default) on the tab's clipboard in paint order. */
      copy(ids?: readonly string[]) {
        const list = ids ? getState().drawings.filter((d) => ids.includes(d.id)) : selected();
        if (list.length > 0) copyDrawings(list);
      },
      /** Adds the clipboard's drawings to this chart's source, shown where a new drawing would be, and selects them. Returns whether anything was added. */
      paste(): boolean {
        const st = getState();
        const scope = scopeFor(useStore.getState().drawingNewScope, getHere());
        const clip = readDrawings().map((d) => withScope(d, scope));
        const next = paste(st, clip);
        if (next === st) return false;
        setState(next, true);
        select(next.drawings.slice(st.drawings.length).map((d) => d.id));
        return true;
      },
      remove(ids: readonly string[]) {
        apply(removeMany(getState(), ids));
        select(prune(selectedRef.current, getState().drawings) as string[]);
      },
      /** Steps the drawing history back or forward (Ctrl+Z / Ctrl+Shift+Z and the top bar's buttons), pruning the selection. */
      undo() {
        const st = getState();
        const next = undo(st, getHere());
        if (next === st) return;
        selectedRef.current = prune(selectedRef.current, next.drawings);
        setState(next, true);
      },
      redo() {
        const st = getState();
        const next = redo(st, getHere());
        if (next === st) return;
        selectedRef.current = prune(selectedRef.current, next.drawings);
        setState(next, true);
      },
      canPaste: () => !isClipboardEmpty(),
      /** Whether "Remove drawings" has anything to remove. */
      canRemoveAll: () => shownIn(getState().drawings, getHere()).length > 0,
      removeAll: deleteAll,
    };
  }, [getState, getHere, setState, selectedRef, primRef, containerRef, hiddenRef, sync, edit, locate, deleteAll]);
}

export type DrawingActions = ReturnType<typeof useDrawingActions>;
