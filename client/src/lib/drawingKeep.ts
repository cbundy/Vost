import { IMAGE_TOOL } from './drawingImages';
import { CURSOR, ERASER, MEASURE_ENTRY, type RailEntry } from './drawingRail';

/** A double-click on a tool's button keeps that tool, and only that one, picked after each drawing. */
export const KEEP_HINT = 'Double-click to keep active';

/** Tools that are no lasting drawing mode: the cursor, the eraser, the one-use measure and the image, whose pick opens a file chooser. */
const NOT_KEPT: ReadonlySet<string> = new Set([CURSOR, ERASER, MEASURE_ENTRY.toolId, IMAGE_TOOL]);

export function keepable(entry: RailEntry): boolean {
  return !NOT_KEPT.has(entry.toolId);
}

/** The tool that is picked once a drawing is finished. */
export function toolAfterDrawing({ tool, kept, stay }: { tool: string; kept: string | null; stay: boolean }): string {
  return stay || kept === tool ? tool : CURSOR;
}
