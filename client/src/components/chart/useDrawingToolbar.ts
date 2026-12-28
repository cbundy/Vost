import { useCallback, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import type { Rect } from '../../lib/drawingSelection';
import { CURSOR } from '../../lib/drawingRail';
import { setStyle, type Drawing, type DrawingsState } from '../../lib/drawings';
import { pickValid, VISIBILITY_FIELDS, type TimeframeKind } from '../../lib/drawingStyle';
import type { Pt } from '../../lib/drawingGeometry';
import { useStore } from '../../state/store';
import { pickerFields, withStyleValue, type Pickers } from '../../lib/toolbarPickers';
import type { DrawingPrimitive } from './drawingPrimitive';
import { getTool } from './tools';

/** What the floating toolbar shows for the one selected drawing. Boxes are in chart-area (`.chart-main`) pixels. */
export type ToolbarModel = {
  id: string;
  tool: string;
  title: string;
  locked: boolean;
  hasSettings: boolean;
  box: Rect;
  area: { width: number; height: number };
  /** The chart's own buttons (top right), which the toolbar is placed clear of. */
  buttons: Rect | null;
  pickers: Pickers;
  /** The effective value of each picker's field. */
  values: Record<string, unknown>;
  /** The tool declares settings, so it has a style that can be saved as its default. */
  hasStyle: boolean;
  /** The kind of the chart's timeframe, and the drawing's visibility switches. */
  kind: TimeframeKind | null;
  visibility: Record<string, unknown>;
};

/** What the toolbar changes on a drawing. */
export type ToolbarEdits = {
  setStyleField(id: string, key: string, value: unknown): void;
  /** Writes several style keys as one undo step. */
  setStyleFields(id: string, partial: Record<string, unknown>): void;
  /** Stores the drawing's style as its tool's default. */
  saveDefault(id: string): void;
  /** Applies the tool's saved default to the drawing, as one undo step. */
  applyDefault(id: string): void;
};

type Deps = {
  getState(): DrawingsState;
  setState(next: DrawingsState, persist: boolean): void;
  selectedRef: MutableRefObject<string[]>;
  primRef: MutableRefObject<DrawingPrimitive | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  hiddenRef: MutableRefObject<boolean>;
  toolRef: MutableRefObject<string>;
  /** A drag is in progress. */
  isDragging(): boolean;
  /** The settings dialog or the note or table editor is open. */
  isEditing(): boolean;
};

/**
 * Keeps the floating toolbar's model current: `refresh` is called when the drawings or the selection change, and the
 * primitive calls it (once per frame) on every chart repaint, so the toolbar follows a pan, a zoom, a price-scale drag
 * and a resize. The model changes only when something it shows changed.
 */
export function useDrawingToolbar({ getState, setState, selectedRef, primRef, containerRef, hiddenRef, toolRef, isDragging, isEditing }: Deps) {
  const [model, setModel] = useState<ToolbarModel | null>(null);
  const lastRef = useRef('');
  /** How far the user dragged the toolbar from its spot: kept while the chart lives, whatever is selected. */
  const [offset, setOffset] = useState<Pt>({ x: 0, y: 0 });
  const depsRef = useRef({ isDragging, isEditing });
  depsRef.current = { isDragging, isEditing };

  const refresh = useCallback(() => {
    const next = compute();
    const json = JSON.stringify(next);
    if (json === lastRef.current) return;
    lastRef.current = json;
    setModel(next);

    function compute(): ToolbarModel | null {
      const prim = primRef.current;
      const el = containerRef.current;
      const sel = selectedRef.current;
      if (!prim || !el || sel.length !== 1 || hiddenRef.current || toolRef.current !== CURSOR) return null;
      if (depsRef.current.isDragging() || depsRef.current.isEditing()) return null;
      const d = getState().drawings.find((x) => x.id === sel[0]);
      const tool = d && getTool(d.tool);
      if (!d || !tool) return null;
      const local = prim.boxOf(d);
      const area = el.parentElement;
      if (!local || !area) return null;
      const dx = el.offsetLeft;
      const dy = el.offsetTop;
      const pickers = pickerFields(tool.settings);
      const style = prim.styleValues(d);
      const own = area.querySelector<HTMLElement>(':scope > .chart-toolbar');
      const values: Record<string, unknown> = {};
      for (const f of Object.values(pickers)) values[f.key] = style[f.key];
      return {
        id: d.id,
        tool: d.tool,
        title: d.name ?? tool.label,
        locked: d.locked === true,
        hasSettings: !!tool.settings || !!tool.text,
        box: { left: local.left + dx, right: local.right + dx, top: local.top + dy, bottom: local.bottom + dy },
        area: { width: area.clientWidth, height: area.clientHeight },
        buttons: own ? { left: own.offsetLeft, right: own.offsetLeft + own.offsetWidth, top: own.offsetTop, bottom: own.offsetTop + own.offsetHeight } : null,
        pickers,
        values,
        hasStyle: !!tool.settings,
        kind: prim.timeframeKind(),
        visibility: Object.fromEntries(VISIBILITY_FIELDS.map((f) => [f.key, style[f.key]])),
      };
    }
  }, [getState, selectedRef, primRef, containerRef, hiddenRef, toolRef]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  /** Re-places on the primitive's repaints, at most once per frame. */
  const follow = useCallback((prim: DrawingPrimitive | null): (() => void) => {
    if (!prim) return () => {};
    let frame = 0;
    prim.onViewsUpdated = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        refreshRef.current();
      });
    };
    return () => {
      if (frame) cancelAnimationFrame(frame);
      prim.onViewsUpdated = null;
    };
  }, []);

  /** Replaces a drawing's style: one undo step, and a no-op when it is unchanged. */
  const writeStyle = useCallback(
    (id: string, next: (d: Drawing) => Record<string, unknown> | undefined) => {
      const st = getState();
      const d = st.drawings.find((x) => x.id === id);
      if (!d) return;
      const state = setStyle(st, id, next(d));
      if (state !== st) setState(state, true);
    },
    [getState, setState],
  );

  const edits = useMemo<ToolbarEdits>(
    () => ({
      setStyleField: (id, key, value) => writeStyle(id, (d) => withStyleValue(d.style, key, value)),
      setStyleFields: (id, partial) => writeStyle(id, (d) => ({ ...d.style, ...partial })),
      saveDefault: (id) => {
        const d = getState().drawings.find((x) => x.id === id);
        const fields = d && getTool(d.tool)?.settings;
        const prim = primRef.current;
        if (!d || !fields || !prim) return;
        useStore.getState().setDrawingDefault(d.tool, pickValid(fields, prim.styleValues(d)));
      },
      applyDefault: (id) =>
        writeStyle(id, (d) => {
          const defaults = useStore.getState().drawingDefaults;
          if (!Object.prototype.hasOwnProperty.call(defaults, d.tool)) return d.style;
          // The tool's own keys come from the default; visibility switches and unknown keys stay.
          const next = { ...d.style };
          for (const f of getTool(d.tool)?.settings ?? []) delete next[f.key];
          return { ...next, ...defaults[d.tool] };
        }),
    }),
    [writeStyle, getState, primRef],
  );

  return { model, refresh, follow, edits, offset, setOffset };
}
