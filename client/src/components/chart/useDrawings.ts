import type { IChartApi, TrackingModeExitMode } from 'lightweight-charts';
import { flushSync } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { keepable, toolAfterDrawing } from '../../lib/drawingKeep';
import { MOUSE_HIT, TOUCH_HIT, WEAK_MAGNET_PX, snapToBar, type Pt, timeToLogical } from '../../lib/drawingGeometry';
import { locateRange } from '../../lib/objectProperties';
import { flushStorage } from '../../lib/storage';
import {
  add,
  commit,
  createDrawingsStorage,
  emptyState,
  loadDrawings,
  saveDrawings,
  newDrawingId,
  previewMany,
  remove,
  removeAll,
  removeMany,
  cleanText,
  cloneMany,
  setCell,
  setCells,
  setText,
  sourceKey,
  stateImageKeys,
  persistedImageKeys,
  anchorRange,
  inScope,
  keepElsewhere,
  scopeFor,
  shownIn,
  withScope,
  type ChartPlace,
  type ScopeKind,
  type Anchor,
  type Drawing,
  type DrawingsState,
  type DrawingsStorage,
} from '../../lib/drawings';
import { addAll, emptyPress, normalizeRect, only, prune, toggle } from '../../lib/drawingSelection';
import { drawingKeyAction } from '../../lib/drawingKeys';
import { IS_MAC } from '../../lib/layoutKeys';
import { isEditable } from '../../lib/isEditable';
import { DRAG_PX, closesOnFirst, endDraft, endFreehand, extendFreehand, isOpenEnded, moveDraft, pressDraft, releaseDraft, secondFinger, startDraft, startFreehand, undoPoint, type Draft } from '../../lib/drawingDraft';
import { allEntries, CURSOR, ERASER, type CursorKind, type RailEntry } from '../../lib/drawingRail';
import { useStore } from '../../state/store';
import { DrawingPrimitive } from './drawingPrimitive';
import { NotePopups } from './notePopups';
import { editorStyle, type EditorTarget } from './textPlacement';
import { usePublishDrawings } from './activeDrawings';
import { cellRect, cellUnder } from './tableEditing';
import { available, createSweeper, migrateBrowserImages, registerImageRefs } from '../../lib/drawingImages';
import { dragCorner, fitToHalfPane, naturalEnd } from '../../lib/geometry/image';
import { subscribeBitmaps } from './imageCache';
import { IMAGE_TOOL, adoptFile, dragHasFiles, droppedFile, getPending, openChooser, pictureFrom, setPending } from './imagePlacement';
import { TABLE_DEFAULT_COLS, TABLE_DEFAULT_ROWS, emptyCells, stepCell } from '../../lib/geometry/table';
import { moveMeasure, moveMeasurePoint, type MeasurePress } from '../../lib/geometry/measure';
import { useDrawingToolbar } from './useDrawingToolbar';
import { createHoldStroke, type HoldStroke } from './holdStroke';
import { armedGlyph, hoverGlyph, previewStyleDrag } from './glyphPlacement';
import { useDrawingActions } from './useDrawingActions';
import { useDrawingSettings } from './useDrawingSettings';
import type { DragMods } from './tools/types';
import { ANCHOR_COUNTS, CAPTION_TOOLS, CELL_TOOLS, GLYPH_TOOLS, PANE_TOOLS, TEXT_TOOLS, TRANSIENT_TOOLS, VALIDATORS, getTool, type DrawingTool } from './tools';
import { useChart, useChartStore } from '../../state/chartContext';
import type { MainSeriesApi } from './mainSeries';

export { CURSOR, ERASER };

/** Cursors the hover state sets: a small dot, and the eraser over a drawing it would delete. */
const DOT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="3" fill="#e5e7eb" stroke="#111827" stroke-width="1"/></svg>')}") 8 8, default`;
const ERASE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8" fill="none" stroke="#ef4444" stroke-width="2"/><path d="M5 15L15 5" stroke="#ef4444" stroke-width="2"/></svg>')}") 10 10, not-allowed`;

/** The container's cursor over empty chart for a mode and cursor kind ('' is the chart's own). */
function baseCursor(tool: string, kind: CursorKind): string {
  if (tool === ERASER) return 'default';
  if (tool !== CURSOR) return 'crosshair';
  return kind === 'dot' ? DOT_CURSOR : '';
}

/** The tab's one drawings store, shared by every chart panel (see createDrawingsStorage). */
let storage: DrawingsStorage | null = null;
function drawingsStorage(): DrawingsStorage {
  storage ??= createDrawingsStorage(() => loadDrawings(ANCHOR_COUNTS, TEXT_TOOLS, TRANSIENT_TOOLS, PANE_TOOLS, CAPTION_TOOLS, VALIDATORS).sources, saveDrawings);
  return storage;
}

/** The tab's one picture sweeper: it reads the persisted drawings fresh (after writing any pending save) and the in-tab references. */
let sweeper: ReturnType<typeof createSweeper> | null = null;
function imageSweeper() {
  sweeper ??= createSweeper(() => {
    drawingsStorage().flush();
    return persistedImageKeys();
  });
  return sweeper;
}

/** The library's `TrackingModeExitMode.OnTouchEnd`: only its types are imported here (see chartEngine). */
const ON_TOUCH_END = 0 as TrackingModeExitMode;

/** Two taps on the same note within this many ms open its editor. */
const DOUBLE_TAP_MS = 350;

/** A double-click or double tap this soon after a drawing was placed belongs to the placing, not to the new drawing. */
const DRAFT_END_GRACE_MS = 500;

export type DrawingEditor = {
  /** Changes with every opening, so the input is made new. */
  key: number;
  left: number;
  top: number;
  text: string;
  /** The tool's resolved style the note is typed in. */
  style: Readonly<Record<string, unknown>>;
  onCommit(text: string): void;
  onCancel(): void;
  /** A table cell's editor: its width, and Tab (1) or Shift+Tab (-1) to commit and move to the next or previous cell. */
  width?: number;
  onTab?(text: string, dir: 1 | -1): void;
};

/** Where a dragged handle now is: its starting pixel moved by the drag. */
function handleTarget(def: DrawingTool, drag: Drag, item: DragItem, prim: DrawingPrimitive, dx: number, dy: number): Pt {
  const h = def.handles(item.origPts, prim.viewFor({ tool: def.id, anchors: item.origAnchors, text: item.origText, cells: item.origCells, style: item.origStyle }))[drag.handle as number];
  return { x: h.x + dx, y: h.y + dy };
}

/** What a handle drag may know besides the pointer: the Shift key and the drawing's view (its effective style, the tick size). */
function dragMods(prim: DrawingPrimitive, item: DragItem, shift: boolean): DragMods {
  const view = prim.viewFor({ tool: item.tool, anchors: item.origAnchors, style: item.origStyle });
  return { shift, style: view.style, view };
}

/** One drawing a drag moves, as it was when the press began. */
type DragItem = { id: string; tool: string; origAnchors: Anchor[]; origText: string | undefined; origCells: string[][] | undefined; origStyle: Drawing['style']; origPts: Pt[] };
/** `items` is every drawing a body drag moves, or the one whose handle is dragged. */
type Drag = { handle: number | null; start: Pt; items: DragItem[]; before: Drawing[]; /** A press on a member of a selection: a release without moving keeps just this one. */ collapseTo: string | null };
const dragItem = (d: Drawing, origPts: Pt[]): DragItem => ({ id: d.id, tool: d.tool, origAnchors: d.anchors, origText: d.text, origCells: d.cells, origStyle: d.style, origPts });
/** The draft as a drawing the primitive paints (it has fewer anchors than the tool needs until it is placed). */
const draftDrawing = (d: Draft | null): Drawing | null => {
  if (!d) return null;
  const picture = d.tool === IMAGE_TOOL ? getPending() : null;
  return { id: 'draft', tool: d.tool, anchors: d.anchors, ...(picture ? { image: picture } : {}) };
};

/**
 * Chart drawing: owns the drawing primitive, the active tool, the selection, pointer routing on the chart
 * container, keyboard shortcuts and persistence. Returns the active tool id for the rail.
 */
export function useDrawings(
  chart: IChartApi | null,
  series: MainSeriesApi | null,
  containerRef: RefObject<HTMLDivElement | null>,
  /** Whether this chart is the active one: only then do the keyboard shortcuts act on it. */
  active = true,
) {
  const providerId = useChart((s) => s.providerId);
  const chartStore = useChartStore();
  const symbol = useChart((s) => s.symbol);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const hasData = useChart((s) => s.candles.length > 0);
  const magnet = useStore((s) => s.drawingMagnet);
  const hidden = useStore((s) => s.drawingsHidden);
  const magnetStrength = useStore((s) => s.drawingMagnetStrength);
  const lockAll = useStore((s) => s.drawingsLocked);
  const stayMode = useStore((s) => s.drawingStayMode);
  const dragToPlace = useStore((s) => s.drawingDragToPlace);
  const holdStroke = useStore((s) => s.drawingHoldStroke);
  const toolbarAfter = useStore((s) => s.drawingToolbarAfter);
  const newScope = useStore((s) => s.drawingNewScope);
  const chartId = useChart((s) => s.id);
  const layoutId = useStore((s) => s.savedLayouts.currentId);
  const defaults = useStore((s) => s.drawingDefaults);
  const timeframe = useChart((s) => s.timeframe);
  const cursorKind = useStore((s) => s.cursorKind);
  const key = sourceKey({ providerId, symbol, activeDatasetId });

  const [tool, setToolState] = useState(CURSOR);
  const [drawingCount, setDrawingCount] = useState(0);
  /** Bumped by the `;` key: the rail opens its tool search when it changes. */
  const [searchRequest, setSearchRequest] = useState(0);
  /** The glyph tool whose picker is open (Icons, Emojis or Stickers), or null. */
  const [picker, setPicker] = useState<string | null>(null);
  const [imagesAvailable, setImagesAvailable] = useState(true);
  const imagesAvailableRef = useRef(true);
  imagesAvailableRef.current = imagesAvailable;
  const toolRef = useRef(CURSOR);
  const keyRef = useRef(key);
  const hasDataRef = useRef(hasData);
  const primRef = useRef<DrawingPrimitive | null>(null);
  const statesRef = useRef(new Map<string, DrawingsState>());
  const selectedRef = useRef<string[]>([]);
  const draftRef = useRef<Draft | null>(null);
  /** Ends the open-ended draft in flight (Enter); set by the pointer effect, which owns finishing a drawing. */
  const endDraftRef = useRef<() => void>(() => {});
  const dragRef = useRef<Drag | null>(null);
  /** Draw by holding; made by the pointer effect, which owns adding a drawing. */
  const holdRef = useRef<HoldStroke | null>(null);
  const measureRef = useRef<Drawing | null>(null);
  const editTargetRef = useRef<EditorTarget | null>(null);
  const popupsRef = useRef(new NotePopups());
  const editorKeyRef = useRef(0);
  const [editor, setEditor] = useState<DrawingEditor | null>(null);
  const magnetRef = useRef(magnet);
  const hiddenRef = useRef(hidden);
  const strengthRef = useRef(magnetStrength);
  const lockAllRef = useRef(lockAll);
  const stayRef = useRef(stayMode);
  const cursorKindRef = useRef(cursorKind);
  cursorKindRef.current = cursorKind;
  /** The tool a double-click keeps picked after each drawing; in memory only. */
  const keptRef = useRef<string | null>(null);
  magnetRef.current = magnet;
  hiddenRef.current = hidden;
  strengthRef.current = magnetStrength;
  lockAllRef.current = lockAll;
  stayRef.current = stayMode;
  primRef.current?.setLockAll(lockAll);
  keyRef.current = key;
  hasDataRef.current = hasData;

  /** Where this chart is: what decides which drawings of its source it shows. */
  const hereRef = useRef<ChartPlace>({ layout: layoutId, chart: chartId });
  hereRef.current = { layout: layoutId, chart: chartId };
  primRef.current?.setHere(hereRef.current);
  const getHere = useCallback(() => hereRef.current, []);

  const publishRef = useRef<() => void>(() => {});
  const toolbarRefreshRef = useRef<() => void>(() => {});
  const toolbarFollowRef = useRef<(p: DrawingPrimitive) => () => void>(() => () => {});

  const getState = useCallback((): DrawingsState => {
    const k = keyRef.current;
    let st = statesRef.current.get(k);
    if (!st) {
      st = emptyState(drawingsStorage().get(k));
      statesRef.current.set(k, st);
    }
    return st;
  }, []);

  /** The drawings this chart shows. */
  const shownDrawings = useCallback(() => shownIn(getState().drawings, hereRef.current), [getState]);

  const sync = useCallback(() => {
    // A drawing that is hidden, or shows elsewhere, cannot be selected.
    if (selectedRef.current.length > 0) {
      const gone = new Set(getState().drawings.filter((d) => d.hidden === true || !inScope(d, hereRef.current)).map((d) => d.id));
      if (selectedRef.current.some((id) => gone.has(id))) selectedRef.current = selectedRef.current.filter((id) => !gone.has(id));
    }
    popupsRef.current.prune(getState().drawings);
    primRef.current?.setPopups(popupsRef.current.hovered, popupsRef.current.pinned);
    if (hiddenRef.current) primRef.current?.set([], [], null);
    else {
      primRef.current?.set(
        getState().drawings,
        selectedRef.current,
        draftDrawing(draftRef.current),
        measureRef.current,
        editTargetRef.current && !editTargetRef.current.cell ? editTargetRef.current.id : null,
      );
    }
    publishRef.current();
    toolbarRefreshRef.current();
  }, [getState]);

  const setState = useCallback(
    (next: DrawingsState, persist: boolean) => {
      statesRef.current.set(keyRef.current, next);
      setDrawingCount(shownIn(next.drawings, hereRef.current).length);
      if (persist) {
        drawingsStorage().set(keyRef.current, next.drawings);
        imageSweeper().schedule();
      }
      sync();
    },
    [sync],
  );

  const setTool = useCallback(
    (id: string) => {
      if (id !== CURSOR && hiddenRef.current) return;
      if (id !== IMAGE_TOOL) setPending(null);
      if (id !== keptRef.current) keptRef.current = null;
      toolRef.current = id;
      setToolState(id);
      draftRef.current = null;
      if (id !== CURSOR) selectedRef.current = [];
      sync();
    },
    [sync],
  );

  const select = useCallback(
    (id: string | null) => {
      selectedRef.current = id ? only(id) : [];
      sync();
    },
    [sync],
  );
  const restore = useCallback((k: string, drawings: Drawing[]) => {
    const st = statesRef.current.get(k);
    if (st) statesRef.current.set(k, { ...st, drawings: keepElsewhere(drawings, st.drawings, hereRef.current) });
  }, []);
  const { settings, openSettings, settingsOpenRef } = useDrawingSettings({ sourceKey: key, getState, getHere, restore, setState, select });

  /* A new timeframe or default style changes what shows and how. */
  useEffect(() => {
    sync();
  }, [timeframe, defaults, sync]);

  /** Selects a drawing just placed, unless Toolbar after drawing is off: then nothing is selected. */
  const selectNew = useCallback((id: string) => {
    selectedRef.current = useStore.getState().drawingToolbarAfter ? only(id) : [];
  }, []);
  /** Where a drawing made here shows: the "New drawings show on" choice. */
  const newDrawingScope = useCallback(() => scopeFor(useStore.getState().drawingNewScope, hereRef.current), []);

  /** The rail's pick: any tool, Cursor too, clears a measure left on the chart. */
  const pickTool = useCallback(
    (id: string) => {
      holdRef.current?.reset();
      measureRef.current = null;
      setTool(id);
    },
    [setTool],
  );

  /** A chosen, pasted or dropped file becomes the pending picture, or its refusal is shown. */
  const adoptPicture = useCallback(
    async (file: Blob) => {
      const r = await adoptFile(file);
      if (!r.ok) {
        useStore.getState().pushToast('error', r.message);
        return;
      }
      // The tool was changed while the file was stored: the picture stays in the store, unplaced.
      if (toolRef.current !== IMAGE_TOOL) setPending(null);
      sync();
    },
    [sync],
  );

  /** The rail's pick of one entry: sets its mode (and cursor kind) and remembers it as its family's last tool. */
  const pickEntry = useCallback(
    (e: RailEntry): boolean => {
      // Every explicit pick ends a keep, the kept tool's own included.
      keptRef.current = null;
      if (e.toolId !== CURSOR && (hiddenRef.current || !hasDataRef.current)) return false;
      if (e.toolId === IMAGE_TOOL && !imagesAvailableRef.current) return false;
      // A glyph tool is armed by choosing an item in its picker; the picker opens first.
      if (GLYPH_TOOLS.has(e.toolId)) setPicker(e.toolId);
      else pickTool(e.toolId);
      if (e.toolId === IMAGE_TOOL) openChooser((file) => void adoptPicture(file));
      const app = useStore.getState();
      if (e.cursorKind) app.setCursorKind(e.cursorKind);
      app.setDrawingLastTool(e.group, e.key);
      app.addRecentTool(e.key);
      return true;
    },
    [pickTool, adoptPicture],
  );

  /** A double-click's pick: the entry's tool stays picked after each drawing. A glyph tool's picker is still open here. */
  const keepEntry = useCallback(
    (e: RailEntry) => {
      if (pickEntry(e) && keepable(e)) keptRef.current = e.toolId;
    },
    [pickEntry],
  );

  /* A pick asked for from outside (the command palette). One this panel cannot take (the Tape view) is dropped, not kept for later. */
  const toolRequest = useChart((s) => s.toolRequest);
  useEffect(() => {
    if (!toolRequest) return;
    chartStore.getState().clearToolRequest();
    const entry = allEntries().find((e) => e.key === toolRequest.key);
    if (entry && active) pickEntry(entry);
  }, [toolRequest, active, pickEntry, chartStore]);

  /** The picker's choice: the tool is armed with the entry and the item follows the pointer until it is placed. */
  const choosePick = useCallback(
    (id: string) => {
      const toolId = picker;
      setPicker(null);
      if (!toolId || hiddenRef.current || !hasDataRef.current) return;
      useStore.getState().pickGlyph(toolId, id);
      pickTool(toolId);
    },
    [picker, pickTool],
  );
  const closePicker = useCallback(() => setPicker(null), []);

  /** Pixel position of the editor's note: the container's offset in the chart area plus the anchor's pixel. */
  const editorPos = useCallback(
    (anchor: Anchor, toolId: string): { left: number; top: number } | null => {
      const pt = primRef.current?.toPoint(anchor, getTool(toolId));
      const el = containerRef.current;
      return pt && el ? { left: el.offsetLeft + pt.x, top: el.offsetTop + pt.y } : null;
    },
    [containerRef],
  );

  /** Where the open editor goes: a note at its anchor, a table cell over the cell (with the cell's width). */
  const editorPlace = useCallback(
    (target: EditorTarget): { left: number; top: number; width?: number } | null => {
      if (!target.cell) return editorPos(target.anchors[0], target.tool);
      const d = getState().drawings.find((x) => x.id === target.id);
      const prim = primRef.current;
      const el = containerRef.current;
      const r = d && prim && el ? cellRect(prim, d, target.cell) : null;
      return r && el ? { left: el.offsetLeft + r.left, top: el.offsetTop + r.top, width: r.width } : null;
    },
    [containerRef, editorPos, getState],
  );

  const closeEditor = useCallback(() => {
    if (!editTargetRef.current) return;
    editTargetRef.current = null;
    setEditor(null);
    sync();
  }, [sync]);

  const commitEditor = useCallback(
    (target: EditorTarget, raw: string) => {
      if (editTargetRef.current?.key !== target.key) return;
      const text = cleanText(raw);
      editTargetRef.current = null;
      setEditor(null);
      if (target.cell && target.id !== null) {
        // A table cell may be emptied: the table stays.
        setState(setCell(getState(), target.id, target.cell.row, target.cell.col, text), true);
        if (target.fresh) selectNew(target.id);
        else selectedRef.current = only(target.id);
      } else if (target.id === null) {
        if (text) {
          const id = newDrawingId();
          setState(add(getState(), withScope({ id, tool: target.tool, anchors: target.anchors, text }, newDrawingScope())), true);
          selectNew(id);
        }
      } else if (!text) {
        setState(remove(getState(), target.id), true);
        selectedRef.current = prune(selectedRef.current, getState().drawings);
      } else {
        setState(setText(getState(), target.id, text), true);
        selectedRef.current = only(target.id);
      }
      sync();
    },
    [getState, setState, sync, selectNew, newDrawingScope],
  );

  /** Opens the note input at an anchor; for an existing note pass its id and text. Renders at once so it can take focus. */
  const openEditor = useCallback(
    (id: string | null, toolId: string, anchors: Anchor[], text: string, own?: Drawing['style']) => {
      if (editTargetRef.current && editTargetRef.current.id === id && id !== null) return;
      const pos = editorPos(anchors[0], toolId);
      if (!pos) return;
      const style = editorStyle(toolId, own, useStore.getState().drawingDefaults);
      const target: EditorTarget = { id, tool: toolId, anchors, text, style, key: ++editorKeyRef.current };
      editTargetRef.current = target;
      flushSync(() =>
        setEditor({
          key: target.key,
          ...pos,
          text,
          style,
          onCommit: (t) => commitEditor(target, t),
          onCancel: closeEditor,
        }),
      );
      sync();
    },
    [closeEditor, commitEditor, editorPos, sync],
  );

  /** Opens the cell input over a cell of a table; Tab commits it and opens the next cell, the last one closes. */
  const openCell = useCallback(
    (id: string, row: number, col: number, fresh = false) => {
      const d = getState().drawings.find((x) => x.id === id);
      if (!d || !CELL_TOOLS.has(d.tool)) return;
      if (editTargetRef.current?.id === id && editTargetRef.current.cell?.row === row && editTargetRef.current.cell.col === col) return;
      // A table stored without cells starts with the default empty ones.
      if (!d.cells) setState(setCells(getState(), id, emptyCells(TABLE_DEFAULT_ROWS, TABLE_DEFAULT_COLS)), true);
      const cells = getState().drawings.find((x) => x.id === id)?.cells;
      if (cells?.[row]?.[col] === undefined) return;
      const style = editorStyle(d.tool, d.style, useStore.getState().drawingDefaults);
      const target: EditorTarget = { id, tool: d.tool, anchors: d.anchors, text: cells[row][col], style, key: ++editorKeyRef.current, cell: { row, col }, fresh };
      const pos = editorPlace(target);
      if (!pos) return;
      editTargetRef.current = target;
      flushSync(() =>
        setEditor({
          key: target.key,
          ...pos,
          text: target.text,
          style,
          onCommit: (t) => commitEditor(target, t),
          onCancel: closeEditor,
          onTab: (t, dir) => {
            commitEditor(target, t);
            const next = stepCell(getState().drawings.find((x) => x.id === id)?.cells ?? cells, row, col, dir);
            if (next) openCellRef.current(id, next.row, next.col, fresh);
          },
        }),
      );
      sync();
    },
    [closeEditor, commitEditor, editorPlace, getState, setState, sync],
  );
  const openCellRef = useRef(openCell);
  openCellRef.current = openCell;

  /** Removes every drawing this chart shows as one undo step; `confirm: false` when the caller has already asked. */
  const deleteAll = useCallback((opts?: { confirm: boolean }) => {
    if (shownDrawings().length === 0) return;
    if (opts?.confirm !== false && !window.confirm('Delete all drawings on this chart?')) return;
    setState(removeAll(getState(), hereRef.current), true);
    selectedRef.current = [];
    draftRef.current = null;
    sync();
  }, [getState, shownDrawings, setState, sync]);

  const edit = useCallback(
    (id: string) => {
      const d = getState().drawings.find((x) => x.id === id);
      if (!d) return;
      if (TEXT_TOOLS.has(d.tool)) openEditor(d.id, d.tool, d.anchors, d.text ?? '', d.style);
      else openSettings(d.id);
    },
    [getState, openEditor, openSettings],
  );
  const locate = useCallback(
    (id: string) => {
      const d = getState().drawings.find((x) => x.id === id);
      const view = chart?.timeScale().getVisibleLogicalRange();
      if (!chart || !d || !view || getTool(d.tool)?.paneAnchored) return;
      const times = chartStore.getState().candles.map((c) => c.time);
      const range = locateRange(view, d.anchors.map((a) => timeToLogical(times, a.time)), times.length);
      if (range) chart.timeScale().setVisibleLogicalRange(range);
    },
    [chart, chartStore, getState],
  );
  const actions = useDrawingActions({ getState, getHere, setState, selectedRef, primRef, containerRef, hiddenRef, sync, edit, locate, deleteAll });
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  publishRef.current = usePublishDrawings({ active, sourceKey: key, getState, getHere, selectedRef, primRef, hiddenRef, actions });

  const toolbar = useDrawingToolbar({
    getState,
    setState,
    selectedRef,
    primRef,
    containerRef,
    hiddenRef,
    toolRef,
    writeStyle: actions.setStyleFields,
    isDragging: () => dragRef.current != null,
    isEditing: () => editTargetRef.current != null || settingsOpenRef.current != null,
  });
  toolbarRefreshRef.current = toolbar.refresh;
  toolbarFollowRef.current = toolbar.follow;

  /* The input follows its anchor when the chart pans, zooms or resizes. */
  useEffect(() => {
    const el = containerRef.current;
    if (!chart || !el) return;
    const place = () => {
      const target = editTargetRef.current;
      const pos = target && editorPlace(target);
      if (!pos) return;
      setEditor((cur) => (cur && cur.key === target.key && (cur.left !== pos.left || cur.top !== pos.top || cur.width !== pos.width) ? { ...cur, ...pos } : cur));
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => {
      try {
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(place);
      } catch {
        /* the chart is already gone */
      }
      ro.disconnect();
    };
  }, [chart, containerRef, editorPlace]);

  /* Primitive on the main series. */
  useEffect(() => {
    if (!chart || !series) return;
    let cachedFor: unknown = null;
    let cachedTimes: number[] = [];
    const prim = new DrawingPrimitive(() => {
      const candles = chartStore.getState().candles;
      if (candles !== cachedFor) {
        cachedFor = candles;
        cachedTimes = candles.map((c) => c.time);
      }
      return cachedTimes;
    }, () => chartStore.getState().timeframe, () => useStore.getState().drawingDefaults, () => chartStore.getState().candles);
    prim.setLockAll(lockAllRef.current);
    prim.setHere(hereRef.current);
    series.attachPrimitive(prim);
    primRef.current = prim;
    const unfollow = toolbarFollowRef.current(prim);
    sync();
    return () => {
      unfollow();
      primRef.current = null;
      try {
        series.detachPrimitive(prim);
      } catch {
        /* the chart is already gone */
      }
    };
  }, [chart, series, sync]);

  /* A different source shows its own drawings and drops any selection or draft in flight. */
  useEffect(() => {
    holdRef.current?.reset();
    selectedRef.current = [];
    draftRef.current = null;
    dragRef.current = null;
    measureRef.current = null;
    editTargetRef.current = null;
    popupsRef.current.clear();
    setEditor(null);
    setDrawingCount(shownDrawings().length);
    sync();
  }, [key, sync, shownDrawings]);

  /* Another current layout under the same chart (Make a copy): other drawings show, and the history of the old place is dropped. */
  const placeRef = useRef(`${layoutId} ${chartId}`);
  useEffect(() => {
    const place = `${layoutId} ${chartId}`;
    if (placeRef.current === place) return;
    placeRef.current = place;
    for (const [k, st] of statesRef.current) statesRef.current.set(k, emptyState(st.drawings));
    setDrawingCount(shownDrawings().length);
    sync();
  }, [layoutId, chartId, sync, shownDrawings]);

  /* Pictures: move the ones this browser still holds to the server, then whether the server can store them, the references this tab holds, a repaint when a picture is decoded, a first sweep. */
  useEffect(() => {
    let on = true;
    void migrateBrowserImages()
      .then(() => available())
      .then((ok) => {
        if (on) setImagesAvailable(ok);
        imageSweeper().schedule();
      });
    const unregister = registerImageRefs(() => [...statesRef.current.values()].flatMap(stateImageKeys));
    const unsubscribe = subscribeBitmaps(sync);
    return () => {
      on = false;
      unregister();
      unsubscribe();
    };
  }, [sync]);

  /* Hide all: nothing is painted or hit, and the selection, any draft and the tool are dropped. */
  useEffect(() => {
    if (hidden) {
      holdRef.current?.reset();
      selectedRef.current = [];
      draftRef.current = null;
      dragRef.current = null;
      measureRef.current = null;
      editTargetRef.current = null;
      setEditor(null);
      keptRef.current = null;
      toolRef.current = CURSOR;
      setToolState(CURSOR);
    }
    sync();
  }, [hidden, sync]);

  /* No data, no drawing. */
  useEffect(() => {
    if (!hasData) {
      holdRef.current?.reset();
      setTool(CURSOR);
    }
  }, [hasData, setTool]);

  /* Flush a pending save when the page goes away. */
  useEffect(() => {
    const flush = () => {
      drawingsStorage().flush();
      flushStorage();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  /* Pointer routing on the chart container. */
  useEffect(() => {
    const el = containerRef.current;
    if (!chart || !el) return;
    let swallow = false;
    let idle: { p: Pt; collapseTo?: string; /** A still release toggles this note's popup. */ pin?: string } | null = null;
    /** A Ctrl+press (Cmd on a Mac) on empty chart: the corner it began at and where the pointer is now. */
    let box: { start: Pt; cur: Pt } | null = null;
    /** A press on the shown measure: which part it took, where, and the measure as the drag last left it. */
    let measureDrag: { part: Exclude<MeasurePress, 'clear'>; start: Pt; from: Anchor; orig: Anchor[]; origPts: Pt[]; shown: Drawing } | null = null;
    let touch = false;
    let lastTap: { id: string; t: number; p: Pt } | null = null;
    /** The last touch press that added a point to an open-ended draft: a second one close by in time and place ends it. */
    let draftTap: { t: number; p: Pt } | null = null;
    /** When an open-ended draft last ended: the double-click that follows must not open the new drawing's settings. */
    let draftEndedAt = -Infinity;

    /** Magnet: snap an anchor to the nearest bar's time and OHLC price. */
    const snap = (a: Anchor, def?: DrawingTool): Anchor => {
      if (!magnetRef.current || def?.paneAnchored) return a;
      const series = strengthRef.current === 'weak' ? primRef.current?.priceSeries() : null;
      const within =
        strengthRef.current === 'weak'
          ? { px: WEAK_MAGNET_PX, y: (price: number) => (series ? (series.priceToCoordinate(price) as number | null) : null) }
          : undefined;
      return snapToBar(chartStore.getState().candles, a, { priceOnly: def?.priceOnly, timeOnly: def?.timeOnly }, within);
    };

    /** A drawing that cannot be moved: its own lock or Lock all drawings. */
    const isLocked = (d: Drawing): boolean => lockAllRef.current || !!d.locked;

    /** After a drawing: back to the cursor, unless Stay in drawing mode or a double-click keeps the tool picked. */
    const afterDrawing = () => {
      const next = toolAfterDrawing({ tool: toolRef.current, kept: keptRef.current, stay: stayRef.current });
      if (next !== toolRef.current) setTool(next);
    };

    /** Whether a drawing's tool has a popup (a note). */
    const hasPopup = (id: string): boolean => {
      const d = getState().drawings.find((x) => x.id === id);
      return !!d && !!getTool(d.tool)?.popup;
    };
    const onLeave = () => {
      if (popupsRef.current.hover(null)) sync();
      clearHover();
    };
    /** The table the pointer carries before it is placed is held in `measureRef` (a temporary drawing that is never stored). */
    const clearHover = () => {
      if (measureRef.current?.id === 'hover') {
        measureRef.current = null;
        sync();
      }
    };

    /** Where the picture's moving corner is: natural size (fit to half the pane) on a still press, else the ratio-kept (Shift: free) drag. */
    const imageEnd = (start: Pt, p: Pt, shift: boolean): Pt => {
      const picture = getPending();
      if (!picture) return p;
      if (Math.hypot(p.x - start.x, p.y - start.y) < DRAG_PX) {
        const s = chart.paneSize(0);
        return naturalEnd(start, fitToHalfPane(picture.w, picture.h, s.width, s.height));
      }
      return dragCorner(start, p, picture.w / picture.h, shift);
    };

    const point = (e: PointerEvent): Pt => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inPlot = (p: Pt) => {
      const s = chart.paneSize(0);
      return p.x >= 0 && p.y >= 0 && p.x < s.width && p.y < s.height;
    };
    /** A pane pixel clamped onto the pane (a freehand stroke runs on when the pointer leaves it). */
    const clampToPane = (p: Pt): Pt => {
      const s = chart.paneSize(0);
      return { x: Math.min(Math.max(p.x, 0), Math.max(s.width - 1, 0)), y: Math.min(Math.max(p.y, 0), Math.max(s.height - 1, 0)) };
    };
    const scroll = (on: boolean) => chart.applyOptions({ handleScroll: on, handleScale: on });
    const claim = (e: PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      if (isEditable(document.activeElement)) (document.activeElement as HTMLElement).blur();
      swallow = true;
      scroll(false);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer */
      }
    };
    const release = (e?: PointerEvent) => {
      swallow = false;
      scroll(true);
      if (e) {
        try {
          el.releasePointerCapture(e.pointerId);
        } catch {
          /* not captured */
        }
      }
    };
    /** Adds the finished drawing; its id, or null when none was stored here (a measure, a note still to be typed). */
    const finish = (placed: Anchor[], id: string): string | null => {
      let anchors = placed;
      const settle = getTool(id)?.settle;
      const prim = primRef.current;
      if (settle && prim) {
        const def = getTool(id);
        const pts = placed.map((a) => prim.toPoint(a, def));
        if (pts.every((q) => q)) {
          const mapped = settle(pts as Pt[], prim.viewFor({ tool: id, anchors: placed })).map((q, i) => prim.toAnchor(q, def) ?? placed[i] ?? null);
          if (mapped.some((a) => !a)) {
            // A point the tool added cannot be put on the chart: the drawing is not stored.
            draftRef.current = null;
            afterDrawing();
            sync();
            return null;
          }
          anchors = mapped as Anchor[];
        }
      }
      if (getTool(id)?.transient) {
        // A measure is shown, never stored: it stays until the next press, Escape or a rail pick.
        measureRef.current = { id: 'measure', tool: id, anchors };
        draftRef.current = null;
        setTool(CURSOR);
        return null;
      }
      draftEndedAt = performance.now();
      if (getTool(id)?.cells) {
        // A table is placed with empty cells and the first one is typed in at once.
        const created = withScope({ id: newDrawingId(), tool: id, anchors, cells: emptyCells(TABLE_DEFAULT_ROWS, TABLE_DEFAULT_COLS) }, newDrawingScope());
        setState(add(getState(), created), true);
        draftRef.current = null;
        measureRef.current = null;
        afterDrawing();
        selectNew(created.id);
        sync();
        openCell(created.id, 0, 0, true);
        return created.id;
      }
      if (id === IMAGE_TOOL) {
        // The pending picture is placed in the box; it stays pending for the next click while the tool stays picked.
        const picture = getPending();
        draftRef.current = null;
        measureRef.current = null;
        if (!picture) {
          afterDrawing();
          sync();
          return null;
        }
        const created = withScope({ id: newDrawingId(), tool: id, anchors, image: { ...picture } }, newDrawingScope());
        setState(add(getState(), created), true);
        afterDrawing();
        selectNew(created.id);
        sync();
        return created.id;
      }
      if (getTool(id)?.text) {
        // A text tool with several anchors (Callout) types its text now that all are placed; the drawing is added on commit.
        draftRef.current = null;
        afterDrawing();
        openEditor(null, id, anchors, '');
        return null;
      }
      const glyph = getTool(id)?.glyph ? armedGlyph(id) : '';
      const created = withScope({ id: newDrawingId(), tool: id, anchors, ...(glyph ? { glyph } : {}) }, newDrawingScope());
      setState(add(getState(), created), true);
      draftRef.current = null;
      afterDrawing();
      selectNew(created.id);
      sync();
      return created.id;
    };

    /** The user ends an open-ended draft: it is saved when it has enough points, else dropped (the tool stays picked). */
    const endOpen = (draft: Draft) => {
      const step = endDraft(draft, anchorRange(getTool(draft.tool)?.anchors ?? 2).min);
      draftEndedAt = performance.now();
      if (step.done) finish(step.done, draft.tool);
      else {
        draftRef.current = null;
        sync();
      }
    };
    endDraftRef.current = () => {
      const draft = draftRef.current;
      if (draft && draft.phase === 'waiting') endOpen(draft);
    };

    /** Lets go of the pointer and gives the chart its pan and zoom back. */
    const releasePointer = (pointerId: number) => {
      try {
        el.releasePointerCapture(pointerId);
      } catch {
        /* not captured */
      }
    };
    /** The chart's exit mode before a touch stroke changed it, to be put back at the next press. */
    let exitMode: TrackingModeExitMode | null = null;
    const hold = createHoldStroke({
      ready: () => useStore.getState().drawingHoldStroke && toolRef.current === CURSOR && !hiddenRef.current && hasDataRef.current,
      prim: () => primRef.current,
      paneSize: () => chart.paneSize(0),
      candles: () => chartStore.getState().candles,
      getState,
      setState,
      selection: () => selectedRef.current,
      select: (ids) => {
        selectedRef.current = ids;
        sync();
      },
      place: (id, anchors) => finish(anchors, id),
      freeze: (pointerId, byTouch) => {
        if (isEditable(document.activeElement)) (document.activeElement as HTMLElement).blur();
        scroll(false);
        if (byTouch) {
          // The chart's own long press is earlier than ours: it must let go of the crosshair when the finger lifts.
          exitMode = chart.options().trackingMode.exitMode;
          chart.applyOptions({ trackingMode: { exitMode: ON_TOUCH_END } });
        }
        el.style.cursor = 'crosshair';
        try {
          el.setPointerCapture(pointerId);
        } catch {
          /* synthetic pointer */
        }
      },
      thaw: (pointerId) => {
        scroll(true);
        el.style.cursor = baseCursor(toolRef.current, cursorKindRef.current);
        releasePointer(pointerId);
      },
    });
    holdRef.current = hold;
    /** A press that leaves the chart before it has become a stroke is no hold: its release would not be seen here. */
    const onOutside = (e: PointerEvent) => {
      if (hold.pending() && !el.contains(e.target as Node)) hold.cancel();
    };
    const onAnyDown = () => hold.endWindow();
    /* A finger's stroke must not scroll the page, and its long press must not open the menu. */
    const onTouchMove = (e: TouchEvent) => {
      if (hold.stroking() && e.cancelable) e.preventDefault();
    };
    const onContextMenu = (e: Event) => {
      if (!hold.stroking()) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (exitMode !== null) {
        chart.applyOptions({ trackingMode: { exitMode } });
        exitMode = null;
      }
      if (!e.isPrimary) {
        // A second finger belongs to the chart (pinch): a draft still being pressed is cancelled.
        hold.cancel();
        const draft = draftRef.current;
        if (draft?.phase === 'pressing') {
          draftRef.current = secondFinger(draft);
          release();
          sync();
        }
        if (measureDrag) {
          measureDrag = null;
          release();
        }
        return;
      }
      touch = e.pointerType === 'touch';
      const p = point(e);
      const prim = primRef.current;
      const shown = measureRef.current;
      if (shown) {
        // A press on the measure moves or reshapes it; anywhere else it is cleared and the press goes on as usual.
        const part = prim && toolRef.current === CURSOR && inPlot(p) ? prim.hitMeasure(p, touch ? TOUCH_HIT : MOUSE_HIT) : null;
        const from = part ? prim!.toAnchor(p) : null;
        const origPts = from ? shown.anchors.map((a) => prim!.toPoint(a, getTool(shown.tool))) : [];
        if (part && from && origPts.every((q) => q)) {
          claim(e);
          measureDrag = { part, start: p, from, orig: shown.anchors, origPts: origPts as Pt[], shown };
          return; // the pointerup releases
        }
        measureRef.current = null;
        sync();
      }
      if (!inPlot(p)) return;
      if (!prim) return;
      const toolId = toolRef.current;
      if (toolId === ERASER) {
        // A press on a drawing deletes it (one undo step); a press on empty chart is the chart's own.
        const hit = hiddenRef.current || !hasDataRef.current ? null : prim.hit(p, touch ? TOUCH_HIT : MOUSE_HIT);
        if (!hit) return;
        claim(e);
        setState(remove(getState(), hit.id), true);
        selectedRef.current = prune(selectedRef.current, getState().drawings);
        sync();
        return; // the pointerup releases
      }
      if (toolId !== CURSOR) {
        const def = getTool(toolId);
        const raw = prim.toAnchor(p, def);
        if (!def || !raw || !hasDataRef.current) return;
        if (def.glyph && !armedGlyph(toolId)) {
          // Nothing is picked yet (the tool was set without the picker): choose first.
          setPicker(toolId);
          return;
        }
        // The Image tool places nothing until a picture is chosen; its box follows the pointer pixel for pixel (no magnet).
        if (toolId === IMAGE_TOOL && !getPending()) return;
        const anchor = toolId === IMAGE_TOOL ? raw : snap(raw, def);
        claim(e);
        if (def.freehand) {
          draftRef.current = startFreehand(toolId, p, raw);
          sync();
          return; // the stroke follows the pointer until the pointerup
        }
        const draft = draftRef.current;
        if (draft) {
          if (isOpenEnded(def.anchors) && draft.phase === 'waiting') {
            const { min } = anchorRange(def.anchors);
            const first = prim.toPoint(draft.anchors[0], def);
            const hitOpts = touch ? TOUCH_HIT : MOUSE_HIT;
            const doubleTap = touch && draftTap !== null && e.timeStamp - draftTap.t <= DOUBLE_TAP_MS && Math.hypot(p.x - draftTap.p.x, p.y - draftTap.p.y) < DRAG_PX * 2;
            draftTap = touch ? { t: e.timeStamp, p } : null;
            if (doubleTap || (first && closesOnFirst(draft, p, first, hitOpts.handleRadius, min))) {
              draftTap = null;
              endOpen(draft);
              return; // the pointerup releases
            }
          }
          const step = pressDraft(draft, anchor, def.placed ?? def.anchors);
          if (step.done) finish(step.done, toolId);
          else {
            draftRef.current = step.draft;
            sync();
          }
          return; // the pointerup releases
        }
        if (def.text && def.anchors === 1) {
          draftRef.current = null;
          afterDrawing();
          openEditor(null, toolId, [anchor], '');
          return; // the pointerup releases
        }
        if (anchorRange(def.placed ?? def.anchors).max === 1) {
          finish([anchor], toolId);
          return; // the pointerup releases
        }
        draftRef.current = startDraft(toolId, anchor, p);
        sync();
        return;
      }
      const hit = prim.hit(p, touch ? TOUCH_HIT : MOUSE_HIT);
      const shift = e.shiftKey && !touch;
      if (!hit) {
        const press = emptyPress(e, { touch, mac: IS_MAC, ready: !hiddenRef.current && hasDataRef.current });
        if (press === 'box') {
          // Ctrl+press (Cmd on a Mac) on empty chart starts a selection box; the chart does not pan under it.
          claim(e);
          box = { start: p, cur: p };
          return; // the pointerup ends it
        }
        if (press === 'measure') {
          // Shift+press on empty chart draws a measure without picking the tool. As with a picked one, nothing stays selected.
          const def = getTool('measure');
          const anchor = prim.toAnchor(p, def);
          if (anchor) {
            claim(e);
            selectedRef.current = [];
            draftRef.current = { ...startDraft('measure', snap(anchor, def), p), gesture: true };
            sync();
            return; // the pointerup ends it
          }
        }
        idle = { p };
        hold.press({ pointerId: e.pointerId, p, touch, shift: e.shiftKey });
        return;
      }
      const st = getState();
      const d = st.drawings.find((x) => x.id === hit.id);
      const dt = getTool(d?.tool ?? '');
      const origPts = d?.anchors.map((a) => prim.toPoint(a, dt));
      if (!d || !origPts || origPts.some((q) => !q)) return;
      if (shift && hit.handle === null) {
        // Shift+click adds the drawing to the selection, or takes it out; nothing drags.
        selectedRef.current = toggle(selectedRef.current, d.id);
        claim(e);
        sync();
        return; // the pointerup releases
      }
      const inSelection = selectedRef.current.includes(d.id);
      const multi = inSelection && selectedRef.current.length > 1 && hit.handle === null;
      if (!multi) selectedRef.current = only(d.id);
      claim(e);
      const cloning = hit.handle === null && (e.ctrlKey || e.metaKey);
      /** The selection in paint order that the body drag acts on. */
      const members = st.drawings.filter((x) => selectedRef.current.includes(x.id));
      const collapseTo = multi ? d.id : null;
      const before = st.drawings;
      let moving = hit.handle === null ? members : [d];
      if (cloning) {
        // Ctrl/Cmd+drag: copies of the whole selection are made and the copies are dragged; the copies and their move are
        // one undo step (`before` is pre-copy). Copies of locked drawings stay where they are.
        const cloned = cloneMany(st, members.map((x) => x.id));
        const known = new Set(st.drawings.map((x) => x.id));
        const copies = cloned.drawings.filter((x) => !known.has(x.id));
        selectedRef.current = copies.map((x) => x.id);
        if (copies.length === members.length && members.some((x) => !isLocked(x))) {
          setState({ ...st, drawings: cloned.drawings }, false);
          moving = copies.filter((_, i) => !isLocked(members[i]));
        } else {
          setState(cloned, true);
          sync();
          return; // the pointerup releases
        }
      }
      const items: DragItem[] = [];
      for (const m of moving) {
        if (isLocked(m) && !cloning) continue;
        const mt = getTool(m.tool);
        const pts = m.anchors.map((a) => prim.toPoint(a, mt));
        if (pts.some((q) => !q) || !prim.shown(m)) continue;
        items.push(dragItem(m, pts as Pt[]));
      }
      if (items.length === 0) {
        // Only locked drawings: the press selects, nothing drags and the chart does not pan under it (the pointerup releases).
        if (collapseTo || hasPopup(d.id)) idle = { p, collapseTo: collapseTo ?? undefined, pin: hasPopup(d.id) ? d.id : undefined };
        sync();
        return;
      }
      dragRef.current = { handle: hit.handle, start: p, items, before, collapseTo };
      sync();
    };

    const onMove = (e: PointerEvent) => {
      const prim = primRef.current;
      if (!prim) return;
      if (!e.isPrimary) return;
      const p = point(e);
      if (hold.move(e.pointerId, p)) return;
      const draft = draftRef.current;
      if (draft) {
        const draftTool = getTool(draft.tool);
        if (draftTool?.freehand) {
          const q = clampToPane(p);
          const raw = prim.toAnchor(q, draftTool);
          if (raw) {
            draftRef.current = extendFreehand(draft, q, raw);
            sync();
          }
          return;
        }
        if (draft.tool === IMAGE_TOOL) {
          const end = prim.toAnchor(imageEnd(draft.start, p, e.shiftKey && !touch), draftTool);
          if (end) {
            draftRef.current = moveDraft(draft, end);
            sync();
          }
          return;
        }
        const raw = prim.toAnchor(p, draftTool);
        if (raw) {
          draftRef.current = moveDraft(draft, snap(raw, draftTool));
          sync();
        }
        return;
      }
      if (box) {
        box.cur = p;
        prim.setBox(Math.hypot(p.x - box.start.x, p.y - box.start.y) < DRAG_PX ? null : normalizeRect(box.start, p));
        return;
      }
      if (measureDrag) {
        const { part, start, from, orig, origPts, shown } = measureDrag;
        // Escape or a rail pick cleared it under the pointer.
        if (measureRef.current !== shown) return;
        const def = getTool(shown.tool);
        let anchors: Anchor[] | null = null;
        if (part === 'move') {
          const to = prim.toAnchor(p);
          if (to) anchors = moveMeasure(prim.viewFor(shown).times, orig, from, to);
        } else {
          const i = part === 'start' ? 0 : 1;
          const a = prim.toAnchor({ x: origPts[i].x + p.x - start.x, y: origPts[i].y + p.y - start.y }, def);
          if (a) anchors = moveMeasurePoint(orig, i, snap(a, def));
        }
        if (anchors) {
          measureDrag.shown = measureRef.current = { ...shown, anchors };
          sync();
        }
        return;
      }
      const drag = dragRef.current;
      if (drag) {
        const dx = p.x - drag.start.x;
        const dy = p.y - drag.start.y;
        const moves: Record<string, Anchor[]> = {};
        const first = drag.items[0];
        const firstTool = first && drag.handle !== null ? getTool(first.tool) : undefined;
        if (first && firstTool?.dragStyle && drag.handle !== null) {
          // A handle that changes the style (the glyph's size and angle) leaves its anchor where it was.
          const next = previewStyleDrag(getState(), firstTool, first, drag.handle, prim, { x: dx, y: dy }, e.shiftKey);
          if (next) setState(next, false);
          return;
        }
        for (const item of drag.items) {
          const def = getTool(item.tool);
          if (!def) continue;
          const dragged =
            drag.handle !== null && def.dragHandle
              ? def.dragHandle(item.origPts, drag.handle, handleTarget(def, drag, item, prim, dx, dy), dragMods(prim, item, e.shiftKey && !touch))
              : null;
          moves[item.id] = item.origAnchors.map((orig, i) => {
            if (dragged) {
              const a = prim.toAnchor(dragged[i], def);
              return a ?? orig;
            }
            if (drag.handle !== null && drag.handle !== i) return orig;
            const q = item.origPts[i];
            const a = prim.toAnchor({ x: q.x + dx, y: q.y + dy }, def);
            if (!a) return orig;
            const placed = drag.handle !== null ? snap(a, def) : a;
            if (def.timeOnly) return { time: placed.time, price: orig.price };
            return def.priceOnly ? { time: orig.time, price: placed.price } : placed;
          });
        }
        setState(previewMany(getState(), moves), false);
        return;
      }
      if (e.buttons === 0) {
        const placing = getTool(toolRef.current);
        if ((placing?.hoverPreview || placing?.glyph) && !hiddenRef.current && hasDataRef.current) {
          // A table, icon, emoji, sticker or position follows the pointer until it is placed.
          const raw = inPlot(p) ? prim.toAnchor(p, placing) : null;
          if (raw) {
            const anchor = snap(raw, placing);
            measureRef.current = placing.glyph ? hoverGlyph(placing, anchor) : { id: 'hover', tool: placing.id, anchors: [anchor] };
            sync();
          } else clearHover();
        }
        const onMeasure = toolRef.current === CURSOR && inPlot(p) && prim.hitMeasure(p) !== null;
        const over = !onMeasure && inPlot(p) && prim.hit(p);
        // A note's popup shows while the pointer is on the note (or its open popup).
        const hoverId = over && hasPopup(over.id) ? over.id : null;
        if (popupsRef.current.hover(hoverId)) sync();
        el.style.cursor = onMeasure ? 'move' : toolRef.current === ERASER && over ? ERASE_CURSOR : toolRef.current === CURSOR && over ? 'pointer' : baseCursor(toolRef.current, cursorKindRef.current);
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const held = hold.up(e.pointerId, point(e), e.type === 'pointercancel');
      if (held === 'stroke') {
        // A stroke is not a click on empty chart: the selection stays as the stroke left it.
        idle = null;
        return;
      }
      const draft = draftRef.current;
      if (draft && draft.phase === 'pressing' && getTool(draft.tool)?.freehand) {
        const prim = primRef.current;
        const def = getTool(draft.tool);
        const done = prim ? endFreehand(draft, (q) => prim.toAnchor(q, def), anchorRange(def!.anchors).max) : null;
        if (done) finish(done, draft.tool);
        else {
          draftRef.current = null;
          sync();
        }
        release(e);
        return;
      }
      if (draft && draft.phase === 'pressing' && draft.tool === IMAGE_TOOL) {
        const prim = primRef.current;
        const def = getTool(draft.tool);
        const end = prim && def ? prim.toAnchor(imageEnd(draft.start, point(e), e.shiftKey && !touch), def) : null;
        if (end) finish([draft.anchors[0], end], draft.tool);
        else {
          draftRef.current = null;
          sync();
        }
        release(e);
        return;
      }
      if (draft && draft.phase === 'pressing') {
        // A gesture's drag places whatever Draw by holding says, and a still release leaves nothing behind.
        const dragPlaces = draft.gesture || useStore.getState().drawingDragToPlace;
        const step = releaseDraft(draft, point(e), getTool(draft.tool)?.placed ?? getTool(draft.tool)?.anchors ?? 2, dragPlaces);
        if (step.done) finish(step.done, draft.tool);
        else {
          draftRef.current = draft.gesture ? null : step.draft;
          sync();
        }
        release(e);
        return;
      }
      if (box) {
        const b = box;
        box = null;
        const prim = primRef.current;
        prim?.setBox(null);
        release(e);
        const p = point(e);
        if (Math.hypot(p.x - b.start.x, p.y - b.start.y) < DRAG_PX) selectedRef.current = [];
        else if (prim) selectedRef.current = addAll(selectedRef.current, prim.idsInBox(normalizeRect(b.start, p)));
        sync();
        return;
      }
      if (measureDrag) {
        measureDrag = null;
        release(e);
        return;
      }
      if (dragRef.current) {
        const drag = dragRef.current;
        dragRef.current = null;
        setState(commit(getState(), drag.before), true);
        release(e);
        const p = point(e);
        const still = Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < DRAG_PX;
        if (still && drag.collapseTo) {
          selectedRef.current = only(drag.collapseTo);
          sync();
        }
        const lead = drag.items[0].id;
        if (still && hasPopup(lead)) {
          popupsRef.current.toggle(lead);
          sync();
        }
        if (touch && still) {
          const prev = lastTap;
          lastTap = { id: lead, t: e.timeStamp, p };
          const note = getState().drawings.find((x) => x.id === lead);
          if (note && (TEXT_TOOLS.has(note.tool) || CELL_TOOLS.has(note.tool)) && prev && prev.id === lead && e.timeStamp - prev.t <= DOUBLE_TAP_MS && Math.hypot(p.x - prev.p.x, p.y - prev.p.y) < DRAG_PX * 2) {
            lastTap = null;
            if (CELL_TOOLS.has(note.tool)) {
              const cell = primRef.current && cellUnder(primRef.current, note, p, true);
              if (cell) openCell(note.id, cell.row, cell.col);
            } else openEditor(note.id, note.tool, note.anchors, note.text ?? '', note.style);
          }
        } else lastTap = null;
        return;
      }
      if (idle) {
        const p = point(e);
        if (Math.hypot(p.x - idle.p.x, p.y - idle.p.y) < DRAG_PX) {
          if (idle.pin) {
            popupsRef.current.toggle(idle.pin);
            if (idle.collapseTo) selectedRef.current = only(idle.collapseTo);
            sync();
          } else if (idle.collapseTo) {
            selectedRef.current = only(idle.collapseTo);
            sync();
          } else if (selectedRef.current.length > 0) {
            selectedRef.current = [];
            sync();
          }
        }
        idle = null;
      }
      if (swallow) release(e);
    };

    const onDblClick = (e: MouseEvent) => {
      const prim = primRef.current;
      const draft = draftRef.current;
      if (draft && !getTool(draft.tool)?.freehand && isOpenEnded(getTool(draft.tool)?.anchors ?? 2)) {
        // A double-click ends an open-ended draft; its second press added a point on the first, which the end drops.
        e.stopPropagation();
        e.preventDefault();
        if (draft.phase === 'waiting') endOpen(draft);
        return;
      }
      if (performance.now() - draftEndedAt < DRAFT_END_GRACE_MS) return;
      if (!prim || toolRef.current !== CURSOR || hiddenRef.current) return;
      const r = el.getBoundingClientRect();
      const p = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (!inPlot(p)) return;
      if (prim.hitMeasure(p) !== null) {
        // The measure has no settings, and a drawing under it is not opened through it.
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      const hit = prim.hit(p);
      const d = hit && getState().drawings.find((x) => x.id === hit.id);
      if (!d) return;
      e.stopPropagation();
      e.preventDefault();
      // A note is edited in place; Shift+double-click opens its settings instead.
      const cell = CELL_TOOLS.has(d.tool) && !e.shiftKey ? cellUnder(prim, d, p, true) : null;
      if (cell) openCell(d.id, cell.row, cell.col);
      else if (TEXT_TOOLS.has(d.tool) && !e.shiftKey) openEditor(d.id, d.tool, d.anchors, d.text ?? '', d.style);
      else openSettings(d.id);
    };

    const eat = (e: Event) => {
      if (swallow) e.stopPropagation();
    };

    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointermove', onMove, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('pointercancel', onUp, true);
    el.addEventListener('dblclick', onDblClick, true);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('mousedown', eat, true);
    el.addEventListener('touchstart', eat, true);
    el.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    el.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('pointerdown', onAnyDown, true);
    window.addEventListener('pointermove', onOutside, true);
    window.addEventListener('pointerup', onOutside, true);
    window.addEventListener('pointercancel', onOutside, true);
    return () => {
      hold.reset();
      holdRef.current = null;
      el.removeEventListener('touchmove', onTouchMove, true);
      el.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('pointerdown', onAnyDown, true);
      window.removeEventListener('pointermove', onOutside, true);
      window.removeEventListener('pointerup', onOutside, true);
      window.removeEventListener('pointercancel', onOutside, true);
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onMove, true);
      el.removeEventListener('pointerup', onUp, true);
      el.removeEventListener('pointercancel', onUp, true);
      el.removeEventListener('dblclick', onDblClick, true);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('mousedown', eat, true);
      el.removeEventListener('touchstart', eat, true);
      el.style.cursor = '';
    };
  }, [chart, chartStore, containerRef, getState, setState, setTool, sync, openEditor, openCell, openSettings, selectNew, newDrawingScope]);

  /* A new mode or cursor kind shows at once, without waiting for the pointer to move. */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.style.cursor = baseCursor(tool, cursorKind);
    // A freehand tool takes the finger: the browser must not start a pan (and cancel the stroke) when it moves.
    el.style.touchAction = getTool(tool)?.freehand ? 'none' : '';
  }, [tool, cursorKind, containerRef, chart]);

  /* Another chart changed a source this chart has open: show it, keeping this chart's own undo history. */
  useEffect(
    () =>
      drawingsStorage().subscribe((changed) => {
        const st = statesRef.current.get(changed);
        const list = drawingsStorage().get(changed);
        if (!st || st.drawings === list) return;
        statesRef.current.set(changed, { ...st, drawings: list });
        if (changed !== keyRef.current) return;
        selectedRef.current = prune(selectedRef.current, list);
        setDrawingCount(shownIn(list, hereRef.current).length);
        sync();
      }),
    [sync],
  );

  /* Keyboard: only the active chart's panel acts on it. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpenRef.current) return;
      if (active && !isEditable(e.target) && holdRef.current?.key(e)) return;
      const action = drawingKeyAction(e, {
        active,
        editable: isEditable(e.target),
        dragging: dragRef.current != null,
        hasSelection: selectedRef.current.length > 0,
        drafting: draftRef.current != null && !getTool(draftRef.current.tool)?.freehand && isOpenEnded(getTool(draftRef.current.tool)?.anchors ?? 2),
      });
      if (!action) return;
      if (action.startsWith('tool:')) {
        e.preventDefault(); // Alt+letter is a browser menu access key in some browsers
        const toolId = action.slice('tool:'.length);
        const entry = allEntries().find((x) => x.toolId === toolId);
        if (entry) pickEntry(entry);
        return;
      }
      if (action === 'search-tools') {
        if (document.querySelector('.modal-overlay')) return; // not behind an open dialog
        e.preventDefault(); // else the key is typed into the field it focuses
        setSearchRequest((n) => n + 1);
        return;
      }
      if (action === 'escape') {
        if (draftRef.current || toolRef.current !== CURSOR || measureRef.current) {
          measureRef.current = null;
          setTool(CURSOR);
          e.preventDefault();
        }
        return;
      }
      if (action === 'end-draft') {
        e.preventDefault();
        endDraftRef.current();
        return;
      }
      if (action === 'undo-point') {
        e.preventDefault();
        if (draftRef.current) {
          draftRef.current = undoPoint(draftRef.current);
          sync();
        }
        return;
      }
      if (action === 'undo' || action === 'redo') {
        e.preventDefault();
        if (action === 'redo') actionsRef.current.redo();
        else actionsRef.current.undo();
        return;
      }
      if (action === 'copy') {
        e.preventDefault();
        actionsRef.current.copy();
        return;
      }
      if (action === 'paste') {
        // With the Image tool picked the system paste event decides: a picture is taken, else the drawing clipboard is pasted.
        if (toolRef.current === IMAGE_TOOL) return;
        if (actionsRef.current.paste()) e.preventDefault();
        return;
      }
      e.preventDefault();
      setState(removeMany(getState(), selectedRef.current), true);
      selectedRef.current = [];
      sync();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, getState, setState, setTool, sync, settingsOpenRef, pickEntry]);

  /* The Image tool takes a picture pasted from the system clipboard; with none in it the drawing clipboard is pasted as always. */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!active || settingsOpenRef.current || isEditable(e.target) || toolRef.current !== IMAGE_TOOL) return;
      const file = pictureFrom(e.clipboardData);
      if (file) {
        e.preventDefault();
        void adoptPicture(file);
      } else if (actionsRef.current.paste()) e.preventDefault();
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [active, adoptPicture, settingsOpenRef]);

  /* ... and a file dropped on the chart. */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onOver = (e: DragEvent) => {
      if (toolRef.current === IMAGE_TOOL && dragHasFiles(e.dataTransfer)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const file = toolRef.current === IMAGE_TOOL ? droppedFile(e.dataTransfer) : null;
      if (!file) return;
      e.preventDefault();
      void adoptPicture(file);
    };
    el.addEventListener('dragover', onOver);
    el.addEventListener('drop', onDrop);
    return () => {
      el.removeEventListener('dragover', onOver);
      el.removeEventListener('drop', onDrop);
    };
  }, [containerRef, adoptPicture, chart]);

  return {
    tool,
    setTool,
    imagesAvailable,
    pickTool,
    pickEntry,
    keepEntry,
    searchRequest,
    cursorKind,
    editor,
    hasData,
    magnet,
    hidden,
    magnetStrength,
    lockAll,
    stayMode,
    toggleMagnet: () => useStore.getState().setDrawingMagnet(!magnet),
    /** Off, or on with a strength (which is remembered). */
    setMagnetMode: (m: 'off' | 'weak' | 'strong') => {
      const st = useStore.getState();
      if (m === 'off') st.setDrawingMagnet(false);
      else {
        st.setDrawingMagnetStrength(m);
        st.setDrawingMagnet(true);
      }
    },
    toggleLockAll: () => useStore.getState().setDrawingsLocked(!lockAll),
    toggleStayMode: () => useStore.getState().setDrawingStayMode(!stayMode),
    dragToPlace,
    toggleDragToPlace: () => useStore.getState().setDrawingDragToPlace(!dragToPlace),
    holdStroke,
    toggleHoldStroke: () => useStore.getState().setDrawingHoldStroke(!holdStroke),
    toolbarAfter,
    toggleToolbarAfter: () => useStore.getState().setDrawingToolbarAfter(!toolbarAfter),
    /** Where new drawings show. */
    newScope,
    setNewScope: (k: ScopeKind) => useStore.getState().setDrawingNewScope(k),
    deleteAll,
    /** Lock, rename, order, clone, copy and paste, and the lookup behind the right-click menu. */
    actions,
    drawingCount,
    /** The floating toolbar's model (null when it is hidden) and its quick style edit. */
    toolbar: toolbar.model,
    toolbarEdits: toolbar.edits,
    toolbarOffset: toolbar.offset,
    setToolbarOffset: toolbar.setOffset,
    /** The open settings dialog's model, or null. */
    settings,
    /** The glyph tool whose picker is open, or null; the chosen item arms the tool. */
    picker,
    choosePick,
    closePicker,
    /** Opens the settings dialog of a drawing (a no-op for one without settings). */
    openSettings,
  };
}
