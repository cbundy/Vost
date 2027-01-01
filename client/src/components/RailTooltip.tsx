import { useCallback, useEffect, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type RefObject } from 'react';
import type { RailTip } from '../lib/railTooltip';
import { useGone, useLinger } from './railPanel';

const HOVER_DELAY_MS = 300;

/** Hides the tooltip that is due now: one at a time, so a hovered button's takes over from a focused one's. */
let hideCurrent: (() => void) | null = null;

/**
 * The hover state of one rail slot (a button, with its chevron): where the button is, and whether the tooltip is due.
 * The rail scrolls, so it would clip the chevron and the tooltip: both are fixed, placed by the stylesheet from the
 * button's box, which `style` hands down as custom properties.
 */
export function useRailSlot(btnRef: RefObject<HTMLButtonElement | null>, menuOpen = false) {
  const [box, setBox] = useState<DOMRect | null>(null);
  const [due, setDue] = useState(false);
  const timer = useRef<number | null>(null);
  const measure = useCallback(() => setBox(btnRef.current?.getBoundingClientRect() ?? null), [btnRef]);
  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const hide = () => {
    clearTimer();
    setDue(false);
  };
  useEffect(() => clearTimer, []);

  /* The tooltip does not come back by itself after a menu that was opened over it closes. */
  useEffect(() => {
    if (menuOpen) {
      measure();
      clearTimer();
      setDue(false);
    }
  }, [menuOpen, measure]);

  const measured = box !== null;
  useEffect(() => {
    if (!measured) return;
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [measured, measure]);

  useEffect(() => {
    if (!due) return;
    const own = () => setDue(false);
    hideCurrent?.();
    hideCurrent = own;
    return () => {
      if (hideCurrent === own) hideCurrent = null;
    };
  }, [due]);

  useEffect(() => {
    if (!due) return;
    // not stopped: Escape keeps doing what it does elsewhere
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDue(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [due]);

  const style = box ? ({ '--rail-btn-right': `${box.right}px`, '--rail-btn-mid': `${box.top + box.height / 2}px` } as CSSProperties) : undefined;

  return {
    style,
    due: due && !menuOpen,
    menuOpen,
    /** For the slot's outermost element: the box is measured as the pointer or the focus arrives, and leaving hides the tooltip. */
    slot: {
      onPointerEnter: measure,
      onPointerLeave: hide,
      onFocus: measure,
      onBlur: (e: FocusEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget)) hide();
      },
    },
    /** For the button and the chevron: the tooltip is due after a short hover, or at once on keyboard focus. */
    trigger: {
      onPointerEnter: (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        measure();
        clearTimer();
        timer.current = window.setTimeout(() => setDue(true), HOVER_DELAY_MS);
      },
      onFocus: (e: FocusEvent<HTMLElement>) => {
        // the rail does not scroll to a fixed chevron by itself
        e.currentTarget.closest('.rail-group')?.scrollIntoView({ block: 'nearest' });
        measure();
        if (e.currentTarget.matches(':focus-visible')) setDue(true);
      },
    },
  };
}

export type RailSlot = ReturnType<typeof useRailSlot>;

function Bubble({ tip, style, closing, onGone }: { tip: RailTip; style: CSSProperties | undefined; closing: boolean; onGone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    void ref.current?.offsetWidth; // the hidden style is computed before the shown one, so the fade runs
    setShown(true);
  }, []);
  useGone(ref, closing, onGone);
  return (
    <div ref={ref} className={`rail-tip${tip.hint ? ' two-line' : ''}${shown && !closing ? ' shown' : ''}${closing ? ' closing' : ''}`} role={closing ? undefined : 'tooltip'} aria-hidden={closing || undefined} style={style}>
      <span>{tip.label}</span>
      {tip.keys.length > 0 && (
        <span className="rail-tip-keys">
          {tip.keys.map((k) => (
            <kbd key={k}>{k}</kbd>
          ))}
        </span>
      )}
      {tip.hint && <span className="rail-tip-hint">{tip.hint}</span>}
    </div>
  );
}

/** The styled tooltip of a rail slot. Not drawn while the slot's flyout or menu is open. */
export function RailTooltip({ slot, tip }: { slot: RailSlot; tip: RailTip }) {
  const linger = useLinger(slot.due);
  if (slot.menuOpen || !linger.mounted) return null;
  return <Bubble key={linger.seq} tip={tip} style={slot.style} closing={linger.closing} onGone={linger.gone} />;
}
