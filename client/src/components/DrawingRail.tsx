import { flushSync } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TOOLS } from './chart/tools';
import {
  CURSOR,
  ERASER,
  entryPressed,
  groupEntry,
  groupPressed,
  MAGNET_MODES,
  MEASURE_ENTRY,
  railGroups,
  type CursorKind,
  type MagnetMode,
  type RailEntry,
  type RailGroup,
} from '../lib/drawingRail';
import { IMAGE_TOOL } from '../lib/drawingImages';
import { eyeState, HIDE_CHOICES, isHiding, type HideTarget } from '../lib/hideMenu';
import type { ScopeKind } from '../lib/drawings';
import { IS_MAC } from '../lib/layoutKeys';
import { entryTip, entryTitle, magnetTitle } from '../lib/railTooltip';
import { removeItems, type RemoveCounts, type RemoveKind } from '../lib/removeMenu';
import { DrawingFlyout } from './DrawingFlyout';
import { DrawingOptionsMenu, PhoneDrawingOptions } from './DrawingOptionsMenu';
import { HideMenu } from './HideMenu';
import { MagnetMenu } from './MagnetMenu';
import { RailTooltip, useRailSlot } from './RailTooltip';
import { useLinger } from './railPanel';
import { RemoveMenu } from './RemoveMenu';
import {
  CheckIcon,
  ChevronDownIcon,
  CrossIcon,
  CursorIcon,
  DotIcon,
  EraserIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  MagnetIcon,
  PencilIcon,
  RailChevronIcon,
  SlidersIcon,
  StarIcon,
  StayIcon,
  TrashIcon,
  UnlockIcon,
} from './DrawingIcons';

export type DrawingControls = {
  tool: string;
  /** How the cursor mode looks. */
  cursorKind: CursorKind;
  onPick: (entry: RailEntry) => void;
  /** Starred entry keys, in favourites-bar order. */
  favorites: readonly string[];
  onToggleFavorite: (key: string) => void;
  /** The last entry key used from each family. */
  lastTool: Readonly<Record<string, string>>;
  /** No data to draw on. */
  disabled: boolean;
  /** The server cannot store pictures right now (it is unreachable or its data folder is not writable): the Image tool is off. Absent: it can. */
  imagesOff?: boolean;
  magnet: boolean;
  onMagnet: () => void;
  magnetStrength: 'weak' | 'strong';
  /** Picks off, or on with a strength. */
  onMagnetMode: (m: MagnetMode) => void;
  /** Lock all drawings. */
  locked: boolean;
  onLocked: () => void;
  /** Stay in drawing mode. */
  stayMode: boolean;
  onStayMode: () => void;
  /** Hide all drawings. */
  hidden: boolean;
  /** Hide onchart indicators. */
  indicatorsHidden: boolean;
  /** What a click on the eye hides. */
  hideTarget: HideTarget;
  /** A click on the eye. */
  onEye: () => void;
  /** A choice picked in the eye's menu. */
  onHidePick: (target: HideTarget) => void;
  /** Draw by holding. */
  dragToPlace: boolean;
  onDragToPlace: () => void;
  holdStroke: boolean;
  onHoldStroke: () => void;
  /** Toolbar after drawing. */
  toolbarAfter: boolean;
  onToolbarAfter: () => void;
  /** Where new drawings show. */
  newScope: ScopeKind;
  onNewScope: (k: ScopeKind) => void;
  /** What the Remove menu's items would remove now; read on every render of the menu. */
  removeCounts: () => RemoveCounts;
  onRemove: (kind: RemoveKind) => void;
};

const LONG_PRESS_MS = 500;

/** The icon of a rail entry: a tool's own, or the cursor kinds and the eraser. */
export function entryIcon(e: RailEntry): ReactNode {
  if (e.key === ERASER) return <EraserIcon />;
  if (e.cursorKind === 'cross') return <CrossIcon />;
  if (e.cursorKind === 'dot') return <DotIcon />;
  if (e.cursorKind === 'arrow') return <CursorIcon />;
  return TOOLS.find((t) => t.id === e.toolId)?.icon ?? null;
}

/** Whether an entry cannot be picked now: every mode but the cursor kinds needs data and visible drawings. */
export function entryDisabled(e: RailEntry, c: Pick<DrawingControls, 'disabled' | 'hidden' | 'imagesOff'>): boolean {
  return e.toolId !== CURSOR && (c.disabled || c.hidden || (e.toolId === IMAGE_TOOL && !!c.imagesOff));
}

export { entryTitle };

/** The magnet's current mode. */
const magnetMode = (c: Pick<DrawingControls, 'magnet' | 'magnetStrength'>): MagnetMode => (c.magnet ? c.magnetStrength : 'off');

/** The eye's two hides and its target. */
const eyeFlags = (c: Pick<DrawingControls, 'indicatorsHidden' | 'hidden' | 'hideTarget'>) => ({ indicatorsHidden: c.indicatorsHidden, drawingsHidden: c.hidden, target: c.hideTarget });

/** The toggles under the magnet, on the rail and in the phone menu. */
function toggleList(c: DrawingControls) {
  return [
    { id: 'stay', label: 'Stay in drawing mode', icon: <StayIcon />, pressed: c.stayMode, onClick: c.onStayMode },
    { id: 'lock', label: 'Lock', icon: c.locked ? <LockIcon /> : <UnlockIcon />, pressed: c.locked, onClick: c.onLocked },
  ];
}

type Toggle = ReturnType<typeof toggleList>[number];

/** A switch on the rail, with its tooltip. */
function RailSwitch({ toggle }: { toggle: Toggle }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const slot = useRailSlot(btnRef);
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`ghost icon rail-btn${toggle.pressed ? ' active' : ''}`}
        data-tip={toggle.label}
        aria-label={toggle.label}
        aria-pressed={toggle.pressed}
        onClick={toggle.onClick}
        onPointerEnter={slot.trigger.onPointerEnter}
        onPointerLeave={slot.slot.onPointerLeave}
        onFocus={slot.trigger.onFocus}
        onBlur={slot.slot.onBlur}
      >
        {toggle.icon}
      </button>
      <RailTooltip slot={slot} tip={{ label: toggle.label, keys: [] }} />
    </>
  );
}

/** The eye's two hides in the phone menu: named, since one icon could not tell them apart. */
function renderPhoneHides(c: DrawingControls): ReactNode {
  return (
    <div className="menu-hides" role="group" aria-label="Hide">
      {HIDE_CHOICES.map((h) => {
        const on = isHiding(eyeFlags(c), h.target);
        return (
          <button key={h.target} type="button" className="fly-item opt-item" aria-pressed={on} onClick={() => c.onHidePick(h.target)}>
            <span className="opt-check">{on && <CheckIcon />}</span>
            <span className="fly-label">{h.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The switches in the phone menu. */
function renderPhoneToggles(c: DrawingControls): ReactNode {
  return toggleList(c).map((it) => (
    <button key={it.id} type="button" className={`ghost icon rail-btn${it.pressed ? ' active' : ''}`} title={it.label} aria-label={it.label} aria-pressed={it.pressed} onClick={it.onClick}>
      {it.icon}
    </button>
  ));
}

/** A press held on a rail button opens its menu; the click that ends such a press is not a click. */
function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | null>(null);
  const longPressed = useRef(false);
  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);
  return {
    /** Whether this click ends a long press. */
    swallowClick() {
      const swallow = longPressed.current;
      longPressed.current = false;
      return swallow;
    },
    handlers: {
      onPointerDown(e: React.PointerEvent) {
        if (e.button !== 0) return;
        longPressed.current = false;
        clearTimer();
        timer.current = window.setTimeout(() => {
          timer.current = null;
          longPressed.current = true;
          onLongPress();
        }, LONG_PRESS_MS);
      },
      onPointerUp: clearTimer,
      onPointerLeave: clearTimer,
      onPointerCancel: clearTimer,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    },
  };
}

/** The trash button: opens the Delete menu (click, or ArrowRight), also with nothing to remove, to show the zero counts. */
function RemoveButton({ c }: { c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [open, setOpen] = useState(false);
  /** A picked removal drops the menu at once, with no fade. */
  const [dropped, setDropped] = useState(false);
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const openMenu = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setDropped(false);
    setOpen(true);
  };
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) btnRef.current?.focus();
  }, []);

  return (
    <div className="rail-group" ref={wrapRef} data-rail-group="remove" style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className="ghost icon rail-btn"
        data-tip="Delete"
        {...slot.trigger}
        aria-label="Delete"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <TrashIcon />
      </button>
      <RailTooltip slot={slot} tip={{ label: 'Delete', keys: [] }} />
      {anchor && linger.mounted && !dropped && (
        <RemoveMenu
          key={linger.seq}
          anchor={anchor}
          items={removeItems(c.removeCounts())}
          onPick={(kind) => {
            flushSync(() => {
              setDropped(true); // the popover leaves the DOM before a confirm() opens
              close(true);
            });
            c.onRemove(kind);
          }}
          onClose={close}
          closing={linger.closing}
          onGone={linger.gone}
        />
      )}
    </div>
  );
}

/** The sliders button: opens the Drawing options menu (click, or ArrowRight). */
function OptionsButton({ c }: { c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [open, setOpen] = useState(false);
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const openMenu = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) btnRef.current?.focus();
  }, []);

  return (
    <div className="rail-group" ref={wrapRef} data-rail-group="options" style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className="ghost icon rail-btn"
        data-tip="Drawing options"
        {...slot.trigger}
        aria-label="Drawing options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <SlidersIcon />
      </button>
      <RailTooltip slot={slot} tip={{ label: 'Drawing options', keys: [] }} />
      {anchor && linger.mounted && (
        <DrawingOptionsMenu key={linger.seq} anchor={anchor} options={c} onPicked={() => close(true)} onClose={close} closing={linger.closing} onGone={linger.gone} />
      )}
    </div>
  );
}

/** The magnet: a toggle between off and the last strength, a chevron (or long press, ArrowRight) for the mode menu. */
function MagnetButton({ c }: { c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const mode = magnetMode(c);
  const [open, setOpen] = useState(false);
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const openMenu = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };
  const press = useLongPress(openMenu);
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) btnRef.current?.focus();
  }, []);
  const title = magnetTitle(mode);

  return (
    <div className="rail-group" ref={wrapRef} data-rail-group="magnet" style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className={`ghost icon rail-btn${c.magnet ? ' active' : ''}`}
        data-tip={title}
        aria-description={mode === 'off' ? undefined : title}
        {...slot.trigger}
        aria-label="Magnet"
        aria-pressed={c.magnet}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!press.swallowClick()) c.onMagnet();
        }}
        {...press.handlers}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <MagnetIcon mark={mode === 'off' ? undefined : mode} />
      </button>
      <button
        type="button"
        className="rail-chevron"
        aria-label="Open Magnet modes"
        {...slot.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openMenu())}
      >
        <RailChevronIcon />
      </button>
      <RailTooltip slot={slot} tip={{ label: title, keys: [] }} />
      {anchor && linger.mounted && (
        <MagnetMenu
          key={linger.seq}
          closing={linger.closing}
          onGone={linger.gone}
          anchor={anchor}
          mode={mode}
          onPick={(m) => {
            c.onMagnetMode(m);
            close(true);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}

/** The eye: hides its target or shows everything, a chevron (or long press, ArrowRight) for the menu of both hides. */
function HideButton({ c }: { c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [open, setOpen] = useState(false);
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const openMenu = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };
  const press = useLongPress(openMenu);
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) btnRef.current?.focus();
  }, []);
  const flags = eyeFlags(c);
  const eye = eyeState(flags);

  return (
    <div className="rail-group" ref={wrapRef} data-rail-group="hide" style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className={`ghost icon rail-btn${eye.pressed ? ' active' : ''}`}
        data-tip={eye.tip}
        {...slot.trigger}
        aria-label={eye.label}
        aria-pressed={eye.pressed}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!press.swallowClick()) c.onEye();
        }}
        {...press.handlers}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        {eye.icon === 'eye' ? <EyeIcon /> : <EyeOffIcon />}
      </button>
      <button
        type="button"
        className="rail-chevron"
        aria-label="Open Hide options"
        {...slot.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openMenu())}
      >
        <RailChevronIcon />
      </button>
      <RailTooltip slot={slot} tip={{ label: eye.tip, keys: [] }} />
      {anchor && linger.mounted && (
        <HideMenu
          key={linger.seq}
          closing={linger.closing}
          onGone={linger.gone}
          anchor={anchor}
          flags={flags}
          onPick={(target) => {
            c.onHidePick(target);
            close(true);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}

/** The measure: a plain button that picks it. */
function MeasureButton({ c }: { c: DrawingControls }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const slot = useRailSlot(btnRef);
  const pressed = entryPressed(MEASURE_ENTRY, c.tool, c.cursorKind);
  const tip = entryTip(MEASURE_ENTRY, c, IS_MAC);
  return (
    <div className="rail-group" data-rail-group="measure" style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className={`ghost icon rail-btn${pressed ? ' active' : ''}`}
        data-tip={tip.label}
        {...slot.trigger}
        aria-label={MEASURE_ENTRY.label}
        aria-pressed={pressed}
        disabled={entryDisabled(MEASURE_ENTRY, c)}
        onClick={() => c.onPick(MEASURE_ENTRY)}
      >
        {entryIcon(MEASURE_ENTRY)}
      </button>
      <RailTooltip slot={slot} tip={tip} />
    </div>
  );
}

/** One family on the rail: the button of its last tool, a chevron and, when open, the flyout. */
function GroupButton({ group, c, open, onOpen, onClose }: { group: RailGroup; c: DrawingControls; open: boolean; onOpen: () => void; onClose: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const entry = groupEntry(group, c.lastTool);
  const pressed = groupPressed(group, c.tool);
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const tip = entryTip(entry, c, IS_MAC);

  const openFlyout = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    onOpen();
  };
  const press = useLongPress(openFlyout);

  const close = useCallback(
    (restoreFocus: boolean) => {
      onClose();
      if (restoreFocus) btnRef.current?.focus();
    },
    [onClose],
  );

  return (
    <div className="rail-group" ref={wrapRef} data-rail-group={group.id} style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className={`ghost icon rail-btn${pressed ? ' active' : ''}`}
        data-tip={tip.label}
        aria-description={tip.label === entry.label ? undefined : tip.label}
        {...slot.trigger}
        aria-label={entry.label}
        aria-pressed={pressed}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={entryDisabled(entry, c)}
        onClick={() => {
          if (!press.swallowClick()) c.onPick(entry);
        }}
        {...press.handlers}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            openFlyout();
          }
        }}
      >
        {entryIcon(entry)}
      </button>
      <button
        type="button"
        className="rail-chevron"
        aria-label={`Open ${group.label} tools`}
        {...slot.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openFlyout())}
      >
        <RailChevronIcon />
      </button>
      <RailTooltip slot={slot} tip={tip} />
      {anchor && linger.mounted && (
        <DrawingFlyout
          key={linger.seq}
          closing={linger.closing}
          onGone={linger.gone}
          group={group}
          anchor={anchor}
          icon={entryIcon}
          isPressed={(e) => entryPressed(e, c.tool, c.cursorKind)}
          isDisabled={(e) => entryDisabled(e, c)}
          favorites={c.favorites}
          onPick={(e) => {
            c.onPick(e);
            close(true);
          }}
          onToggleFavorite={c.onToggleFavorite}
          onClose={close}
        />
      )}
    </div>
  );
}

/** The vertical rail at the chart's left edge: one button per tool family with a flyout, then the measure and the switches. */
export function DrawingRail(c: DrawingControls) {
  const groups = railGroups();
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="drawing-rail" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      {groups.map((g) => (
        <GroupButton key={g.id} group={g} c={c} open={openId === g.id} onOpen={() => setOpenId(g.id)} onClose={() => setOpenId((cur) => (cur === g.id ? null : cur))} />
      ))}
      <div className="rail-divider" role="separator" />
      <MeasureButton c={c} />
      <MagnetButton c={c} />
      {toggleList(c).map((t) => (
        <RailSwitch key={t.id} toggle={t} />
      ))}
      <HideButton c={c} />
      <OptionsButton c={c} />
      <div className="rail-divider" role="separator" />
      <RemoveButton c={c} />
    </div>
  );
}

/** Below 600px the rail is hidden; this button opens the same families, as collapsible sections, in a popover. */
export function DrawingMenu(c: DrawingControls) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const groups = railGroups();

  useEffect(() => {
    if (!open) return;
    // pointerdown, not mousedown: the chart eats mousedown while a draw press is claimed.
    const onDown = (ev: PointerEvent) => {
      if (!wrapRef.current?.contains(ev.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  /** The popover's offset from its wrapper: its left edge sits 8px from the screen's (the toolbar clips nothing but is not at the edge). */
  const [shift, setShift] = useState({ left: 0, maxHeight: 0 });
  const toggleMenu = () => {
    if (!open) {
      const r = wrapRef.current?.getBoundingClientRect();
      if (r) setShift({ left: 8 - r.left, maxHeight: window.innerHeight - r.bottom - 14 });
    }
    if (!open) setExpanded(new Set(groups.filter((g) => groupPressed(g, c.tool)).map((g) => g.id)));
    setOpen((v) => !v);
  };

  const renderRow = (e: RailEntry) => {
    const fav = c.favorites.includes(e.key);
    const on = entryPressed(e, c.tool, c.cursorKind);
    return (
      <div key={e.key} className="fly-row">
        <button
          type="button"
          className={`fly-item${on ? ' active' : ''}`}
          title={entryTitle(e, c)}
          aria-label={e.label}
          aria-pressed={on}
          disabled={entryDisabled(e, c)}
          onClick={() => {
            setOpen(false);
            c.onPick(e);
          }}
        >
          <span className="fly-icon">{entryIcon(e)}</span>
          <span className="fly-label">{e.label}</span>
        </button>
        <button
          type="button"
          className={`fly-star${fav ? ' on' : ''}`}
          aria-label={`Favorite ${e.label}`}
          aria-pressed={fav}
          title={fav ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => c.onToggleFavorite(e.key)}
        >
          <StarIcon filled={fav} />
        </button>
      </div>
    );
  };

  return (
    <div
      className="drawing-menu"
      ref={wrapRef}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          btnRef.current?.focus();
        }
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className="ghost icon"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Drawing tools"
        title="Drawing tools"
        onClick={toggleMenu}
      >
        <PencilIcon />
      </button>
      {open && (
        <div className="drawing-menu-pop" role="group" aria-label="Drawing tools menu" style={{ left: shift.left, maxHeight: shift.maxHeight }}>
          {groups.map((g) => {
            const isOpen = expanded.has(g.id);
            return (
              <div key={g.id} className="menu-group">
                <button
                  type="button"
                  className={`menu-group-head${groupPressed(g, c.tool) ? ' active' : ''}`}
                  aria-expanded={isOpen}
                  aria-controls={`menu-group-${g.id}`}
                  onClick={() =>
                    setExpanded((cur) => {
                      const next = new Set(cur);
                      if (next.has(g.id)) next.delete(g.id);
                      else next.add(g.id);
                      return next;
                    })
                  }
                >
                  <span>{g.label}</span>
                  <ChevronDownIcon />
                </button>
                {isOpen && (
                  <div id={`menu-group-${g.id}`} className="menu-group-body">
                    {g.sections.map((s) => (
                      <div key={s.title || g.id} className="menu-section" role="group" aria-label={s.title || undefined}>
                        {s.title && (g.sections.length > 1 || s.title !== g.label) ? <div className="fly-heading">{s.title}</div> : null}
                        {s.entries.map(renderRow)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {renderRow(MEASURE_ENTRY)}
          <div className="rail-divider" role="separator" />
          <div className="menu-switches">{renderPhoneToggles(c)}</div>
          {renderPhoneHides(c)}
          <PhoneDrawingOptions options={c} />
          <div className="menu-remove" role="group" aria-label="Delete">
            {removeItems(c.removeCounts()).map((it) => (
              <button
                key={it.kind}
                type="button"
                className="fly-item"
                disabled={it.disabled}
                onClick={() => {
                  flushSync(() => setOpen(false)); // the popover leaves the DOM before a confirm() opens
                  c.onRemove(it.kind);
                }}
              >
                <span className="fly-label">{it.label}</span>
              </button>
            ))}
          </div>
          <div className="menu-magnet" role="radiogroup" aria-label="Magnet">
            <div className="fly-heading">Magnet</div>
            {MAGNET_MODES.map((m) => {
              const on = magnetMode(c) === m.mode;
              return (
                <button key={m.mode} type="button" role="radio" aria-checked={on} className={`fly-item${on ? ' active' : ''}`} onClick={() => c.onMagnetMode(m.mode)}>
                  <span className="fly-label">{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
