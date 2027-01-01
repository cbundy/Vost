/**
 * The mouse, finger and wheel on the adapter's axes, as lightweight-charts answers them. FerroChart's own axes are off,
 * and it leaves the padding they are drawn in alone.
 */
import type { FerroChart } from '@ferrochart/core';
import type { PriceScale } from '../webgl/model/priceScale';
import type { TimeScaleOptions } from '../webgl/model/types';
import type { Area } from '../adapter/paneViews';
import type { LookedAt } from './look';

/** Pixels the chart scrolls by for one notch of a sideways wheel. */
const WHEEL_SCROLL = 80;

export type AxisArea = { kind: 'price'; scale: PriceScale; rect: Area } | { kind: 'time'; width: number };

export interface AxisTarget {
  canvas: HTMLCanvasElement;
  options: LookedAt;
  fc(): FerroChart | null;
  areaAt(x: number, y: number): AxisArea | null;
  /** Fits the price scales again and draws what came of it. */
  sync(): void;
}

export function attachAxisInput({ canvas, options, fc, areaAt, sync }: AxisTarget): void {
  let drag: { id: number; move(x: number, y: number): void; end(): void } | null = null;
  let cursor = '';

  const at = ({ clientX, clientY }: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };

  const pressed = (area: AxisArea) => options.handleScale.axisPressedMouseMove[area.kind];

  function showCursor(area: AxisArea | null): void {
    const next = !area || !pressed(area) ? '' : area.kind === 'time' ? 'ew-resize' : area.scale.isPercent() ? '' : 'ns-resize';
    // FerroChart has cursors of its own over the plot, which are left alone.
    if (next || cursor) canvas.style.cursor = next;
    cursor = next;
  }

  canvas.addEventListener('pointerdown', (event) => {
    const { x, y } = at(event);
    const area = areaAt(x, y);
    const chart = fc();
    if (event.button !== 0 || !chart || !area || !pressed(area)) return;
    if (area.kind === 'price') {
      const { scale, rect } = area;
      sync();
      scale.startScale(y - rect.y);
      drag = {
        id: event.pointerId,
        move: (_x, toY) => {
          scale.scaleTo(toY - rect.y);
          sync();
        },
        end: () => scale.endScale(),
      };
    } else {
      const { width } = area;
      const fromRight = (from: number) => Math.min(Math.max(width - from, 0), width);
      const [start, spacing] = [fromRight(x), chart.barSpacing];
      drag = {
        id: event.pointerId,
        move: (toX) => {
          const now = fromRight(toX);
          if (!now || !start) return;
          chart.setBarSpacing((spacing * now) / start);
          sync();
        },
        end: () => {},
      };
    }
    canvas.setPointerCapture?.(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    const { x, y } = at(event);
    if (drag?.id === event.pointerId) drag.move(x, y);
    else if (!event.buttons) showCursor(areaAt(x, y));
  });

  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, (event) => {
      if (drag?.id !== event.pointerId) return;
      drag.end();
      drag = null;
    });
  }

  canvas.addEventListener('dblclick', (event) => {
    const { x, y } = at(event);
    const area = areaAt(x, y);
    const chart = fc();
    if (!chart || !area || !options.handleScale.axisDoubleClickReset[area.kind]) return;
    if (area.kind === 'price') area.scale.setAutoScale(true);
    else {
      const { barSpacing, rightOffset } = options.timeScale as TimeScaleOptions;
      chart.setBarSpacing(barSpacing);
      chart.setRightOffset(rightOffset);
    }
    sync();
  });

  // A wheel over an axis zooms and scrolls time, as one over the plot does.
  canvas.addEventListener(
    'wheel',
    (event) => {
      const { x, y } = at(event);
      const area = areaAt(x, y);
      const chart = fc();
      let { deltaX, deltaY } = event;
      // Shift turns the wheel sideways, where the browser has not already.
      if (event.shiftKey && deltaX === 0) [deltaX, deltaY] = [deltaY, 0];
      const scrolls = deltaX !== 0 && options.handleScroll.mouseWheel;
      const zooms = deltaY !== 0 && options.handleScale.mouseWheel;
      if (!chart || !area || (!scrolls && !zooms) || !chart.dataRange()) return;
      event.preventDefault();
      // Pages and lines, else pixels.
      const unit = event.deltaMode === 2 ? 120 : event.deltaMode === 1 ? 32 : 1;
      if (zooms) {
        const zoom = -(unit * deltaY) / 100;
        const factor = 1 + (Math.sign(zoom) * Math.min(1, Math.abs(zoom))) / 10;
        const { from, to } = chart.visibleLogicalRange();
        // What is under the pointer stays there; past the plot's edge, what is at the edge.
        const width = (to - from) * chart.barSpacing;
        const anchor = from + Math.min(x, width) / chart.barSpacing;
        chart.setVisibleLogicalRange(anchor - (anchor - from) / factor, anchor + (to - anchor) / factor);
      }
      if (scrolls) chart.setRightOffset(chart.rightOffset + (WHEEL_SCROLL * ((unit * deltaX) / 100)) / chart.barSpacing);
      sync();
    },
    { passive: false },
  );
}
