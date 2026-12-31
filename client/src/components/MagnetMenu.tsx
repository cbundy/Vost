import { useEffect, useRef } from 'react';
import { flyoutStep } from '../lib/drawingRail';
import { MagnetIcon } from './DrawingIcons';
import { panelProps, useGone, useRailPlacement } from './railPanel';

export type MagnetMode = 'off' | 'weak' | 'strong';

export const MAGNET_MODES: readonly { mode: MagnetMode; label: string }[] = [
  { mode: 'off', label: 'Off' },
  { mode: 'weak', label: 'Weak magnet' },
  { mode: 'strong', label: 'Strong magnet' },
];

/** The magnet's three modes as a pop-out radio menu beside the rail; keyboard operable like the family flyouts. */
export function MagnetMenu({ anchor, mode, onPick, onClose, closing, onGone }: { anchor: DOMRect; mode: MagnetMode; onPick: (m: MagnetMode) => void; onClose: (restoreFocus: boolean) => void; closing: boolean; onGone: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const pos = useRailPlacement(menuRef, anchor);
  useGone(menuRef, closing, onGone);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);

  useEffect(() => {
    const list = items();
    (list.find((b) => b.getAttribute('aria-checked') === 'true') ?? list[0])?.focus();
  }, []);

  useEffect(() => {
    if (closing) return;
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (menuRef.current?.contains(t)) return;
      if ((t as Element).closest?.('[data-rail-group="magnet"]')) return; // its own buttons toggle the menu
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
    <div
      ref={menuRef}
      {...panelProps('magnet-menu', pos, closing, 'Magnet modes')}
      onKeyDown={onKeyDown}
    >
      {MAGNET_MODES.map((m) => (
        <div key={m.mode} className="fly-row">
          <button type="button" role="menuitemradio" aria-checked={mode === m.mode} className={`fly-item${mode === m.mode ? ' active' : ''}`} onClick={() => onPick(m.mode)}>
            <span className="fly-icon">
              <MagnetIcon filled={m.mode === 'strong'} />
            </span>
            <span className="fly-label">{m.label}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
