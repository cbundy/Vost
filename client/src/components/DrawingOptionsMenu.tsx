import { useEffect, useRef } from 'react';
import { SCOPE_CHOICES, type ScopeKind } from '../lib/drawings';
import { flyoutStep } from '../lib/drawingRail';
import { CheckIcon } from './DrawingIcons';
import { panelProps, useGone, useRailPlacement } from './railPanel';

export type DrawingOptions = {
  dragToPlace: boolean;
  onDragToPlace: () => void;
  holdStroke: boolean;
  onHoldStroke: () => void;
  toolbarAfter: boolean;
  onToolbarAfter: () => void;
  newScope: ScopeKind;
  onNewScope: (k: ScopeKind) => void;
};

type Item = { key: string; label: string; hint?: string; checked: boolean; pick(): void };
type Group = { heading: string; kind: 'checkbox' | 'radio'; items: Item[] };

/** The two groups of the Drawing options, the same on the rail's menu and in the phone menu. */
export function optionGroups(o: DrawingOptions): Group[] {
  return [
    {
      heading: 'Drawing options',
      kind: 'checkbox',
      items: [
        { key: 'drag', label: 'Drag to place points', checked: o.dragToPlace, pick: o.onDragToPlace },
        { key: 'hold', label: 'Draw by holding', checked: o.holdStroke, pick: o.onHoldStroke },
        { key: 'toolbar', label: 'Toolbar after drawing', checked: o.toolbarAfter, pick: o.onToolbarAfter },
      ],
    },
    {
      heading: 'New drawings show on',
      kind: 'radio',
      items: SCOPE_CHOICES.map((c) => ({ key: c.kind, label: c.label, hint: c.hint, checked: o.newScope === c.kind, pick: () => o.onNewScope(c.kind) })),
    },
  ];
}

function ItemButton({ item, role, onPick }: { item: Item; role: string; onPick: () => void }) {
  return (
    <button type="button" role={role} aria-checked={item.checked} aria-label={item.label} aria-description={item.hint} className="fly-item opt-item" onClick={onPick}>
      <span className="opt-check">{item.checked && <CheckIcon />}</span>
      <span className="fly-label">
        {item.label}
        {item.hint && <span className="opt-hint">{item.hint}</span>}
      </span>
    </button>
  );
}

/** The same items inside the phone's drawing menu. */
export function PhoneDrawingOptions({ options }: { options: DrawingOptions }) {
  return (
    <div className="menu-options">
      {optionGroups(options).map((g) => (
        <div key={g.heading} role={g.kind === 'radio' ? 'radiogroup' : 'group'} aria-label={g.heading}>
          <div className="fly-heading">{g.heading}</div>
          {g.items.map((it) => (
            <ItemButton key={it.key} item={it} role={g.kind} onPick={it.pick} />
          ))}
        </div>
      ))}
    </div>
  );
}

const ITEMS = '[role="menuitemcheckbox"], [role="menuitemradio"]';

/** The rail's Drawing options pop-out, opening upwards from its button; keyboard operable like the family flyouts. */
export function DrawingOptionsMenu({ anchor, options, onPicked, onClose, closing, onGone }: { anchor: DOMRect; options: DrawingOptions; onPicked: () => void; onClose: (restoreFocus: boolean) => void; closing: boolean; onGone: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const pos = useRailPlacement(menuRef, anchor);
  useGone(menuRef, closing, onGone);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);

  useEffect(() => {
    items()[0]?.focus();
  }, []);

  useEffect(() => {
    if (closing) return;
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (menuRef.current?.contains(t)) return;
      if ((t as Element).closest?.('[data-rail-group="options"]')) return; // its own button toggles the menu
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
      {...panelProps('options-menu', pos, closing, 'Drawing options')}
      onKeyDown={onKeyDown}
    >
      {optionGroups(options).map((g) => (
        <div key={g.heading} className="fly-section" role="group" aria-label={g.heading}>
          <div className="fly-heading">{g.heading}</div>
          {g.items.map((it) => (
            <div key={it.key} className="fly-row">
              <ItemButton
                item={it}
                role={`menuitem${g.kind}`}
                onPick={() => {
                  it.pick();
                  onPicked();
                }}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
