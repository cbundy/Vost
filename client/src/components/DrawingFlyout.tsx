import { useEffect, useRef, type ReactNode } from 'react';
import { toolShortcut } from '../lib/drawingKeys';
import { flyoutStep, type RailEntry, type RailGroup } from '../lib/drawingRail';
import { IS_MAC } from '../lib/layoutKeys';
import { keyCap } from '../lib/shortcuts';
import { StarIcon } from './DrawingIcons';
import { panelProps, useGone, useRailPlacement } from './railPanel';

export type FlyoutProps = {
  group: RailGroup;
  /** The group button's box; the menu sits beside it. */
  anchor: DOMRect;
  /** Icon of an entry. */
  icon: (e: RailEntry) => ReactNode;
  isPressed: (e: RailEntry) => boolean;
  isDisabled: (e: RailEntry) => boolean;
  favorites: readonly string[];
  onPick: (e: RailEntry) => void;
  onToggleFavorite: (key: string) => void;
  /** Close; `restoreFocus` puts focus back on the group button. */
  onClose: (restoreFocus: boolean) => void;
  /** Fading out; `onGone` follows. */
  closing: boolean;
  onGone: () => void;
};

/** The pop-out list of a rail family: sections of radio items with a star each, or a grid of icon tiles. Fully keyboard operable. */
export function DrawingFlyout({ group, anchor, icon, isPressed, isDisabled, favorites, onPick, onToggleFavorite, onClose, closing, onGone }: FlyoutProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const pos = useRailPlacement(menuRef, anchor);
  useGone(menuRef, closing, onGone);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not(:disabled)') ?? []);

  /* Focus lands on the current entry, else the first. */
  useEffect(() => {
    const list = items();
    (list.find((b) => b.getAttribute('aria-checked') === 'true') ?? list[0] ?? menuRef.current)?.focus();
  }, []);

  useEffect(() => {
    if (closing) return;
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (menuRef.current?.contains(t)) return;
      // the group's own button toggles the menu itself
      if ((t as Element).closest?.(`[data-rail-group="${group.id}"]`)) return;
      onClose(false);
    };
    const onResize = () => onClose(false);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [group.id, onClose, closing]);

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
    const at = list.indexOf(document.activeElement as HTMLElement);
    const next = flyoutStep(at, list.length, e.key);
    if (next !== null) {
      e.preventDefault();
      list[next]?.focus();
      return;
    }
    if (e.key === 'f' || e.key === 'F') {
      const entry = group.entries.find((x) => x.key === (document.activeElement as HTMLElement | null)?.dataset.entry);
      if (entry) {
        e.preventDefault();
        onToggleFavorite(entry.key);
      }
    }
  };

  /* What a row's and a tile's button share: a radio item that picks the entry. */
  const radio = (e: RailEntry) => {
    const chord = toolShortcut(e.toolId);
    return {
      type: 'button' as const,
      role: 'menuitemradio',
      'aria-checked': isPressed(e),
      'data-entry': e.key,
      title: e.label,
      disabled: isDisabled(e),
      'aria-keyshortcuts': chord ? `${chord.join('+')} F` : 'F',
      onClick: () => onPick(e),
    };
  };

  const row = (e: RailEntry) => {
    const fav = favorites.includes(e.key);
    const chord = toolShortcut(e.toolId);
    return (
      <div key={e.key} className="fly-row">
        <button {...radio(e)} className={`fly-item${isPressed(e) ? ' active' : ''}`}>
          <span className="fly-icon">{icon(e)}</span>
          <span className="fly-label">{e.label}</span>
          {chord && (
            // hidden from the accessible name: aria-keyshortcuts says it
            <span className="fly-hint" aria-hidden="true">
              {chord.map((key) => keyCap(key, IS_MAC)).join('+')}
            </span>
          )}
        </button>
        <button
          type="button"
          className={`fly-star${fav ? ' on' : ''}`}
          aria-label={`Favorite ${e.label}`}
          aria-pressed={fav}
          title={fav ? 'Remove from favorites' : 'Add to favorites'}
          tabIndex={-1}
          onClick={() => onToggleFavorite(e.key)}
        >
          <StarIcon filled={fav} />
        </button>
      </div>
    );
  };

  /* A tile is the icon alone, so its name is the label; F still toggles its favourite. */
  const tile = (e: RailEntry) => (
    <button key={e.key} {...radio(e)} className={`fly-tile${isPressed(e) ? ' active' : ''}`} aria-label={e.label}>
      {icon(e)}
    </button>
  );

  return (
    <div
      ref={menuRef}
      {...panelProps('tool-flyout', pos, closing, `${group.label} tools`)}
      onKeyDown={onKeyDown}
    >
      {group.sections.map((s) => (
        <div key={s.title || group.id} className="fly-section" role="group" aria-label={s.title || undefined}>
          {s.title && (
            <div className="fly-heading" aria-hidden="true">
              {s.title}
            </div>
          )}
          {s.entries.every((e) => e.tile) ? <div className="fly-grid">{s.entries.map(tile)}</div> : s.entries.map(row)}
        </div>
      ))}
    </div>
  );
}
