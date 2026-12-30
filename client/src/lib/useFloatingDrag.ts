import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { clampBarPos, type BarPos } from './drawingRail';

/**
 * The position of a floating panel: it starts where the panel is when `active` turns on, follows a drag of its handle
 * and is kept inside the window, also when the window or the panel changes size.
 */
export function useFloatingDrag(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<BarPos | null>(null);
  const grab = useRef<{ x: number; y: number } | null>(null);

  const clamped = (p: BarPos): BarPos => {
    const el = ref.current;
    if (!el) return p;
    return clampBarPos(p, { w: el.offsetWidth, h: el.offsetHeight }, { w: document.documentElement.clientWidth, h: window.innerHeight });
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const r = el.getBoundingClientRect();
    setPos(clamped({ x: r.left, y: r.top }));
    const keepIn = () => setPos((p) => p && clamped(p));
    const sizes = new ResizeObserver(keepIn);
    sizes.observe(el);
    window.addEventListener('resize', keepIn);
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', keepIn);
      grab.current = null;
      setPos(null);
    };
  }, [active]);

  const release = () => {
    grab.current = null;
  };
  const handle = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || !e.isPrimary || !pos || (e.target as HTMLElement).closest('button, input, select')) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const g = grab.current;
      if (g) setPos(clamped({ x: e.clientX - g.x, y: e.clientY - g.y }));
    },
    onPointerUp: release,
    onPointerCancel: release,
  };

  return { ref, pos, handle };
}
