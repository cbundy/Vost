import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flyoutStep } from '../lib/drawingRail';
import type { RemoveItem, RemoveKind } from '../lib/removeMenu';

const GAP = 4;
const MARGIN = 8;

/** The trash button's pop-out menu beside the rail, opening upwards from it; keyboard operable like the family flyouts. */
export function RemoveMenu({ anchor, items, onPick, onClose }: { anchor: DOMRect; items: readonly RemoveItem[]; onPick: (kind: RemoveKind) => void; onClose: (restoreFocus: boolean) => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = anchor.right + GAP;
    if (left + w > window.innerWidth - MARGIN) left = Math.max(MARGIN, anchor.left - GAP - w);
    setPos({ left, top: Math.max(MARGIN, Math.min(anchor.bottom - h, window.innerHeight - h - MARGIN)) });
  }, [anchor]);

  const enabled = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);

  /* Focus lands on the first item that can act, else the menu, so Escape works with every count at zero. */
  useEffect(() => {
    (enabled()[0] ?? menuRef.current)?.focus();
  }, []);

  useEffect(() => {
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (menuRef.current?.contains(t)) return;
      if ((t as Element).closest?.('[data-rail-group="remove"]')) return; // its own button toggles the menu
      onClose(false);
    };
    const onResize = () => onClose(false);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    if (e.key === 'Tab') {
      onClose(false);
      return;
    }
    const list = enabled();
    const next = flyoutStep(list.indexOf(document.activeElement as HTMLElement), list.length, e.key);
    if (next !== null) {
      e.preventDefault();
      list[next]?.focus();
    }
  };

  return (
    <div
      ref={menuRef}
      className="drawing-flyout remove-menu"
      role="menu"
      tabIndex={-1}
      aria-label="Remove"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
      onKeyDown={onKeyDown}
    >
      {items.map((it) => (
        <div key={it.kind} className="fly-row">
          <button type="button" role="menuitem" className="fly-item" disabled={it.disabled} onClick={() => onPick(it.kind)}>
            <span className="fly-label">{it.label}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
