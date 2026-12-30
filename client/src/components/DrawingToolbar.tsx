import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Pt } from '../lib/drawingGeometry';
import { LINE_STYLES } from '../lib/drawingStyle';
import { moveSpot, placeToolbar, TOOLBAR_GAP, TOOLBAR_MARGIN, type ToolbarSpot } from '../lib/toolbarPlacement';
import { useStore } from '../state/store';
import { toolbarMoreItems } from './chart/toolbarMoreItems';
import type { ToolbarEdits, ToolbarModel } from './chart/useDrawingToolbar';
import type { DrawingActions } from './chart/useDrawingActions';
import { GearIcon, GripIcon, LockIcon, MoreIcon, TemplateIcon, TrashIcon, UnlockIcon } from './DrawingIcons';
import { DrawingSwatches } from './DrawingSwatches';
import { DrawingToolbarMore } from './DrawingToolbarMore';
import { DrawingWidthField } from './DrawingWidthField';

type Popover = 'lineStyle' | 'template' | 'more';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * The toolbar that floats over the one selected drawing: a grip to move it, recent colours, width, line style, lock,
 * the style template, settings, a "More" menu and delete. It sits in the chart area beside the chart container and
 * stops its pointer events, so a press on it never draws, drags, deselects or pans.
 */
export function DrawingToolbar({
  model,
  actions,
  edits,
  offset,
  onOffset,
}: {
  model: ToolbarModel;
  actions: DrawingActions;
  edits: ToolbarEdits;
  /** How far the user has dragged the toolbar from its spot beside the drawing. */
  offset: Pt;
  onOffset(offset: Pt): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<Popover, HTMLButtonElement>());
  const [open, setOpen] = useState<Popover | null>(null);
  const [spot, setSpot] = useState<ToolbarSpot | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [pop, setPop] = useState<{ left: number; top: number } | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  /** The grip drag in progress: where the pointer and the offset were at its start. */
  const gripRef = useRef<{ pointer: number; from: Pt; offset: Pt } | null>(null);
  const { id, pickers, values } = model;
  const hasDefault = useStore((s) => Object.prototype.hasOwnProperty.call(s.drawingDefaults, model.tool));
  const shown = spot && moveSpot(spot, offset, size, model.area);

  /* A different drawing starts with everything closed. */
  useEffect(() => {
    setOpen(null);
  }, [id]);

  /* Placed from its measured size, so it wraps or shrinks with the chart. */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = placeToolbar(model.box, { width: el.offsetWidth, height: el.offsetHeight }, model.area, TOOLBAR_MARGIN, TOOLBAR_GAP, model.buttons);
    setSpot((cur) => (cur && cur.left === next.left && cur.top === next.top && cur.side === next.side ? cur : next));
    setSize((cur) => (cur.width === el.offsetWidth && cur.height === el.offsetHeight ? cur : { width: el.offsetWidth, height: el.offsetHeight }));
  });

  /* A popover stays inside the window. */
  useLayoutEffect(() => {
    const p = popRef.current;
    const b = open && buttons.current.get(open);
    if (!p || !b) return setPop(null);
    const r = b.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const left = Math.max(4, Math.min(r.left, window.innerWidth - w - 4));
    const below = r.bottom + 4;
    const top = below + h + 4 > window.innerHeight ? Math.max(4, r.top - h - 4) : below;
    setPop({ left, top });
  }, [open, spot, offset]);

  const close = (focus: boolean) => {
    const was = open;
    setOpen(null);
    if (focus && was) buttons.current.get(was)?.focus();
  };

  /* An outside press closes the open popover. */
  useEffect(() => {
    if (!open) return;
    const onDown = (ev: PointerEvent) => {
      if (!(ev.target instanceof Node) || !ref.current?.contains(ev.target)) setOpen(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && open) {
      ev.preventDefault();
      ev.stopPropagation();
      close(true);
    }
  };

  const stop = (ev: { stopPropagation(): void }) => ev.stopPropagation();
  const btn = (key: Popover, label: string, content: ReactNode) => (
    <button
      type="button"
      className="dt-btn"
      ref={(el) => {
        if (el) buttons.current.set(key, el);
        else buttons.current.delete(key);
      }}
      aria-label={label}
      title={label}
      aria-haspopup="true"
      aria-expanded={open === key}
      onClick={() => setOpen(open === key ? null : key)}
    >
      {content}
    </button>
  );
  const plain = (label: string, content: ReactNode, onClick: () => void, pressed?: boolean) => (
    <button type="button" className="dt-btn" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      {content}
    </button>
  );

  const colorField = pickers.color;
  const widthField = pickers.width;
  const styleField = pickers.lineStyle;
  const info = actions.infoFor(id);
  const sep = <span className="dt-sep" aria-hidden="true" />;

  const onGripDown = (ev: ReactPointerEvent<HTMLSpanElement>) => {
    if (ev.button !== 0 || !shown) return;
    ev.preventDefault();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    gripRef.current = { pointer: ev.pointerId, from: { x: ev.clientX, y: ev.clientY }, offset: shown.offset };
  };
  const onGripMove = (ev: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = gripRef.current;
    if (!drag || drag.pointer !== ev.pointerId || !spot) return;
    const to = { x: drag.offset.x + ev.clientX - drag.from.x, y: drag.offset.y + ev.clientY - drag.from.y };
    onOffset(moveSpot(spot, to, size, model.area).offset);
  };
  const onGripUp = () => {
    gripRef.current = null;
  };

  let popover: ReactNode = null;
  if (open === 'lineStyle' && styleField) {
    popover = (
      <div role="menu" aria-label={styleField.label} className="dt-list">
        {LINE_STYLES.map((s) => (
          <button key={s} type="button" role="menuitemradio" aria-checked={values[styleField.key] === s} onClick={() => edits.setStyleField(id, styleField.key, s)}>
            <span className="dt-line" style={{ borderTopStyle: s }} /> {cap(s)}
          </button>
        ))}
      </div>
    );
  } else if (open === 'template') {
    const item = (label: string, run: () => void, disabled?: boolean) => (
      <button
        type="button"
       
        role="menuitem"
        disabled={disabled}
        onClick={() => {
          close(true);
          run();
        }}
      >
        {label}
      </button>
    );
    popover = (
      <div role="menu" aria-label="Style template" className="dt-list">
        {item('Save as default', () => edits.saveDefault(id))}
        {item('Apply default', () => edits.applyDefault(id), !hasDefault)}
      </div>
    );
  } else if (open === 'more' && info) {
    const showOn = { kind: model.kind, values: model.visibility, apply: (next: Record<string, boolean>) => edits.setStyleFields(id, next) };
    popover = <DrawingToolbarMore title={info.title} entries={toolbarMoreItems(id, actions, showOn, model.scope)} onPick={() => close(false)} />;
  }

  return (
    <div
      ref={ref}
      className="drawing-toolbar"
      role="toolbar"
      aria-label={`${model.title} tools`}
      style={shown ? { left: shown.left, top: shown.top } : { visibility: 'hidden' }}
      data-side={spot?.side}
      onPointerDown={stop}
      onMouseDown={stop}
      onTouchStart={stop}
      onClick={stop}
      onDoubleClick={stop}
      onContextMenu={stop}
      onWheel={stop}
      onKeyDown={onKeyDown}
    >
      <span
        className="dt-grip"
        role="img"
        aria-label="Move toolbar"
        title="Move toolbar"
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
      >
        <GripIcon />
      </span>
      {colorField && <DrawingSwatches label={colorField.label} value={values[colorField.key]} onPick={(c) => edits.setStyleField(id, colorField.key, c)} />}
      {widthField && (
        <>
          {sep}
          <DrawingWidthField key={`${id}:${widthField.key}`} field={widthField} value={Number(values[widthField.key])} onCommit={(w) => edits.setStyleField(id, widthField.key, w)} />
        </>
      )}
      {styleField && (
        <>
          {sep}
          {btn('lineStyle', styleField.label, <span className="dt-line" style={{ borderTopStyle: String(values[styleField.key]) as 'solid' }} />)}
        </>
      )}
      {sep}
      {plain('Lock', model.locked ? <LockIcon /> : <UnlockIcon />, () => actions.toggleLock([id]), model.locked)}
      {model.hasStyle && btn('template', 'Style template', <TemplateIcon />)}
      {model.hasSettings && plain('Settings', <GearIcon />, () => actions.edit(id))}
      {btn('more', 'More', <MoreIcon />)}
      {plain('Delete', <TrashIcon />, () => actions.remove([id]))}
      {open && (
        <div ref={popRef} className="dt-popover" style={pop ? { left: pop.left, top: pop.top } : { visibility: 'hidden' }}>
          {popover}
        </div>
      )}
    </div>
  );
}
