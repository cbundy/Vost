/** Pure size math for the two resizable panes (sidebar width, bottom dock height). */

export const SIDEBAR_DEFAULT = 264;
export const SIDEBAR_MIN = 200;
/** The sidebar may take at most this share of the viewport width (never below SIDEBAR_MIN). */
export const SIDEBAR_MAX_RATIO = 0.4;

export const PINE_DEFAULT = 440;
export const PINE_MIN = 320;
/** The chart keeps at least this much width beside the Pine pane. */
export const CHART_MIN_WIDTH = 360;
/** The side rail's width (the CSS uses the same number). */
export const RAIL_WIDTH = 40;

export const DOCK_DEFAULT = 320;
/** The dock's tab strip: the smallest the dock can be. */
export const DOCK_MIN = 42;
/** Dragging the dock below this height collapses it. */
export const DOCK_COLLAPSE_BELOW = DOCK_MIN + 24;
/** The chart area always keeps at least this much height. */
export const CHART_MIN_HEIGHT = 200;
/** Top bar plus the 1px border above the app body. */
export const TOPBAR_HEIGHT = 41;
/** The OpenMarket top area (its two rows plus the 1px border above the app body); taller from TOPBAR_TINY_MAX down. */
export const OPENMARKET_TOP_HEIGHT = 85;
export const OPENMARKET_PHONE_TOP_HEIGHT = 103;
/** The OpenMarket footer, its 1px top border included; taller from TOPBAR_TINY_MAX down. */
export const OPENMARKET_FOOTER_HEIGHT = 36;
export const OPENMARKET_PHONE_FOOTER_HEIGHT = 50;
/** The quick range bar under the chart: 28px plus its 1px top border. */
export const CHART_BAR_HEIGHT = 29;

/** At this viewport width and below the sidebar is a slide-in drawer (the CSS uses the same number). */
export const DRAWER_MAX_WIDTH = 900;
export const DRAWER_QUERY = `(max-width: ${DRAWER_MAX_WIDTH}px)`;

export function isDrawerWidth(viewportW: number): boolean {
  return viewportW <= DRAWER_MAX_WIDTH;
}

/**
 * Top bar tiers: the widest viewport (inclusive) of each tier below 'full'. The full row (with a market provider's Bars menu and the Settings gear) needs about 1560px,
 * so 'full' starts above 1600 and 'narrow' covers the whole drawer range.
 */
export const TOPBAR_COMPACT_MAX = 1600;
export const TOPBAR_NARROW_MAX = 1160;
export const TOPBAR_TINY_MAX = 600;

export type TopbarTier = 'full' | 'compact' | 'narrow' | 'tiny';

/** Which top bar controls fit: 'compact' moves Import CSV, GitHub and the bars select into the More menu, 'narrow' also the provider, Range and Live. */
export function topbarTier(viewportW: number): TopbarTier {
  if (viewportW <= TOPBAR_TINY_MAX) return 'tiny';
  if (viewportW <= TOPBAR_NARROW_MAX) return 'narrow';
  if (viewportW <= TOPBAR_COMPACT_MAX) return 'compact';
  return 'full';
}

export interface FrameSizes {
  /** The height above the app body: the top area and the body's 1px top border. */
  top: number;
  /** The height below the app body: the OpenMarket footer. */
  bottom: number;
  /** The width of the right icon rail. */
  rail: number;
}

/** What the page frame takes from the panes, by theme and viewport width. */
export function frameSizes(theme: string, viewportW: number): FrameSizes {
  if (theme !== 'openmarket') return { top: TOPBAR_HEIGHT, bottom: 0, rail: RAIL_WIDTH };
  const phone = viewportW <= TOPBAR_TINY_MAX;
  return {
    top: phone ? OPENMARKET_PHONE_TOP_HEIGHT : OPENMARKET_TOP_HEIGHT,
    bottom: phone ? OPENMARKET_PHONE_FOOTER_HEIGHT : OPENMARKET_FOOTER_HEIGHT,
    rail: 0,
  };
}

export const STEP = 16;
export const STEP_SHIFT = 64;

export interface Limits {
  min: number;
  max: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sidebarLimits(viewportW: number): Limits {
  return { min: SIDEBAR_MIN, max: Math.max(SIDEBAR_MIN, Math.floor(viewportW * SIDEBAR_MAX_RATIO)) };
}

/** The Pine pane may grow until the chart is down to CHART_MIN_WIDTH beside the sidebar (0 when hidden) and the frame's rail (splitters take no layout width); never below PINE_MIN. */
export function pineLimits(viewportW: number, sidebarShownWidth: number, rail: number = RAIL_WIDTH): Limits {
  return { min: PINE_MIN, max: Math.max(PINE_MIN, Math.floor(viewportW - sidebarShownWidth - rail - CHART_MIN_WIDTH)) };
}

/** `frameHeight` is the height outside the app body (`frameSizes()` top plus bottom). */
export function dockLimits(viewportH: number, frameHeight: number = TOPBAR_HEIGHT): Limits {
  return { min: DOCK_MIN, max: Math.max(DOCK_MIN, Math.floor(viewportH - frameHeight - CHART_BAR_HEIGHT - CHART_MIN_HEIGHT)) };
}

/** Which edge of the pane the splitter sits on: 'end' = after it (left/top pane), 'start' = before it (right pane). */
export type SplitterGrow = 'end' | 'start';

/**
 * The next size for a key press, or null when the key does nothing.
 * With grow 'end' (default) ArrowRight and ArrowUp grow the pane and ArrowLeft and ArrowDown shrink it;
 * with grow 'start' (a pane to the right of its splitter) ArrowLeft grows and ArrowRight shrinks.
 * Home goes to the minimum, End to the maximum.
 */
export function step(value: number, key: string, shift: boolean, limits: Limits, grow: SplitterGrow = 'end'): number | null {
  const amount = shift ? STEP_SHIFT : STEP;
  const right = grow === 'start' ? -amount : amount;
  switch (key) {
    case 'ArrowRight':
      return clamp(value + right, limits.min, limits.max);
    case 'ArrowLeft':
      return clamp(value - right, limits.min, limits.max);
    case 'ArrowUp':
      return clamp(value + amount, limits.min, limits.max);
    case 'ArrowDown':
      return clamp(value - amount, limits.min, limits.max);
    case 'Home':
      return limits.min;
    case 'End':
      return limits.max;
    default:
      return null;
  }
}

/**
 * How much a pane grows for a pointer move of (dx, dy) pixels. A vertical splitter follows the x movement
 * (negated when the pane is on its right), a horizontal one grows upward.
 */
export function dragDelta(orientation: 'vertical' | 'horizontal', grow: SplitterGrow, dx: number, dy: number): number {
  if (orientation === 'horizontal') return -dy;
  return grow === 'start' ? -dx : dx;
}

export function shouldCollapseDock(rawHeight: number): boolean {
  return rawHeight < DOCK_COLLAPSE_BELOW;
}

/** A stored size, or the default when it is missing, not a number, not finite or not positive. */
export function sanitizeStoredSize(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
}

export interface DockResize {
  /** The height to store, or null to leave the stored height as it is. */
  height: number | null;
  collapsed: boolean;
}

/**
 * What a dock resize does. A drag below the collapse threshold stores the height the drag started from
 * (so expanding later restores it) and collapses; arrow-up on a collapsed dock expands it; any other move
 * below the threshold keeps it collapsed; a move above it stores the clamped height and expands.
 */
export function resolveDockResize(
  raw: number,
  via: 'drag' | 'key',
  wasCollapsed: boolean,
  dragStartHeight: number,
  limits: Limits,
): DockResize {
  if (shouldCollapseDock(raw)) {
    if (wasCollapsed && via === 'key' && raw > DOCK_MIN) return { height: null, collapsed: false };
    return { height: via === 'drag' && !wasCollapsed ? dragStartHeight : null, collapsed: true };
  }
  return { height: clamp(raw, limits.min, limits.max), collapsed: false };
}
