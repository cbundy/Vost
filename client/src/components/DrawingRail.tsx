import { flushSync } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { GLYPH_TOOLS, TOOLS } from './chart/tools';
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
import { keepable } from '../lib/drawingKeep';
import { eyeState, type HideTarget } from '../lib/hideMenu';
import type { ScopeKind } from '../lib/drawings';
import { IS_MAC } from '../lib/layoutKeys';
import { entryTip, entryTitle, magnetTitle, measureTip } from '../lib/railTooltip';
import { removeItems, type RemoveCounts, type RemoveKind } from '../lib/removeMenu';
import { keyCap } from '../lib/shortcuts';
import { DrawingFlyout } from './DrawingFlyout';
import { DrawingOptionsMenu } from './DrawingOptionsMenu';
import { HideMenu } from './HideMenu';
import { MagnetMenu } from './MagnetMenu';
import { RailTooltip, useRailSlot } from './RailTooltip';
import { OpenPanel, useLinger, usePanelOpen } from './railPanel';
import { RemoveMenu } from './RemoveMenu';
import { ToolSearchPanel } from './ToolSearchPanel';
import {
  CrossIcon,
  CursorIcon,
  DotIcon,
  EraserIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  MagnetIcon,
  RailChevronIcon,
  SlidersIcon,
  StayIcon,
  ToolSearchIcon,
  TrashIcon,
  UnlockIcon,
} from './DrawingIcons';

export type DrawingControls = {
  tool: string;
  /** How the cursor mode looks. */
  cursorKind: CursorKind;
  onPick: (entry: RailEntry) => void;
  /** A double-click: the entry's tool stays picked after each drawing. */
  onKeep: (entry: RailEntry) => void;
  /** Starred entry keys, in favourites-bar order. */
  favorites: readonly string[];
  onToggleFavorite: (key: string) => void;
  /** The last entry key used from each family. */
  lastTool: Readonly<Record<string, string>>;
  /** The tools last used, newest first: the tool search's Recent list. */
  recentTools: readonly string[];
  /** A counter the `;` key bumps: the tool search opens when it changes. */
  searchRequest: number;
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

/** The toggles under the magnet. */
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

/** A press held on a rail button opens its menu; the click that ends such a press is not a click. */
function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | null>(null);
  const longPressed = useRef(false);
  /** Like longPressed, but kept until the next press: a double-click is reported after its click. */
  const heldLast = useRef(false);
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
    /** Whether the last press was a long one. */
    wasLongPress: () => heldLast.current,
    handlers: {
      onPointerDown(e: React.PointerEvent) {
        if (e.button !== 0) return;
        longPressed.current = false;
        heldLast.current = false;
        clearTimer();
        timer.current = window.setTimeout(() => {
          timer.current = null;
          longPressed.current = true;
          heldLast.current = true;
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

/**
 * A glyph tool's first click opens its picker over the whole window, so the second press of a double-click lands on
 * the picker and no dblclick reaches the button. This takes that press, before the picker sees it and closes.
 * Returns `watch`, called on the first click.
 */
function useSecondPress(btnRef: React.RefObject<HTMLButtonElement | null>) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return (onSecond: () => void) => {
    stop.current?.();
    const onDown = (e: MouseEvent) => {
      const b = btnRef.current?.getBoundingClientRect();
      // detail is the browser's click count: 2 only within its double-click time and distance.
      if (e.button !== 0 || e.detail !== 2 || !b || e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) return;
      e.preventDefault();
      e.stopPropagation();
      onSecond();
    };
    window.addEventListener('mousedown', onDown, { capture: true, once: true });
    stop.current = () => window.removeEventListener('mousedown', onDown, { capture: true });
  };
}

/** The trash button: opens the Delete menu (click, or ArrowRight), also with nothing to remove, to show the zero counts. */
function RemoveButton({ c }: { c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [open, setOpen] = usePanelOpen('remove');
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
  }, [setOpen]);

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
  const [open, setOpen] = usePanelOpen('options');
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const openMenu = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) btnRef.current?.focus();
  }, [setOpen]);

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
  const [open, setOpen] = usePanelOpen('magnet');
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
  }, [setOpen]);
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
  const [open, setOpen] = usePanelOpen('hide');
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
  }, [setOpen]);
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
  const tip = measureTip();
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
function GroupButton({ group, c }: { group: RailGroup; c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const entry = groupEntry(group, c.lastTool);
  const pressed = groupPressed(group, c.tool);
  const [open, setOpen] = usePanelOpen(group.id);
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const tip = entryTip(entry, c, IS_MAC);

  const openFlyout = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };
  const press = useLongPress(openFlyout);
  const watchSecondPress = useSecondPress(btnRef);

  const close = useCallback(
    (restoreFocus: boolean) => {
      setOpen(false);
      if (restoreFocus) btnRef.current?.focus();
    },
    [setOpen],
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
        onClick={(e) => {
          if (press.swallowClick()) return;
          c.onPick(entry);
          if (e.detail === 1 && GLYPH_TOOLS.has(entry.toolId)) watchSecondPress(() => c.onKeep(entry));
        }}
        onDoubleClick={() => {
          if (!press.wasLongPress() && keepable(entry)) c.onKeep(entry);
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

/** The magnifier at the top of the rail: opens the tool search (click, ArrowRight, or the `;` key through `searchRequest`). */
function SearchButton({ c }: { c: DrawingControls }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [open, setOpen] = usePanelOpen('search');
  const linger = useLinger(open);
  const slot = useRailSlot(btnRef, open);
  const openPanel = () => {
    setAnchor(wrapRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };
  const close = useCallback(
    (restoreFocus: boolean) => {
      setOpen(false);
      if (restoreFocus) btnRef.current?.focus();
    },
    [setOpen],
  );
  const seen = useRef(c.searchRequest);
  useEffect(() => {
    if (c.searchRequest === seen.current) return;
    seen.current = c.searchRequest;
    openPanel();
  }, [c.searchRequest]);

  return (
    <div className="rail-group" ref={wrapRef} data-rail-group="search" style={slot.style} {...slot.slot}>
      <button
        ref={btnRef}
        type="button"
        className="ghost icon rail-btn"
        data-tip="Search tools"
        {...slot.trigger}
        aria-label="Search tools"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts=";"
        onClick={() => (open ? close(false) : openPanel())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            openPanel();
          }
        }}
      >
        <ToolSearchIcon />
      </button>
      <RailTooltip slot={slot} tip={{ label: 'Search tools', keys: [keyCap(';', IS_MAC)] }} />
      {anchor && linger.mounted && (
        <ToolSearchPanel
          key={linger.seq}
          closing={linger.closing}
          onGone={linger.gone}
          anchor={anchor}
          recentTools={c.recentTools}
          icon={entryIcon}
          isDisabled={(e) => entryDisabled(e, c)}
          onPick={c.onPick}
          onClose={close}
        />
      )}
    </div>
  );
}

/** The vertical rail at the chart's left edge: the tool search, one button per tool family with a flyout, then the measure and the switches. */
export function DrawingRail(c: DrawingControls) {
  const groups = railGroups();
  const openPanel = useState<string | null>(null);
  return (
    <OpenPanel.Provider value={openPanel}>
    <div className="drawing-rail" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      <SearchButton c={c} />
      {groups.map((g) => (
        <GroupButton key={g.id} group={g} c={c} />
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
    </OpenPanel.Provider>
  );
}
