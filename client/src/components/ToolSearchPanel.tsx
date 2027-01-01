import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { toolShortcut } from '../lib/drawingKeys';
import { allEntries, flyoutStep, toolSearchSections, type RailEntry } from '../lib/drawingRail';
import { IS_MAC } from '../lib/layoutKeys';
import { keyCap } from '../lib/shortcuts';
import { SearchIcon } from './Icons';
import { panelProps, useGone, useRailPlacement } from './railPanel';

type Props = {
  /** The search button's row; the panel sits beside it. */
  anchor: DOMRect;
  recentTools: readonly string[];
  icon: (e: RailEntry) => ReactNode;
  isDisabled: (e: RailEntry) => boolean;
  onPick: (e: RailEntry) => void;
  /** Close; `restoreFocus` puts focus back on the search button. */
  onClose: (restoreFocus: boolean) => void;
  /** Fading out; `onGone` follows. */
  closing: boolean;
  onGone: () => void;
};

/** The tool search: a field over the recent tools and all tools. Focus stays in the field; the arrows move the active row. */
export function ToolSearchPanel({ anchor, recentTools, icon, isDisabled, onPick, onClose, closing, onGone }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const pos = useRailPlacement(panelRef, anchor);
  useGone(panelRef, closing, onGone);
  const [query, setQuery] = useState('');
  /** The active row's place among all rows; null: the first that can be picked. */
  const [active, setActive] = useState<number | null>(null);
  /** There are rows below the list's bottom edge, which fades. */
  const [more, setMore] = useState(false);
  /* As it was on opening: a pick must not reorder the list while it fades out. */
  const [recent] = useState(recentTools);

  const found = toolSearchSections(query, recent, allEntries());
  const sections = [
    { id: 'recent', title: 'Recent', entries: found.recent },
    { id: 'all', title: 'All tools', entries: found.all },
  ].filter((s) => s.entries.length > 0);
  const rows = sections.flatMap((s) => s.entries);
  const pickable = rows.flatMap((e, i) => (isDisabled(e) ? [] : [i]));
  const current = active !== null && pickable.includes(active) ? active : (pickable[0] ?? -1);
  const rowId = (i: number) => `${id}-row-${i}`;

  const measureMore = () => {
    const el = listRef.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  useLayoutEffect(measureMore);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (closing) return;
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      // the search button toggles the panel itself
      if (panelRef.current?.contains(t) || (t as Element).closest?.('[data-rail-group="search"]')) return;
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

  const pick = (e: RailEntry, byKey: boolean) => {
    onPick(e);
    // after a mouse pick, focus on the button would raise its tooltip over the chart
    onClose(byKey);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    } else if (e.key === 'Tab') {
      onClose(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = flyoutStep(pickable.indexOf(current), pickable.length, e.key);
      if (next === null) return;
      setActive(pickable[next]);
      document.getElementById(rowId(pickable[next]))?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows[current]) pick(rows[current], true);
    }
  };

  let index = 0;
  return (
    <div ref={panelRef} {...panelProps('tool-search', pos, closing, 'Search tools', 'dialog')} onKeyDown={onKeyDown}
      onMouseDown={(e) => {
        // focus stays in the field; the list itself is left alone, so its scrollbar can be dragged
        if (e.target !== inputRef.current && e.target !== listRef.current) e.preventDefault();
      }}
    >
      <div className="tool-search-field">
        <SearchIcon />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search tools"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-activedescendant={current < 0 ? undefined : rowId(current)}
          placeholder="Search tools"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(null);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
        />
      </div>
      <div ref={listRef} id={`${id}-list`} className={`tool-search-list${more ? ' more' : ''}`} role="listbox" aria-label="Tools" tabIndex={-1} onScroll={measureMore}>
        {sections.map((s) => (
          <div key={s.id} className="fly-section" role="group" aria-labelledby={`${id}-${s.id}`} data-section={s.id}>
            <div className="fly-heading" id={`${id}-${s.id}`} role="presentation">
              {s.title}
            </div>
            {s.entries.map((e) => {
              const i = index++;
              const chord = toolShortcut(e.toolId);
              return (
                <div key={e.key} className={`fly-row${i === current ? ' current' : ''}`}>
                  <button
                    id={rowId(i)}
                    type="button"
                    role="option"
                    aria-selected={i === current}
                    aria-keyshortcuts={chord?.join('+')}
                    className="fly-item"
                    data-entry={e.key}
                    title={e.label}
                    tabIndex={-1}
                    disabled={isDisabled(e)}
                    onPointerMove={() => setActive(i)}
                    onClick={(ev) => pick(e, ev.detail === 0)}
                  >
                    <span className="fly-icon">{icon(e)}</span>
                    <span className="fly-label">{e.label}</span>
                    {chord && (
                      // hidden from the accessible name: aria-keyshortcuts says it
                      <span className="fly-hint" aria-hidden="true">
                        {chord.map((key) => keyCap(key, IS_MAC)).join('+')}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {rows.length === 0 && (
        <div className="tool-search-none" role="status">
          No tools found
        </div>
      )}
    </div>
  );
}
