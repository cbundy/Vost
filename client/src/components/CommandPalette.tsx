/**
 * The command palette (still 0224 of docs/spikes/openmarket-video): one box that finds and runs markets, drawing
 * tools, settings, layouts and actions. The list is `lib/commands.ts`. The keyboard stays with it while it is open.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { buildCommands, marketCommand, paletteSections, COMMAND_GROUPS, type Command, type CommandActions, type CommandSection, type CommandSource } from '../lib/commands';
import { allEntries } from '../lib/drawingRail';
import { IS_MAC } from '../lib/layoutKeys';
import { searchAll, SEARCH_DELAY_MS, type SearchRow } from '../lib/providers/searchAll';
import { keyCap } from '../lib/shortcuts';
import { useStore } from '../state/store';
import { useChart } from '../state/chartContext';
import { entryIcon } from './DrawingRail';
import { AlarmIcon, ChartsIcon, ChatIcon, IndicatorIcon, LayersIcon, NotesIcon, ReplayIcon, SearchIcon, GearIcon } from './Icons';
import { SETTINGS_PAGES } from './SettingsDialog';

const TOOL_ENTRIES = new Map(allEntries().map((e) => [e.key, e]));

function commandIcon(c: Command): ReactNode {
  const [source, key] = [c.id.slice(0, c.id.indexOf(':')), c.id.slice(c.id.indexOf(':') + 1)];
  if (source === 'tool') {
    const entry = TOOL_ENTRIES.get(key);
    return entry && entryIcon(entry);
  }
  if (source === 'page') return SETTINGS_PAGES.find((p) => p.id === key)?.icon;
  if (source === 'market') return <IndicatorIcon />;
  if (source === 'layout') return <LayersIcon />;
  if (source === 'toggle') return <ChartsIcon />;
  if (key === 'alerts') return <AlarmIcon />;
  if (key === 'replay') return <ReplayIcon />;
  if (key === 'pine') return <span className="palette-braces">{'{ }'}</span>;
  if (key === 'settings') return <GearIcon />;
  if (key === 'assistant' || c.id === 'ask') return <ChatIcon />;
  return <NotesIcon />;
}

/** The markets the search has for the typed text, and whether it is still asking. */
function useMarketSearch(text: string, providerId: string): { rows: SearchRow[]; searching: boolean } {
  const [found, setFound] = useState<{ text: string; rows: SearchRow[]; done: boolean } | null>(null);
  useEffect(() => {
    if (!text) return;
    const ctl = new AbortController();
    const hear = (rows: SearchRow[], done: boolean) => {
      if (!ctl.signal.aborted) setFound({ text, rows, done });
    };
    const timer = setTimeout(() => {
      searchAll(text, providerId, ctl.signal, (r) => hear(r.rows, false)).then(
        (r) => hear(r.rows, true),
        () => hear([], true),
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [text, providerId]);
  const current = found?.text === text ? found : null;
  return { rows: current?.rows ?? [], searching: text !== '' && !current?.done };
}

export function CommandPalette({ actions, onClose }: { actions: CommandActions; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const providerId = useChart((s) => s.providerId);
  const symbol = useChart((s) => s.symbol);
  const replay = useChart((s) => s.replay != null);
  const canReplay = useChart((s) => s.candles.length >= 3);
  const tape = useChart((s) => s.tape);
  const watchlists = useStore((s) => s.watchlists);
  const favoriteTools = useStore((s) => s.drawingFavorites);
  const layouts = useStore((s) => s.savedLayouts);
  // The switches read these through `settings()`: subscribed so that they redraw.
  useStore((s) => s.barCountdown);
  useStore((s) => s.highLowLabels);
  useStore((s) => s.drawByHoldingIntro);

  const list = watchlists.lists.find((l) => l.id === watchlists.activeListId);
  const source: CommandSource = {
    markets: [{ providerId, symbol }, ...(list?.sections.flatMap((s) => s.items) ?? [])],
    favoriteTools,
    layouts,
    chart: { replay, canReplay, tape },
    settings: useStore.getState,
    actions,
  };
  // The current symbol has no name of its own: the watchlist's, when it holds it.
  const named = source.markets.find((m, i) => i > 0 && m.providerId === providerId && m.symbol === symbol);
  if (named) source.markets = [named, ...source.markets.slice(1)];

  const text = query.trim();
  const found = useMarketSearch(text, providerId);
  const sections = paletteSections(
    text,
    buildCommands(source),
    found.rows.map((r) => marketCommand(r, actions)),
    found.searching,
    actions,
  );
  const rows = sections.flatMap((s) => s.commands);
  const active = Math.min(index, rows.length - 1);

  const pick = (c: Command) => {
    if (c.kind === 'toggle') return c.run();
    // Closed first, so that the focus it gives back does not undo where the command puts it.
    onClose();
    c.run();
  };

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.key === 'F1') return;
    // No chart, layout, drawing or dialog key acts while the palette is open, wherever the focus is.
    e.stopPropagation();
    if (e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length > 0) setIndex((active + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat && rows[active]) pick(rows[active]);
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', listen, true);
    inputRef.current?.focus();
    return () => window.removeEventListener('keydown', listen, true);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // The first row shows its section's header too.
    if (active <= 0) el.scrollTop = 0;
    else el.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, text]);

  let n = 0;
  const renderSection = (section: CommandSection) => (
    <div key={section.title} role="group" aria-label={section.title || 'Assistant'}>
      {section.title && (
        <div className="palette-head" aria-hidden="true">
          {section.title}
          {text && <span className="palette-count">{section.commands.length}</span>}
        </div>
      )}
      {section.commands.map((c) => {
        const i = n++;
        const on = c.kind === 'toggle' && c.isOn();
        return (
          <div
            key={c.id}
            id={`palette-option-${i}`}
            role="option"
            aria-selected={i === active}
            aria-checked={c.kind === 'toggle' ? on : undefined}
            className="palette-row"
            onMouseMove={() => i !== active && setIndex(i)}
            onClick={() => pick(c)}
          >
            <span className="palette-icon" aria-hidden="true">
              {commandIcon(c)}
            </span>
            <span className="palette-text">
              <span className="palette-label">{c.label}</span>
              {c.detail && <span className="palette-detail">{c.detail}</span>}
            </span>
            {c.kind === 'toggle' ? (
              <span className={`palette-toggle${on ? ' on' : ''}`} aria-hidden="true">
                {on ? 'ON' : 'OFF'}
                <span className="palette-dot" />
              </span>
            ) : (
              c.verb && <span className="palette-verb">{c.verb}</span>
            )}
          </div>
        );
      })}
    </div>
  );
  return (
    <div
      className="modal-overlay palette-overlay"
      onMouseDown={(e) => {
        // The focus stays in the input (the list's own scrollbar still drags).
        if (e.target !== inputRef.current && e.target !== listRef.current) e.preventDefault();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-search">
          <SearchIcon />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search or ask anything"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={active >= 0 ? `palette-option-${active}` : undefined}
            placeholder="Search or ask anything"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
          />
          <kbd className="kbd">{keyCap('Mod', IS_MAC)} K</kbd>
        </div>
        <div className="palette-panel">
          <div className="palette-list" id="palette-list" role="listbox" aria-label="Results" ref={listRef}>
            {text ? (
              sections.map(renderSection)
            ) : (
              // The empty view as at still 0224: the markets beside everything else, which a long watchlist would push out of sight.
              <div className="palette-columns" role="presentation">
                <div role="presentation">{sections.filter((x) => x.title === COMMAND_GROUPS.market).map(renderSection)}</div>
                <div role="presentation">{sections.filter((x) => x.title !== COMMAND_GROUPS.market).map(renderSection)}</div>
              </div>
            )}
            {found.searching && <div className="palette-note">Searching markets…</div>}
          </div>
          <div className="palette-foot">
            <span>
              <kbd className="kbd">↑</kbd>
              <kbd className="kbd">↓</kbd>
              Move
            </span>
            <span>
              <kbd className="kbd">↵</kbd>
              Open
            </span>
            <span>
              <kbd className="kbd">esc</kbd>
              Close
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
