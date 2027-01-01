/**
 * The element over each pane's plot, which the app's pane legends line up to. FerroChart draws every pane into one
 * canvas, so the adapter lays an empty box of its own over each, which leaves the pointer to the canvas.
 */
import type { Area } from '../adapter/paneViews';

export function createPaneElement(chart: HTMLElement): HTMLElement {
  const element = document.createElement('div');
  Object.assign(element.style, { position: 'absolute', left: '0px', top: '0px', width: '0px', height: '0px', pointerEvents: 'none' });
  chart.appendChild(element);
  return element;
}

/** Moves the element to `rect`, writing its style only when that differs from `previous`, as a frame comes often. */
export function placePaneElement(element: HTMLElement, rect: Area, previous: Area | null): void {
  const { x, y, width, height } = rect;
  if (previous && previous.x === x && previous.y === y && previous.width === width && previous.height === height) return;
  Object.assign(element.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
}
