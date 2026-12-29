import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useActiveDrawings } from './chart/activeDrawings';
import { getTool } from './chart/tools';
import { EyeIcon, EyeOffIcon, GearIcon, LocateIcon, LockIcon, TrashIcon, UnlockIcon } from './DrawingIcons';
import { CloseIcon } from './Icons';
import { ObjectProperties } from './ObjectProperties';
import { indicatorName } from './indicatorName';
import { drawingLabel, editDrawing } from './drawingObject';
import { getProvider } from '../lib/providers';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import type { Drawing } from '../lib/drawings';

/** Pointer travel before a press on a row becomes a drag. */
const DRAG_PX = 4;
/** How long a row click waits before it opens the properties, so a double-click can rename instead. */
const OPEN_AFTER_MS = 350;

type Drag = { id: string; x: number; y: number; moving: boolean };
type Drop = { id: string; after: boolean };

/** The chart's symbol with its feed, then one row per indicator. */
function Sources() {
  const symbol = useChart((s) => s.symbol);
  const providerId = useChart((s) => s.providerId);
  const activeDatasetId = useChart((s) => s.activeDatasetId);
  const dataset = useStore((s) => s.datasets.find((d) => d.id === activeDatasetId));
  const indicators = useChart((s) => s.indicators);
  const pineRuns = useChart((s) => s.pineRuns);
  const updateIndicator = useChart((s) => s.updateIndicator);
  return (
    <>
      <h3 className="object-group">Sources</h3>
      <div role="list" aria-label="Sources" className="object-list">
        <div role="listitem" className="object-source">
          <span className="object-name">{dataset?.name ?? symbol}</span>
          <span className="object-feed">{activeDatasetId ? 'Local library' : getProvider(providerId).name}</span>
        </div>
        {indicators.map((spec) => {
          const name = indicatorName(spec, pineRuns[spec.id]?.result?.declaration.title);
          const verb = spec.visible ? 'Hide' : 'Show';
          return (
            <div role="listitem" className={`object-source indicator${spec.visible ? '' : ' dim'}`} key={spec.id}>
              <span className="object-name" title={name}>
                {name}
              </span>
              <span className="object-actions">
                <button type="button" className="ghost icon object-keep" aria-label={`${verb} ${name}`} title={verb} aria-pressed={!spec.visible} onClick={() => updateIndicator(spec.id, { visible: !spec.visible })}>
                  {spec.visible ? <EyeIcon /> : <EyeOffIcon />}
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

/**
 * The Objects panel: the active chart's sources and its drawings, top-most first (select, locate, delete, lock, open
 * the settings, hide, rename and drag to a new place in the paint order). Selecting exactly one drawing shows its
 * properties. Every edit goes through the chart's own actions, so it is one step in that chart's undo history.
 */
export function ObjectTree({ onCloseDrawer }: { onCloseDrawer?: () => void }) {
  const entry = useActiveDrawings();
  const [editing, setEditing] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [open, setOpen] = useState<{ owner: object; id: string } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const justDragged = useRef(false);

  const known = entry ? entry.drawings.filter((d) => !!getTool(d.tool)) : [];
  const rows = [...known].reverse();
  const selected = new Set(entry?.selected ?? []);
  const off = new Set(entry?.offTimeframe ?? []);

  /* The properties open when the selection becomes exactly one drawing; a row click waits (see OPEN_AFTER_MS). */
  const owner = entry?.owner;
  const selection = entry?.selected.join() ?? '';
  const seen = useRef({ owner, selection });
  /** The selection a row click is about to make: the click opens the properties itself. */
  const fromRow = useRef<string | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelOpen = () => clearTimeout(pending.current);
  useEffect(() => () => clearTimeout(pending.current), []);
  useLayoutEffect(() => {
    const last = seen.current;
    if (last.owner === owner && last.selection === selection) return;
    seen.current = { owner, selection };
    const clicked = fromRow.current === selection;
    fromRow.current = null;
    const sameChart = last.owner === owner;
    if (sameChart && clicked) return;
    cancelOpen();
    setOpen(sameChart && entry && entry.selected.length === 1 ? { owner: entry.owner, id: entry.selected[0] } : null);
  }, [owner, selection, entry]);

  const shown = open && entry && open.owner === entry.owner && entry.selected.length === 1 && entry.selected[0] === open.id ? known.find((d) => d.id === open.id) : undefined;
  if (entry && shown) return <ObjectProperties key={shown.id} drawing={shown} actions={entry.actions} onBack={() => setOpen(null)} onCloseDrawer={onCloseDrawer} />;

  const pick = (e: ReactMouseEvent, d: Drawing) => {
    if (justDragged.current || !entry || entry.hidden || d.hidden === true) return;
    const ids = e.shiftKey ? (selected.has(d.id) ? [...selected].filter((x) => x !== d.id) : [...selected, d.id]) : [d.id];
    cancelOpen();
    setOpen(null);
    if (ids.join() !== selection) fromRow.current = ids.join();
    entry.actions.selectIds(ids);
    if (ids.length === 1) pending.current = setTimeout(() => setOpen({ owner: entry.owner, id: ids[0] }), OPEN_AFTER_MS);
  };

  const dropAt = (x: number, y: number): Drop | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-row-id]');
    if (!el?.dataset.rowId) return null;
    const r = el.getBoundingClientRect();
    return { id: el.dataset.rowId, after: y > r.top + r.height / 2 };
  };

  const onDown = (e: ReactPointerEvent<HTMLElement>, d: Drawing) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button,input')) return;
    dragRef.current = { id: d.id, x: e.clientX, y: e.clientY, moving: false };
  };
  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    const g = dragRef.current;
    if (!g) return;
    if (!g.moving) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < DRAG_PX) return;
      g.moving = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragId(g.id);
    }
    const t = dropAt(e.clientX, e.clientY);
    setDrop(t && t.id !== g.id ? t : null);
  };
  const end = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const g = dragRef.current;
    dragRef.current = null;
    if (!g?.moving) return;
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 0);
    const t = commit ? dropAt(e.clientX, e.clientY) : null;
    setDrop(null);
    setDragId(null);
    if (!t || t.id === g.id || !entry) return;
    // Target index among the other drawings; a row shown above another paints above it (after = higher paint index).
    const rest = entry.drawings.filter((d) => d.id !== g.id);
    const at = rest.findIndex((d) => d.id === t.id);
    if (at < 0) return;
    entry.actions.moveTo(g.id, t.after ? at : at + 1);
  };

  const commitName = (id: string, name: string) => {
    setEditing(null);
    entry?.actions.rename(id, name);
  };

  const picked = rows.filter((d) => selected.has(d.id));
  const allLocked = picked.every((d) => d.locked === true);

  return (
    <section className="sidebar-section object-tree" style={{ borderBottom: 'none' }}>
      <div className="sidebar-title">
        <span>Objects</span>
      </div>
      <Sources />
      <h3 className="object-group">
        <span>Drawings</span>
        <span className="badge">{rows.length}</span>
      </h3>
      {entry?.hidden && <div className="sidebar-empty object-tree-note">All drawings are hidden. Turn off Hide all in the drawing rail to use the list.</div>}
      {rows.length === 0 ? (
        <div className="sidebar-empty">No drawings on this chart</div>
      ) : (
        <div role="list" aria-label="Drawings" className="object-list">
          {rows.map((d) => {
            const name = drawingLabel(d);
            const tool = getTool(d.tool)!;
            const hidden = d.hidden === true;
            const locked = d.locked === true;
            const cls = ['object-row', selected.has(d.id) && 'selected', (hidden || off.has(d.id)) && 'dim', dragId === d.id && 'dragging', drop?.id === d.id && (drop.after ? 'drop-after' : 'drop-before')]
              .filter(Boolean)
              .join(' ');
            return (
              <div
                key={d.id}
                role="listitem"
                className={cls}
                data-row-id={d.id}
                aria-selected={selected.has(d.id)}
                title={hidden ? 'Hidden' : off.has(d.id) ? 'Not shown on this timeframe' : undefined}
                onPointerDown={(e) => onDown(e, d)}
                onPointerMove={onMove}
                onPointerUp={(e) => end(e, true)}
                onPointerCancel={(e) => end(e, false)}
                onClick={(e) => pick(e, d)}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('button,input')) return;
                  cancelOpen();
                  setEditing(d.id);
                }}
              >
                <span className="object-icon" aria-hidden="true">
                  {tool.icon}
                </span>
                {editing === d.id ? (
                  <input
                    className="object-name-input"
                    aria-label="Name"
                    autoFocus
                    defaultValue={d.name ?? ''}
                    placeholder={tool.label}
                    maxLength={60}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitName(d.id, e.currentTarget.value);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditing(null);
                      }
                    }}
                    onBlur={(e) => {
                      if (editing === d.id) commitName(d.id, e.currentTarget.value);
                    }}
                  />
                ) : (
                  <span className="object-name">{name}</span>
                )}
                {/* A click on a row button is that button's alone, never a pick of the row. */}
                <span className="object-actions" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="ghost icon" aria-label={`Locate ${name}`} title="Locate" disabled={tool.paneAnchored} onClick={() => entry!.actions.locate(d.id)}>
                    <LocateIcon />
                  </button>
                  <button type="button" className="ghost icon" aria-label={`Delete ${name}`} title="Delete" onClick={() => entry!.actions.remove([d.id])}>
                    <TrashIcon />
                  </button>
                  <button type="button" className={`ghost icon${locked ? ' object-keep' : ''}`} aria-label={`${locked ? 'Unlock' : 'Lock'} ${name}`} title={locked ? 'Unlock' : 'Lock'} aria-pressed={locked} onClick={() => entry!.actions.toggleLock([d.id])}>
                    {locked ? <LockIcon /> : <UnlockIcon />}
                  </button>
                  <button type="button" className="ghost icon" aria-label={`Settings for ${name}`} title="Settings" disabled={!tool.settings && !tool.text} onClick={() => editDrawing(entry!.actions, d, onCloseDrawer)}>
                    <GearIcon />
                  </button>
                  <button type="button" className="ghost icon object-keep" aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`} title={hidden ? 'Show' : 'Hide'} aria-pressed={hidden} onClick={() => entry!.actions.toggleHidden(d.id)}>
                    {hidden ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      )}
      {entry && picked.length > 1 && (
        <div className="object-selection" role="toolbar" aria-label="Selection">
          <span className="object-selection-count">{picked.length} selected</span>
          <button type="button" className="ghost icon" aria-label="Hide selection" title="Hide" onClick={() => entry.actions.setHidden(picked.map((d) => d.id), true)}>
            <EyeOffIcon />
          </button>
          <button type="button" className="ghost icon" aria-label={`${allLocked ? 'Unlock' : 'Lock'} selection`} title={allLocked ? 'Unlock' : 'Lock'} aria-pressed={allLocked} onClick={() => entry.actions.toggleLock(picked.map((d) => d.id))}>
            {allLocked ? <LockIcon /> : <UnlockIcon />}
          </button>
          <button type="button" className="ghost icon" aria-label="Delete selection" title="Delete" onClick={() => entry.actions.remove(picked.map((d) => d.id))}>
            <TrashIcon />
          </button>
          <button type="button" className="ghost icon" aria-label="Clear selection" title="Clear selection" onClick={() => entry.actions.selectIds([])}>
            <CloseIcon />
          </button>
        </div>
      )}
    </section>
  );
}
