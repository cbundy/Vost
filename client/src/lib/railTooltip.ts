import { toolShortcutLetter } from './drawingKeys';
import { MESSAGES, IMAGE_TOOL } from './drawingImages';
import { KEEP_HINT, keepable } from './drawingKeep';
import { MAGNET_MODES, type MagnetMode, type RailEntry } from './drawingRail';
import { keyCap } from './shortcuts';

/** What a rail tooltip shows: the label, then one chip per key of the shortcut, then the hint on a second line. */
export type RailTip = { label: string; keys: string[]; hint?: string };

/** An entry's tooltip label: its name, or why the Image tool is off. */
export function entryTitle(e: RailEntry, c: { imagesOff?: boolean }): string {
  return e.toolId === IMAGE_TOOL && c.imagesOff ? MESSAGES.unavailable : e.label;
}

/** A shortcut such as `Alt+Shift+R` as its keys, named as this computer names them. */
export function shortcutKeys(shortcut: string, mac: boolean): string[] {
  return shortcut.split('+').map((key) => keyCap(key, mac));
}

/** The tooltip of a tool's button. */
export function entryTip(e: RailEntry, c: { imagesOff?: boolean }, mac: boolean): RailTip {
  const letter = toolShortcutLetter(e.toolId);
  const tip: RailTip = { label: entryTitle(e, c), keys: letter ? shortcutKeys(`Alt+${letter}`, mac) : [] };
  return keepable(e) ? { ...tip, hint: KEEP_HINT } : tip;
}

/** The measure's tooltip names the gesture that measures without picking it (toolbar reference, still 0050). */
export function measureTip(): RailTip {
  return { label: 'Measure (Shift+drag on chart)', keys: ['Shift', 'Left Click'] };
}

/** The magnet's label names its state. */
export function magnetTitle(mode: MagnetMode): string {
  return `Magnet: ${MAGNET_MODES.find((m) => m.mode === mode)!.label}`;
}
