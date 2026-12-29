/**
 * The ladder's canvas: it repaints at most once a frame when the model changes, scrolls with the wheel or a drag, and
 * reports the hovered row. It never follows the price by itself.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent } from 'react';
import { inspectRow, type DomModel, type Inspection } from '../../lib/domLadder';
import { DOM_THEMES, type DomSettings } from '../../lib/domSettings';
import { chartTheme, downColor, onThemeChange, theme, themeFont, upColor } from '../../lib/theme';
import { DomInspector } from './DomInspector';
import { paintLadder, rowAt, rowTop, ROW_HEIGHT } from './ladderPaint';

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

export const DomLadderCanvas = forwardRef<
  DomLadderHandle,
  { model: DomModel; step: number; settings: DomSettings; onTotals: (totals: LadderTotals) => void }
>(function DomLadderCanvas({ model, step, settings, onTotals }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** The price in the middle of the ladder, set once when the first one is known. */
  const center = useRef<number | null>(null);
  const pointerY = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const props = useRef({ model, step, settings, onTotals });
  props.current = { model, step, settings, onTotals };
  const [hover, setHover] = useState<Hover | null>(null);
  const shown = useRef('');

  const paint = useCallback(() => {
    frame.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { model, step, settings, onTotals } = props.current;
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
    paintLadder(ctx, {
      view,
      step,
      center: middle,
      hover: row,
      width,
      height,
      settings,
      up,
      down,
      ink: theme.text,
      muted: theme.muted,
      ground: chartTheme.background,
      grid: theme.border,
      font: themeFont().ui,
    });
    canvas.dataset.center = String(middle);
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

  useEffect(invalidate, [invalidate, step, settings]);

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
  const point = (y: number | null) => {
    pointerY.current = y;
    invalidate();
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
        aria-label="DOM ladder. Arrow keys scroll, Home recentres."
        onKeyDown={onKeyDown}
        onPointerDown={(ev) => {
          const y = ev.nativeEvent.offsetY;
          if (ev.pointerType !== 'mouse') {
            drag.current = { y: ev.clientY };
            ev.currentTarget.setPointerCapture(ev.pointerId);
          }
          point(y);
        }}
        onPointerMove={(ev) => {
          if (drag.current) {
            const rows = Math.trunc((ev.clientY - drag.current.y) / ROW_HEIGHT);
            if (rows !== 0) {
              drag.current.y += rows * ROW_HEIGHT;
              pointerY.current = null;
              scroll(rows);
            }
            return;
          }
          point(ev.nativeEvent.offsetY);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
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
