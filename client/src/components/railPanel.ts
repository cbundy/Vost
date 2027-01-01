import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';

/** Keeps a panel or tooltip mounted after it closes, for its out-fade. `seq` counts the openings: a panel opened again mounts afresh. */
export function useLinger(open: boolean) {
  const [state, setState] = useState({ open, mounted: open, seq: 0 });
  if (state.open !== open) setState({ open, mounted: true, seq: open ? state.seq + 1 : state.seq });
  return {
    mounted: open || state.mounted,
    closing: !open,
    seq: state.seq,
    gone: () => setState((s) => (s.open ? s : { ...s, mounted: false })),
  };
}

/** Calls `onGone` once the out-fade the stylesheet declares on the element has run: at once when it declares none (reduced motion). */
export function useGone(ref: RefObject<HTMLElement | null>, closing: boolean, onGone: () => void) {
  useEffect(() => {
    if (!closing || !ref.current) return;
    const ms = parseFloat(getComputedStyle(ref.current).transitionDuration) * 1000;
    if (!(ms > 0)) {
      onGone();
      return;
    }
    const timer = window.setTimeout(onGone, ms);
    return () => window.clearTimeout(timer);
  }, [closing]);
}

/** Which rail panel is open, by id: at most one, so opening a panel closes the others. Held by the rail. */
export const OpenPanel = createContext<[string | null, Dispatch<SetStateAction<string | null>>]>([null, () => {}]);

/** One panel's open state within the rail's single open one. */
export function usePanelOpen(id: string): [boolean, (open: boolean) => void] {
  const [openId, setOpenId] = useContext(OpenPanel);
  const setOpen = useCallback((open: boolean) => setOpenId((cur) => (open ? id : cur === id ? null : cur)), [id, setOpenId]);
  return [openId === id, setOpen];
}

/** Used when the stylesheet leaves --rail-flyout-gap unset. */
const DEFAULT_GAP = 4;
const MARGIN = 8;

/** Where a rail panel sits: beside the rail, its top level with the button, moved to stay inside the viewport. Null until measured. */
export function useRailPlacement(ref: RefObject<HTMLElement | null>, anchor: DOMRect) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const read = parseFloat(getComputedStyle(el).getPropertyValue('--rail-flyout-gap'));
    const gap = Number.isFinite(read) ? read : DEFAULT_GAP;
    let left = anchor.right + gap;
    if (left + w > window.innerWidth - MARGIN) left = Math.max(MARGIN, anchor.left - gap - w);
    setPos({ left, top: Math.max(MARGIN, Math.min(anchor.top, window.innerHeight - h - MARGIN)) });
  }, [anchor]);
  return pos;
}

/** The attributes of a rail panel in its state: shown once placed; while it fades out it is no menu and takes no pointer or focus. */
export function panelProps(name: string, pos: { left: number; top: number } | null, closing: boolean, label: string, role: 'menu' | 'dialog' = 'menu') {
  return {
    className: `drawing-flyout ${name}${pos && !closing ? ' shown' : ''}${closing ? ' closing' : ''}`,
    role: closing ? undefined : role,
    'aria-label': closing ? undefined : label,
    'aria-hidden': closing || undefined,
    inert: closing,
    tabIndex: -1,
    style: pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 },
  };
}
