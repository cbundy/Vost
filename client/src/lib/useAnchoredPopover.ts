import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { placeTip } from './tipPlacement';
import { FOCUSABLE, useTopKeydown } from './useDialogKeys';

/**
 * A popover portalled to the body and placed by its anchor button, so a scrolling dialog cannot clip it. Escape closes
 * it alone (not the dialog under it) and gives the anchor the focus back, a press outside both closes it, and tabbing
 * out of it closes it and goes on from the anchor.
 */
export function useAnchoredPopover(open: boolean, close: () => void, anchor: RefObject<HTMLElement | null>, pop: RefObject<HTMLElement | null>) {
  const [style, setStyle] = useState<CSSProperties>({ left: 0, top: 0, visibility: 'hidden' });
  const latestClose = useRef(close);
  latestClose.current = close;

  const dismiss = () => {
    latestClose.current();
    anchor.current?.focus();
  };

  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    dismiss();
  });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const el = pop.current;
      if (!a || !el) return;
      const p = placeTip(a, { width: el.offsetWidth, height: el.offsetHeight }, { width: document.documentElement.clientWidth, height: window.innerHeight });
      setStyle({ left: p.left, top: p.top, maxWidth: p.width });
    };
    place();
    const sizes = new ResizeObserver(place);
    if (pop.current) sizes.observe(pop.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      setStyle({ left: 0, top: 0, visibility: 'hidden' });
    };
  }, [open, anchor, pop]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!anchor.current?.contains(n) && !pop.current?.contains(n)) latestClose.current();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open, anchor, pop]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !pop.current) return;
    const items = [...pop.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const leaving = e.shiftKey ? at <= 0 : at === items.length - 1;
    if (!leaving) return;
    // Back to the anchor first: Tab then moves on from there, Shift+Tab stops on it.
    if (e.shiftKey) e.preventDefault();
    dismiss();
  };

  return { style, onKeyDown };
}
