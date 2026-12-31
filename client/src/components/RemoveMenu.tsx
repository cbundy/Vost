import { useEffect, useRef } from 'react';
import { flyoutStep } from '../lib/drawingRail';
import type { RemoveItem, RemoveKind } from '../lib/removeMenu';
import { panelProps, useGone, useRailPlacement } from './railPanel';

/** The trash button's pop-out menu beside the rail, opening upwards from it; keyboard operable like the family flyouts. */
export function RemoveMenu({ anchor, items, onPick, onClose, closing, onGone }: { anchor: DOMRect; items: readonly RemoveItem[]; onPick: (kind: RemoveKind) => void; onClose: (restoreFocus: boolean) => void; closing: boolean; onGone: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const pos = useRailPlacement(menuRef, anchor);
  useGone(menuRef, closing, onGone);

  const enabled = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);

  /* Focus lands on the first item that can act, else the menu, so Escape works with every count at zero. */
  useEffect(() => {
    (enabled()[0] ?? menuRef.current)?.focus();
  }, []);

  useEffect(() => {
    if (closing) return;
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
  }, [onClose, closing]);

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
      {...panelProps('remove-menu', pos, closing, 'Remove')}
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
