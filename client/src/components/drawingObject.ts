/** What the Objects panel's list and properties view share about one drawing. */
import { getTool } from './chart/tools';
import type { DrawingActions } from './chart/useDrawingActions';
import type { Drawing } from '../lib/drawings';

/** A drawing's name, else its tool's label. */
export const drawingLabel = (d: Drawing): string => d.name ?? getTool(d.tool)?.label ?? d.tool;

/**
 * Opens a drawing's settings dialog, or its note editor. The editor sits on the chart, so an open drawer is closed
 * first and the editor opened once it is gone.
 */
export function editDrawing(actions: DrawingActions, d: Drawing, closeDrawer: (() => void) | undefined): void {
  if (!closeDrawer || !getTool(d.tool)?.text) return actions.edit(d.id);
  closeDrawer();
  requestAnimationFrame(() => actions.edit(d.id));
}
