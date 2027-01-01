import { useEffect, useRef } from 'react';
import { flyoutStep } from '../lib/drawingRail';
import { HIDE_CHOICES, isHiding, type HideFlags, type HideTarget } from '../lib/hideMenu';
import { CheckIcon } from './DrawingIcons';
import { panelProps, useGone, useRailPlacement } from './railPanel';

const ITEMS = '[role="menuitemcheckbox"]';

/** The eye's two hides as a pop-out menu beside the rail; keyboard operable like the family flyouts. */
export function HideMenu({ anchor, flags, onPick, onClose, closing, onGone }: { anchor: DOMRect; flags: HideFlags; onPick: (target: HideTarget) => void; onClose: (restoreFocus: boolean) => void; closing: boolean; onGone: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const pos = useRailPlacement(menuRef, anchor);
  useGone(menuRef, closing, onGone);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);

  useEffect(() => {
    const list = items();
    (list.find((b) => b.getAttribute('aria-checked') === 'true') ?? list[0])?.focus();
  }, []);

  useEffect(() => {
    if (closing) return;
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (menuRef.current?.contains(t)) return;
      if ((t as Element).closest?.('[data-rail-group="hide"]')) return; // its own buttons toggle the menu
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
    const list = items();
    const next = flyoutStep(list.indexOf(document.activeElement as HTMLElement), list.length, e.key);
    if (next !== null) {
      e.preventDefault();
      list[next]?.focus();
    }
  };

  return (
    <div ref={menuRef} {...panelProps('hide-menu', pos, closing, 'Hide')} onKeyDown={onKeyDown}>
      {HIDE_CHOICES.map((c) => {
        const on = isHiding(flags, c.target);
        return (
          <div key={c.target} className="fly-row">
            <button type="button" role="menuitemcheckbox" aria-checked={on} className="fly-item opt-item" onClick={() => onPick(c.target)}>
              <span className="opt-check">{on && <CheckIcon />}</span>
              <span className="fly-label">{c.label}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
