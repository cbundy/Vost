/**
 * Type to search: a letter or digit pressed on the chart page, with no field, menu or dialog holding the keys, starts a
 * symbol search with that character. Shift is allowed; Ctrl, Cmd and Alt belong to other shortcuts.
 */
import { useEffect, useRef } from 'react';
import type { KeyLike } from './drawingKeys';
import { isEditable } from './isEditable';

export interface SymbolKeyContext {
  /** The key went to a text field. */
  editable: boolean;
  /** A modal is open, or the focus is in a menu, list or dialog. */
  blocked: boolean;
}

export type SymbolKeyEvent = KeyLike & { repeat?: boolean; isComposing?: boolean; defaultPrevented?: boolean };

/** The character that starts a search, or null. */
export function symbolKeyAction(e: SymbolKeyEvent, ctx: SymbolKeyContext): string | null {
  if (ctx.editable || ctx.blocked || e.defaultPrevented || e.repeat || e.isComposing) return null;
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  return /^[\p{L}\p{N}]$/u.test(e.key) ? e.key : null;
}

/** Elements that use the keys themselves while the focus is inside them. */
const OWN_KEYS = '[role=dialog],[role=menu],[role=listbox],[role=menuitem]';

const holdsKeys = (t: EventTarget | null): boolean => !!(t as Partial<Element> | null)?.closest?.(OWN_KEYS);

/**
 * Calls `onStart` with the character of a key that starts a search, and keeps the browser from typing it again.
 * It listens as the event bubbles, so an element's own handler runs first and can claim the key.
 */
export function useSymbolKey(onStart: (ch: string) => void): void {
  const start = useRef(onStart);
  start.current = onStart;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ch = symbolKeyAction(e, {
        editable: isEditable(e.target),
        blocked: document.querySelector('.modal-overlay') != null || holdsKeys(e.target) || holdsKeys(document.activeElement),
      });
      if (ch === null) return;
      e.preventDefault();
      start.current(ch);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
