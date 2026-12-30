import { useEffect, useRef, useState, type ReactNode } from 'react';
import { activeMarket, currentEntry, openTabs, recent, search } from '../lib/savedLayouts';
import { useTopKeydown } from '../lib/useDialogKeys';
import { leaveLayout, useLayoutUi, type LayoutDialog } from '../state/layoutUi';
import { layoutSnapshot, useStore } from '../state/store';
import { IS_MAC } from '../lib/layoutKeys';
import { ChevronDownIcon, CompassIcon, LayoutsIcon, ListIcon, PlusIcon, SearchIcon, UploadIcon } from './Icons';

const SAVE_HINT = IS_MAC ? 'Cmd + S' : 'Ctrl + S';

/**
 * The layouts button with its menu: search, the open tabs, new, save as template, open, templates, then save,
 * autosave, copy, rename, download and the recent ones. It sits in the top bar. Beside the tab strip it is an icon;
 * without one (`named`, a phone) it shows the current layout's name.
 */
export function LayoutMenu({ named }: { named: boolean }) {
  const saved = useStore((s) => s.savedLayouts);
  const dirty = useStore((s) => s.layoutDirty);
  const saveLayout = useStore((s) => s.saveLayout);
  const setAutosave = useStore((s) => s.setAutosave);
  const openLayout = useStore((s) => s.openLayout);
  const setDialog = useLayoutUi((s) => s.setDialog);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const name = currentEntry(saved)?.name ?? 'Unnamed';
  const unsaved = !saved.autosave && dirty;
  const searching = query.trim() !== '';
  const listed = searching ? search(saved, query).filter((l) => l.id !== saved.currentId) : recent(saved);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev: MouseEvent) => {
      if (!wrapRef.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    setOpen(false);
    btnRef.current?.focus();
  });

  const done = () => setOpen(false);
  const go = (id: string) => {
    done();
    leaveLayout(() => openLayout(id));
  };
  const item = (label: string, onClick: () => void, { icon, hint }: { icon?: ReactNode; hint?: ReactNode } = {}) => (
    <button role="menuitem" className="lm-item" onClick={onClick}>
      <span className="lm-label">
        <span className="lm-icon">{icon}</span>
        {label}
      </span>
      {hint}
    </button>
  );
  const pick = (kind: Exclude<NonNullable<LayoutDialog>['kind'], 'unsaved'>) => () => {
    done();
    setDialog({ kind });
  };

  return (
    <div className="layout-name-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        className="ghost layout-name-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={named ? `Layout: ${name}` : 'Layouts'}
        title={!named ? 'Layouts' : unsaved ? `${name} (unsaved changes)` : name}
        onClick={() => {
          setQuery('');
          setOpen((v) => !v);
        }}
      >
        {named ? (
          <>
            <span className="layout-name">{name}</span>
            {unsaved && <span className="layout-unsaved" role="img" aria-label="Unsaved changes" />}
            <span className="layout-chevron" aria-hidden="true">
              ▾
            </span>
          </>
        ) : (
          <>
            <LayoutsIcon />
            <ChevronDownIcon />
          </>
        )}
      </button>
      {open && (
        <div className="lm-menu" role="menu" aria-label="Layout">
          <label className="lm-search">
            <SearchIcon />
            <input
              type="search"
              placeholder="Search layouts"
              aria-label="Search layouts"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !searching || listed.length === 0) return;
                e.preventDefault();
                go(listed[0].id);
              }}
            />
          </label>
          <div className="lm-heading">Open tabs</div>
          {openTabs(saved).map((l) => {
            const current = l.id === saved.currentId;
            return (
              <button
                key={l.id}
                role="menuitem"
                className={`lm-item lm-tab${current ? ' lm-current' : ''}`}
                aria-current={current || undefined}
                onClick={() => (current ? done() : go(l.id))}
              >
                <span className="lm-recent-name">{l.name}</span>
                {/* The current one from the charts as they are now: with autosave off its saved entry can lag behind them. */}
                <span className="lm-sub">{activeMarket(current ? layoutSnapshot(useStore.getState()) : l.layout)}</span>
              </button>
            );
          })}
          {item('New layout...', pick('create'), { icon: <PlusIcon /> })}
          {item('Save as template...', pick('template'), { icon: <UploadIcon /> })}
          {item('Open layout...', pick('open'), { icon: <ListIcon />, hint: <kbd className="lm-hint lm-key">.</kbd> })}
          {item('Templates...', pick('templates'), { icon: <CompassIcon /> })}
          <div className="lm-sep" role="separator" />
          {item(
            'Save layout',
            () => {
              saveLayout();
              done();
            },
            { hint: <span className="lm-hint">{SAVE_HINT}</span> },
          )}
          <div className="lm-row">
            <span className="lm-label">
              <span className="lm-icon" />
              <span id="lm-autosave">Autosave</span>
            </span>
            <button type="button" role="switch" className="switch" aria-checked={saved.autosave} aria-labelledby="lm-autosave" onClick={() => setAutosave(!saved.autosave)} />
          </div>
          <div className="lm-sep" role="separator" />
          {item('Make a copy...', pick('copy'))}
          {item('Rename...', pick('rename'))}
          {item('Download chart data...', pick('download'))}
          {(searching || listed.length > 0) && (
            <>
              <div className="lm-sep" role="separator" />
              <div className="lm-heading">{searching ? 'Search results' : 'Recently used'}</div>
              {listed.length === 0 && <div className="lm-empty">No layouts found</div>}
              {listed.map((l) => (
                <button key={l.id} role="menuitem" className="lm-item lm-recent" onClick={() => go(l.id)}>
                  <span className="lm-recent-name">{l.name}</span>
                  <span className="lm-sub">{activeMarket(l.layout)}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
