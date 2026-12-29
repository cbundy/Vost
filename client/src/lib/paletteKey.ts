/**
 * Ctrl+K (Cmd+K on a Mac) toggles the command palette from anywhere, text fields and the Pine editor included, and
 * keeps the browser's own Ctrl+K closed. On a Mac Ctrl+K is left alone: the editor's emacs keys use it.
 */
import { useEffect, useRef } from 'react';
import type { KeyLike } from './drawingKeys';
import { IS_MAC } from './layoutKeys';

/** Mod+K without Shift or Alt. */
function isPaletteChord(e: KeyLike, mac: boolean): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k';
}

/** Whether a key press toggles the palette; a held key does nothing. */
export function paletteKeyAction(e: KeyLike & { repeat?: boolean }, mac: boolean): boolean {
  return !e.repeat && isPaletteChord(e, mac);
}

/** Calls onToggle for the chord, ahead of every other handler. Call once per page. */
export function usePaletteKey(onToggle: () => void, mac = IS_MAC): void {
  const latest = useRef(onToggle);
  latest.current = onToggle;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPaletteChord(e, mac)) return;
      e.preventDefault();
      e.stopPropagation();
      if (paletteKeyAction(e, mac)) latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mac]);
}
