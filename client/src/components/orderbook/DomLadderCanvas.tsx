/**
 * The ladder's canvas: it repaints at most once a frame when the model changes, scrolls with the wheel or a drag, and
 * reports the hovered row. It never follows the price by itself.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { inspectRow, type DomModel, type Inspection } from '../../lib/domLadder';
import { DOM_THEMES, type DomSettings } from '../../lib/domSettings';
import { chartTheme, downColor, onThemeChange, theme, themeFont, upColor } from '../../lib/theme';
import { DomInspector } from './DomInspector';
import { endGesture, layoutMarkers, markerAt, moveGesture, startGesture, type Gesture, type LadderGeometry, type LaidMarker, type Point } from './ladderOrders';
import { paintLadder, rowAt, rowTop, ROW_HEIGHT } from './ladderPaint';
import { useLadderTrading } from './useLadderTrading';

export function ladderColors(id: DomSettings['theme']): readonly [string, string] {
  return DOM_THEMES.find((t) => t.id === id)?.colors ?? [upColor(), downColor()];
}

/** The session volume of the header. */
export interface LadderTotals {
  buy: number;
  sell: number;
}

export interface DomLadderHandle {
  /** Brings the last price back to the middle. */
  recentre(): void;
}

interface Hover {
  inspection: Inspection;
  top: number;
  height: number;
}

/** A marker shown on the row it is dragged to, or waiting there for its move to be answered. */
interface Moved {
  key: string;
  row: number;
}

export const DomLadderCanvas = forwardRef<
  DomLadderHandle,
  { provider: string; symbol: string; model: DomModel; step: number; settings: DomSettings; onTotals: (totals: LadderTotals) => void }
>(function DomLadderCanvas({ provider, symbol, model, step, settings, onTotals }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** The price in the middle of the ladder, set once when the first one is known. */
  const center = useRef<number | null>(null);
  const pointerY = useRef<number | null>(null);
  const pointerX = useRef(0);
  /** The markers as last painted, which is what a press can hit, and the ladder's last trade with them. */
  const laid = useRef<LaidMarker[]>([]);
  const lastPrice = useRef<number | null>(null);
  const [moved, setMoved] = useState<Moved | null>(null);
  const trading = useLadderTrading({ provider, symbol }, step);
  const frame = useRef<number | null>(null);
  const props = useRef({ model, step, settings, onTotals, trading, moved });
  props.current = { model, step, settings, onTotals, trading, moved };
  const [hover, setHover] = useState<Hover | null>(null);
  const shown = useRef('');

  const paint = useCallback(() => {
    frame.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { model, step, settings, onTotals, trading, moved } = props.current;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return; // hidden: the resize observer paints when it shows again
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    center.current ??= model.focusPrice();
    if (center.current === null) return;
    const middle = Math.round(center.current / step);
    const view = model.view(step, Date.now());
    const row = pointerY.current === null ? null : rowAt(pointerY.current, middle, height);
    const [up, down] = ladderColors(settings.theme);
    const font = themeFont().ui;
    ctx.font = `600 10px ${font}`;
    const markers = trading.markers.map((m) => (m.key === moved?.key ? { ...m, row: moved.row } : m));
    laid.current = layoutMarkers(markers, middle, width, height, (text) => ctx.measureText(text).width, trading.canTrade);
    lastPrice.current = view.lastPrice;
    const over = pointerY.current === null ? null : markerAt(laid.current, pointerX.current, pointerY.current);
    canvas.style.cursor = over ? (over.part === 'cancel' ? 'pointer' : over.marker.order && trading.rules().canDrag ? 'ns-resize' : 'default') : trading.armed ? 'pointer' : '';
    paintLadder(ctx, {
      view,
      step,
      center: middle,
      hover: row,
      armed: trading.armed && !over && row !== null ? { x: pointerX.current } : null,
      markers: laid.current,
      width,
      height,
      settings,
      up,
      down,
      ink: theme.text,
      muted: theme.muted,
      ground: chartTheme.background,
      grid: theme.border,
      font,
    });
    canvas.dataset.center = String(middle);
    canvas.dataset.markers = JSON.stringify(laid.current.map((l) => ({ key: l.marker.key, row: l.marker.row, x: l.x, y: l.y, width: l.width, height: l.height })));
    onTotals({ buy: view.buy, sell: view.sell });
    const next: Hover | null = row === null ? null : { inspection: inspectRow(view, row), top: rowTop(row, middle, height), height };
    const signature = JSON.stringify(next);
    if (signature !== shown.current) {
      shown.current = signature;
      setHover(next);
    }
  }, []);

  const invalidate = useCallback(() => {
    frame.current ??= requestAnimationFrame(paint);
  }, [paint]);

  useImperativeHandle(
    ref,
    () => ({
      recentre() {
        center.current = props.current.model.focusPrice();
        invalidate();
      },
    }),
    [invalidate],
  );

  useEffect(invalidate, [invalidate, step, settings, trading.markers, trading.armed, trading.canTrade, moved]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const stopModel = model.subscribe(invalidate);
    const stopTheme = onThemeChange(invalidate);
    const resize = new ResizeObserver(invalidate);
    resize.observe(canvas);
    // Prints age out of their window even when nothing trades.
    const aging = setInterval(invalidate, 1000);
    void document.fonts.ready.then(invalidate);
    invalidate();
    return () => {
      stopModel();
      stopTheme();
      resize.disconnect();
      clearInterval(aging);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [model, invalidate]);

  /** Moves the ladder by whole rows; positive goes to higher prices. */
  const scroll = useCallback(
    (rows: number) => {
      if (center.current === null || rows === 0) return;
      const { step } = props.current;
      center.current = (Math.round(center.current / step) + rows) * step;
      invalidate();
    },
    [invalidate],
  );

  useEffect(() => {
    const canvas = canvasRef.current!;
    let rest = 0;
    // Not a React handler: it must not be passive, or the panel would scroll too.
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      rest += ev.deltaMode === WheelEvent.DOM_DELTA_LINE ? ev.deltaY * ROW_HEIGHT : ev.deltaY;
      const rows = Math.trunc(rest / ROW_HEIGHT);
      rest -= rows * ROW_HEIGHT;
      scroll(-rows);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scroll]);

  const drag = useRef<{ y: number } | null>(null);
  /** The press that may become an order, or has hold of a marker. */
  const gesture = useRef<{ id: number; now: Gesture } | null>(null);
  const point = (at: Point | null) => {
    pointerY.current = at?.y ?? null;
    if (at) pointerX.current = at.x;
    invalidate();
  };

  const geometry = (): LadderGeometry | null => {
    const canvas = canvasRef.current;
    if (!canvas || center.current === null) return null;
    const { step } = props.current;
    return { width: canvas.clientWidth, height: canvas.clientHeight, center: Math.round(center.current / step), step, lastPrice: lastPrice.current, markers: laid.current };
  };

  const onEscape = useRef((ev: globalThis.KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    release();
    setMoved(null);
  }).current;
  /** Forgets the press, with nothing sent. */
  const release = () => {
    gesture.current = null;
    window.removeEventListener('keydown', onEscape, true);
  };
  useEffect(() => () => window.removeEventListener('keydown', onEscape, true), [onEscape]);

  const onPointerDown = (ev: PointerEvent<HTMLCanvasElement>) => {
    const at = { x: ev.nativeEvent.offsetX, y: ev.nativeEvent.offsetY };
    const touch = ev.pointerType !== 'mouse';
    const g = geometry();
    release();
    const now = g && ev.button === 0 && ev.isPrimary ? startGesture(g, at, touch, props.current.trading.rules()) : null;
    if (now) {
      gesture.current = { id: ev.pointerId, now };
      ev.currentTarget.setPointerCapture(ev.pointerId);
      if (now.kind === 'marker') window.addEventListener('keydown', onEscape, true);
    }
    // A finger on a marker takes the marker; anywhere else it may scroll the ladder.
    if (touch && now?.kind !== 'marker') {
      drag.current = { y: ev.clientY };
      ev.currentTarget.setPointerCapture(ev.pointerId);
    }
    point(at);
  };

  const onPointerMove = (ev: PointerEvent<HTMLCanvasElement>) => {
    const at = { x: ev.nativeEvent.offsetX, y: ev.nativeEvent.offsetY };
    const held = gesture.current?.id === ev.pointerId ? gesture.current : null;
    const g = geometry();
    if (held && g) {
      const next = moveGesture(held.now, g, at, props.current.trading.rules());
      if (!next) release();
      else {
        held.now = next;
        if (next.kind === 'marker') {
          setMoved(next.toRow === null ? null : { key: next.hit.marker.key, row: next.toRow });
          return point(at);
        }
      }
    }
    if (drag.current) {
      const rows = Math.trunc((ev.clientY - drag.current.y) / ROW_HEIGHT);
      if (rows !== 0) {
        drag.current.y += rows * ROW_HEIGHT;
        pointerY.current = null;
        // A scrolled finger is no tap.
        release();
        scroll(rows);
      }
      return;
    }
    point(at);
  };

  const onPointerUp = (ev: PointerEvent<HTMLCanvasElement>) => {
    drag.current = null;
    const held = gesture.current?.id === ev.pointerId ? gesture.current : null;
    if (!held) return;
    release();
    const g = geometry();
    const action = g && endGesture(held.now, g, { x: ev.nativeEvent.offsetX, y: ev.nativeEvent.offsetY }, props.current.trading.rules());
    const marker = held.now.kind === 'marker' ? held.now.hit.marker.key : null;
    const settle = () => {
      if (marker) setMoved((m) => (m?.key === marker ? null : m));
    };
    if (!action) return settle();
    // A moved marker stays where it was dropped until the move is answered.
    void props.current.trading.act(action, lastPrice.current).finally(settle);
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    const rows = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[ev.key];
    if (ev.key === 'Home') {
      center.current = model.focusPrice();
      invalidate();
    } else if (rows) scroll(rows);
    else return;
    ev.preventDefault();
  };

  return (
    <div className="dom-ladder">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label={`DOM ladder.${trading.armed ? ' Click the left half of a row to buy, the right half to sell.' : ''} Arrow keys scroll, Home recentres.`}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          release();
          setMoved(null);
          point(null);
        }}
        onPointerLeave={(ev) => {
          // A lifted finger leaves too: the row it tapped keeps its details.
          if (ev.pointerType === 'mouse') point(null);
        }}
      />
      {hover && <DomInspector {...hover} step={step} theme={settings.theme} />}
    </div>
  );
});
