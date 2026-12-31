/**
 * Mouse, wheel and touch input on the chart, read as lightweight-charts 5.2.1 reads it: which part of the chart was
 * hit (a pane, a price axis, the time axis or a separator), and what a press, drag, click, double click, tap, long press
 * or pinch there does. Every listener is on the chart's root, so that events from the elements the app puts in the panes
 * arrive too; a press is followed on the document until it ends.
 */
import type { TouchMouseEventData } from 'lightweight-charts';
import type { Crosshair } from './crosshair';
import type { ChartDom, Host } from './dom';
import type { ChartModel, Series } from './model/chartModel';
import { paneResize, type Layout, type Pane } from './model/panes';
import type { PriceScale } from './model/priceScale';
import type { Navigation } from './navigation';
import type { ChartState } from './options';
import { SEPARATOR_GRAB } from './render/crosshairOverlay';

/** A press that has moved this far is a drag and no click. */
const CLICK_SLOP = 5;
const DOUBLE_TAP_SLOP = 30;
const CLICK_WINDOW_MS = 500;
const LONG_TAP_MS = 240;
/** A mouse event this soon after a touch is the browser's imitation of it. */
const AFTER_TOUCH_MS = 500;
/** How much of a wheel's scroll becomes pixels of time scale. */
const WHEEL_SCROLL = 80;

type Area =
  | { kind: 'pane'; pane: Pane<Series> }
  | { kind: 'priceAxis'; pane: Pane<Series>; side: 'left' | 'right' }
  | { kind: 'timeAxis' }
  | { kind: 'separator'; above: number }
  | { kind: 'none' };

/** A position within the chart root, and what the event said of itself. */
interface Pointer {
  event: MouseEvent | TouchEvent;
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
  screenX: number;
  screenY: number;
  x: number;
  y: number;
  touch: boolean;
}

/** A mouse button or a finger held down, and where. */
interface Press {
  area: Area;
  pageX: number;
  pageY: number;
  /** It has moved far enough to be a drag. */
  dragged: boolean;
  resize: ((dy: number) => void) | null;
}

interface Clicks {
  area: string;
  time: number;
  pageX: number;
  pageY: number;
  count: number;
}

interface Env {
  host: Host;
  dom: ChartDom;
  model: ChartModel;
  options: ChartState;
  crosshair: Crosshair;
  navigation: Navigation;
  ensureLayout(): void;
  /** Runs a change to the chart and schedules a frame for it. */
  change<T>(run: () => T): T;
  /** The overlay looks different. */
  repaint(): void;
}

export function createInput({ host, dom, model, options, crosshair, navigation, ensureLayout, change, repaint }: Env) {
  const root = dom.root;
  const removals: (() => void)[] = [];

  function listen<E extends Event>(target: HTMLElement, type: string, handler: (event: E) => void, opts?: AddEventListenerOptions): () => void {
    const listener = handler as (event: Event) => void;
    target.addEventListener(type, listener, opts);
    return () => target.removeEventListener(type, listener, opts);
  }

  /** The pane the pointer is over, which the crosshair leaves when it goes elsewhere. */
  let over: Pane<Series> | null = null;
  let hoveredSeparator: number | null = null;
  let mouse: (Press & { release: () => void }) | null = null;
  let finger: (Press & { id: number; refused: boolean; release: () => void }) | null = null;
  let clicks: Clicks | null = null;
  let taps: Clicks | null = null;
  let lastTouch = -Infinity;
  let longTap: number | null = null;
  let longTapped = false;
  /** Set by a long press: a finger now moves the crosshair, from where it was, instead of the chart. */
  let tracking: { x: number; y: number; fromX: number; fromY: number } | null = null;
  let leaveTracking = false;
  let pinch: { x: number; distance: number; scale: number } | null = null;
  /** A finger has moved alone, so a second one does not start a pinch. */
  let pinchRefused = false;

  const layout = (): Layout | null => {
    ensureLayout();
    return model.layout();
  };

  function areaAt(x: number, y: number): Area {
    const now = layout();
    if (!now) return { kind: 'none' };
    const panes = model.panes();
    const { leftAxisWidth: left, paneWidth, timeAxisHeight } = now;
    const width = left + paneWidth + now.rightAxisWidth;
    if (x < 0 || x >= width || y < 0) return { kind: 'none' };
    if (options.layout.panes.enableResize) {
      for (let i = 0; i < panes.length - 1; i++) {
        const top = now.panes[i].top + now.panes[i].height - SEPARATOR_GRAB.above;
        if (y >= top && y < top + SEPARATOR_GRAB.height) return { kind: 'separator', above: i };
      }
    }
    for (let i = 0; i < panes.length; i++) {
      const { top, height } = now.panes[i];
      if (y < top || y >= top + height) continue;
      const pane = panes[i];
      if (x < left) return { kind: 'priceAxis', pane, side: 'left' };
      if (x >= left + paneWidth) return { kind: 'priceAxis', pane, side: 'right' };
      return { kind: 'pane', pane };
    }
    const last = now.panes[panes.length - 1];
    const below = y - (last.top + last.height);
    return below >= 0 && below < timeAxisHeight && x >= left && x < left + paneWidth ? { kind: 'timeAxis' } : { kind: 'none' };
  }

  /** The pointer's position within an area: within the pane for a pane or its axes, along the time scale otherwise. */
  function local(area: Area, { x, y }: Pointer): { x: number; y: number } {
    const now = model.layout();
    const at = 'pane' in area ? model.panes().indexOf(area.pane) : -1;
    return { x: x - (now?.leftAxisWidth ?? 0), y: y - (now?.panes[at]?.top ?? 0) };
  }

  function sourceEvent(area: Area, p: Pointer): TouchMouseEventData {
    const { clientX, clientY, pageX, pageY, screenX, screenY } = p;
    const { ctrlKey, altKey, shiftKey, metaKey } = p.event;
    const { x, y } = local(area, p);
    return { clientX, clientY, pageX, pageY, screenX, screenY, localX: x, localY: y, ctrlKey, altKey, shiftKey, metaKey } as TouchMouseEventData;
  }

  function pointer(event: MouseEvent | TouchEvent, from: MouseEvent | Touch, touch: boolean): Pointer {
    const box = root.getBoundingClientRect();
    const { clientX, clientY, pageX, pageY, screenX, screenY } = from;
    return { event, clientX, clientY, pageX, pageY, screenX, screenY, x: clientX - (box.left ?? 0), y: clientY - (box.top ?? 0), touch };
  }

  /** The chart's own elements. What the app puts in a pane keeps its native behaviour after a tap. */
  const own = (target: EventTarget | null) =>
    target === root ||
    target === dom.glCanvas ||
    target === dom.textCanvas ||
    target === dom.overlayCanvas ||
    model.panes().some((pane) => target === dom.paneElement(pane));

  function preventDefault(event: Event): void {
    if (event.cancelable) event.preventDefault();
  }

  function setOver(area: Area): void {
    const next = area.kind === 'pane' ? area.pane : null;
    if (over && over !== next) crosshair.leave();
    over = next;
  }

  function setSeparator(above: number | null): void {
    if (above === hoveredSeparator) return;
    hoveredSeparator = above;
    repaint();
  }

  /** The separator being dragged, if any: it stays lit wherever the pointer goes. */
  const resizing = (): number | null => {
    for (const press of [mouse, finger]) if (press?.resize && press.area.kind === 'separator') return press.area.above;
    return null;
  };

  const scalesPrice = (scale: PriceScale) => options.handleScale.axisPressedMouseMove.price && !scale.isPercent();
  const priceScaleOf = (area: Area & { kind: 'priceAxis' }) => area.pane.priceScale(area.side)!;

  function showCursor(area: Area): void {
    if (resizing() !== null || area.kind === 'separator') dom.cursor('row-resize');
    else if (area.kind === 'timeAxis' && options.handleScale.axisPressedMouseMove.time) dom.cursor('ew-resize');
    else if (area.kind === 'priceAxis' && priceScaleOf(area).options().visible && scalesPrice(priceScaleOf(area))) dom.cursor('ns-resize');
    else if (area.kind === 'pane') dom.cursor(crosshair.hovered()?.cursorStyle ?? '');
    else dom.cursor('');
  }

  function startPress(area: Area, p: Pointer): Press {
    const at = local(area, p);
    const press: Press = { area, pageX: p.pageX, pageY: p.pageY, dragged: false, resize: null };
    if (area.kind === 'pane') navigation.stop();
    else if (area.kind === 'timeAxis' && options.handleScale.axisPressedMouseMove.time) {
      navigation.stop();
      model.timeScale().startScale(at.x);
    } else if (area.kind === 'priceAxis' && options.handleScale.axisPressedMouseMove.price) priceScaleOf(area).startScale(at.y);
    else if (area.kind === 'separator') {
      const panes = model.panes();
      press.resize = paneResize(panes[area.above], panes[area.above + 1]);
      if (press.resize) setSeparator(area.above);
    }
    return press;
  }

  /** A held press has moved: scrolls the chart, scales an axis or resizes panes, as the flags allow. */
  function drag(press: Press, p: Pointer): void {
    const { area } = press;
    const at = local(area, p);
    const scroll = options.handleScroll;
    if (area.kind === 'pane') {
      const allowed = p.touch ? scroll.horzTouchDrag || scroll.vertTouchDrag : scroll.pressedMouseMove;
      // A long press holds the chart still.
      if (!allowed || (p.touch && longTapped) || tracking) return;
      const moved = change(() => navigation.dragTo(area.pane, { clientX: p.clientX, clientY: p.clientY, ...at }, p.touch));
      // A mouse move tells the subscribers itself, right after this.
      if (moved && p.touch) crosshair.refresh();
    } else if (area.kind === 'timeAxis') {
      if (!options.handleScale.axisPressedMouseMove.time) return;
      change(() => model.timeScale().scaleTo(at.x));
      crosshair.refresh();
    } else if (area.kind === 'priceAxis') {
      if (!options.handleScale.axisPressedMouseMove.price) return;
      change(() => priceScaleOf(area).scaleTo(at.y));
      crosshair.refresh();
    } else if (area.kind === 'separator' && press.resize) {
      change(() => press.resize!(p.pageY - press.pageY));
      crosshair.refresh();
    }
  }

  function endPress(press: Press): void {
    const { area } = press;
    if (area.kind === 'pane') navigation.endDrag();
    else if (area.kind === 'timeAxis') model.timeScale().endScale();
    else if (area.kind === 'priceAxis') priceScaleOf(area).endScale();
    // A fling carries on frame by frame.
    if (navigation.moving()) change(() => {});
  }

  function click(area: Area, p: Pointer): void {
    if (area.kind !== 'pane') return;
    const at = local(area, p);
    crosshair.click(area.pane, at.x, at.y, sourceEvent(area, p));
  }

  function doubleClick(area: Area, p: Pointer): void {
    if (area.kind === 'pane') {
      const at = local(area, p);
      crosshair.doubleClick(area.pane, at.x, at.y, sourceEvent(area, p));
    } else if (area.kind === 'timeAxis' && options.handleScale.axisDoubleClickReset.time) {
      navigation.stop();
      change(() => model.timeScale().reset());
      crosshair.refresh();
    } else if (area.kind === 'priceAxis' && options.handleScale.axisDoubleClickReset.price) {
      change(() => priceScaleOf(area).setAutoScale(true));
      crosshair.refresh();
    }
  }

  const areaKey = (area: Area) =>
    'pane' in area ? `${area.kind}:${model.panes().indexOf(area.pane)}:${area.kind === 'priceAxis' ? area.side : ''}` : area.kind;

  /** The click or tap count this press adds to, or a new one. */
  function counting(current: Clicks | null, area: Area, p: Pointer): Clicks {
    const key = areaKey(area);
    if (current && current.area === key && p.event.timeStamp - current.time < CLICK_WINDOW_MS) return current;
    return { area: key, time: p.event.timeStamp, pageX: p.pageX, pageY: p.pageY, count: 0 };
  }

  const distance = (from: { pageX: number; pageY: number }, to: { pageX: number; pageY: number }) =>
    Math.abs(from.pageX - to.pageX) + Math.abs(from.pageY - to.pageY);

  // Mouse.

  const imitated = (event: MouseEvent) => {
    const source = (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities;
    return source?.firesTouchEvents ?? event.timeStamp < lastTouch + AFTER_TOUCH_MS;
  };

  function hover(event: MouseEvent): void {
    if (mouse || finger || imitated(event)) return;
    tracking = null;
    const p = pointer(event, event, false);
    const area = areaAt(p.x, p.y);
    setOver(area);
    setSeparator(area.kind === 'separator' ? area.above : null);
    if (area.kind === 'pane') {
      const at = local(area, p);
      crosshair.move(area.pane, at.x, at.y, sourceEvent(area, p));
    }
    // After the move, which finds what the cursor is over.
    showCursor(area);
  }

  function mouseDown(event: MouseEvent): void {
    // The middle button would start the browser's own scrolling.
    if (event.button === 1) preventDefault(event);
    if (event.button !== 0 || imitated(event)) return;
    tracking = null;
    mouse?.release();
    const p = pointer(event, event, false);
    const area = areaAt(p.x, p.y);
    const document = host.documentElement();
    const stop = [listen<MouseEvent>(document, 'mousemove', mouseDrag), listen<MouseEvent>(document, 'mouseup', mouseUp)];
    mouse = { ...startPress(area, p), release: () => stop.forEach((remove) => remove()) };
    clicks = counting(clicks, area, p);
    if (area.kind === 'pane') {
      host.releaseFocus();
      const at = local(area, p);
      over = area.pane;
      crosshair.move(area.pane, at.x, at.y, sourceEvent(area, p));
      showCursor(area);
    }
  }

  function mouseDrag(event: MouseEvent): void {
    if (event.button !== 0 || !mouse) return;
    const p = pointer(event, event, false);
    if (!mouse.dragged) {
      if (distance(mouse, p) < CLICK_SLOP) return;
      mouse.dragged = true;
      clicks = null;
    }
    drag(mouse, p);
    const { area } = mouse;
    if (area.kind === 'pane' && model.panes().includes(area.pane)) {
      const at = local(area, p);
      over = area.pane;
      crosshair.move(area.pane, at.x, at.y, sourceEvent(area, p));
      showCursor(area);
    }
  }

  function mouseUp(event: MouseEvent): void {
    if (event.button !== 0 || !mouse) return;
    const press = mouse;
    press.release();
    mouse = null;
    const p = pointer(event, event, false);
    endPress(press);
    const under = areaAt(p.x, p.y);
    setSeparator(under.kind === 'separator' ? under.above : null);
    showCursor(under);
    const { area } = press;
    const window = clicks && p.event.timeStamp - clicks.time < CLICK_WINDOW_MS ? clicks : null;
    if (window) window.count++;
    if (window && window.count > 1) {
      if (distance(window, p) < CLICK_SLOP && !press.dragged) doubleClick(area, p);
      clicks = null;
    } else if (!press.dragged && area.kind === 'pane') {
      const at = local(area, p);
      crosshair.move(area.pane, at.x, at.y, sourceEvent(area, p));
      click(area, p);
    }
  }

  function mouseLeave(event: MouseEvent): void {
    if (imitated(event)) return;
    over = null;
    crosshair.leave();
    setSeparator(resizing());
    if (resizing() === null) dom.cursor('');
  }

  // Wheel.

  function wheel(event: WheelEvent): void {
    let { deltaX, deltaY } = event;
    // Shift turns the wheel sideways, where the browser has not already.
    if (event.shiftKey && deltaX === 0) [deltaX, deltaY] = [deltaY, 0];
    const scrolls = deltaX !== 0 && options.handleScroll.mouseWheel;
    const zooms = deltaY !== 0 && options.handleScale.mouseWheel;
    if (!scrolls && !zooms) return;
    preventDefault(event);
    // Pages and lines, else pixels.
    const unit = event.deltaMode === 2 ? 120 : event.deltaMode === 1 ? 32 : host.wheelScale();
    const x = pointer(event, event, false).x - (layout()?.leftAxisWidth ?? 0);
    navigation.stop();
    change(() => {
      const time = model.timeScale();
      if (zooms) {
        const zoom = -(unit * deltaY) / 100;
        time.zoom(x, Math.sign(zoom) * Math.min(1, Math.abs(zoom)));
      }
      if (scrolls) time.setScrollPosition(time.scrollPosition() + (WHEEL_SCROLL * ((unit * deltaX) / 100)) / time.barSpacing());
    });
    crosshair.refresh();
  }

  // Touch.

  const touchWith = (touches: TouchList, id: number): Touch | null => Array.from(touches).find((t) => t.identifier === id) ?? null;

  function clearLongTap(): void {
    if (longTap !== null) host.clearTimeout(longTap);
    longTap = null;
  }

  /** Whether a drag in this direction belongs to the page rather than the chart. */
  function pageScrolls(area: Area, vertical: boolean): boolean {
    const { handleScroll, handleScale } = options;
    switch (area.kind) {
      case 'pane':
        return !tracking && !(vertical ? handleScroll.vertTouchDrag : handleScroll.horzTouchDrag);
      case 'priceAxis':
        return !vertical || !handleScroll.vertTouchDrag || !handleScale.axisPressedMouseMove.price;
      case 'timeAxis':
        return vertical || !handleScroll.horzTouchDrag || !handleScale.axisPressedMouseMove.time;
      case 'separator':
        return !vertical;
      default:
        return true;
    }
  }

  function track(area: Area & { kind: 'pane' }, p: Pointer): void {
    const at = local(area, p);
    over = area.pane;
    crosshair.move(area.pane, at.x, at.y, sourceEvent(area, p));
    const placed = crosshair.position();
    tracking = placed ? { x: placed.x, y: placed.y, fromX: at.x, fromY: at.y } : null;
  }

  function touchStart(event: TouchEvent): void {
    if (!finger) firstFinger(event);
    checkPinch(event.touches);
  }

  /** The first finger down: the one that drags, taps and presses long. */
  function firstFinger(event: TouchEvent): void {
    const touch = event.changedTouches[0];
    const p = pointer(event, touch, true);
    const area = areaAt(p.x, p.y);
    lastTouch = event.timeStamp;
    longTapped = false;
    const document = host.documentElement();
    const stop = [
      listen<TouchEvent>(document, 'touchmove', touchMove, { passive: false }),
      listen<TouchEvent>(document, 'touchend', touchEnd, { passive: false }),
      listen<TouchEvent>(document, 'touchcancel', touchCancel),
    ];
    finger = { ...startPress(area, p), id: touch.identifier, refused: false, release: () => stop.forEach((remove) => remove()) };
    taps = counting(taps, area, p);
    if (area.kind !== 'pane') return;
    host.releaseFocus();
    leaveTracking = tracking !== null;
    const placed = crosshair.position();
    const at = local(area, p);
    if (tracking && placed) tracking = { x: placed.x, y: placed.y, fromX: at.x, fromY: at.y };
    clearLongTap();
    longTap = host.setTimeout(() => {
      longTap = null;
      longTapped = true;
      pinch = null;
      if (!tracking) {
        track(area, p);
        leaveTracking = false;
      }
    }, LONG_TAP_MS);
  }

  function touchMove(event: TouchEvent): void {
    const touch = finger && touchWith(event.changedTouches, finger.id);
    if (!finger || !touch) return;
    lastTouch = event.timeStamp;
    if (pinch || finger.refused) return;
    pinchRefused = true;
    const p = pointer(event, touch, true);
    if (!finger.dragged) {
      const dx = Math.abs(finger.pageX - p.pageX);
      const dy = Math.abs(finger.pageY - p.pageY);
      if (dx + dy < CLICK_SLOP) return;
      // A vertical drag is the likelier meant for the page, so it wins up to two across for one down.
      const vertical = dy >= dx * 0.5;
      finger.refused = pageScrolls(finger.area, vertical);
      finger.dragged = true;
      taps = null;
      clearLongTap();
    }
    if (finger.refused) return;
    const { area } = finger;
    if (area.kind === 'pane' && tracking) {
      leaveTracking = false;
      const at = local(area, p);
      crosshair.move(area.pane, tracking.x + at.x - tracking.fromX, tracking.y + at.y - tracking.fromY, sourceEvent(area, p));
    } else drag(finger, p);
    preventDefault(event);
  }

  function endFinger(): Press {
    const press = finger!;
    press.release();
    finger = null;
    clearLongTap();
    endPress(press);
    setSeparator(null);
    return press;
  }

  function leaveTrackingMode(): void {
    if (!leaveTracking || !tracking) return;
    tracking = null;
    over = null;
    crosshair.leave();
  }

  function touchEnd(event: TouchEvent): void {
    if (!finger) return;
    const touch = touchWith(event.changedTouches, finger.id) ?? (event.touches.length === 0 ? event.changedTouches[0] : null);
    if (!touch) return;
    lastTouch = event.timeStamp;
    const p = pointer(event, touch, true);
    const press = endFinger();
    const { area } = press;
    if (area.kind === 'pane') leaveTrackingMode();
    const mine = own(event.target);
    const window = taps && p.event.timeStamp - taps.time < CLICK_WINDOW_MS ? taps : null;
    if (window) window.count++;
    const tapped = !press.dragged && !longTapped;
    if (window && window.count > 1) {
      if (tapped && distance(window, p) < DOUBLE_TAP_SLOP) doubleClick(area, p);
      taps = null;
      // Keeps the browser from zooming on a double tap.
      if (mine) preventDefault(event);
    } else if (tapped && area.kind === 'pane') {
      click(area, p);
      // No imitation mouse events after a tap.
      if (mine) preventDefault(event);
    }
    if (longTapped && event.touches.length === 0 && mine) preventDefault(event);
  }

  function touchCancel(event: TouchEvent): void {
    if (!finger || !touchWith(event.changedTouches, finger.id)) return;
    lastTouch = event.timeStamp;
    taps = null;
    endFinger();
  }

  // Pinch.

  function checkPinch(touches: TouchList): void {
    if (touches.length === 1) pinchRefused = false;
    if (touches.length !== 2 || pinchRefused || longTapped) {
      pinch = null;
      return;
    }
    const [a, b] = [touches[0], touches[1]];
    const box = root.getBoundingClientRect();
    const x = (a.clientX + b.clientX) / 2 - (box.left ?? 0);
    if (areaAt(x, (a.clientY + b.clientY) / 2 - (box.top ?? 0)).kind !== 'pane') return;
    clearLongTap();
    navigation.stop();
    pinch = {
      x: x - (model.layout()?.leftAxisWidth ?? 0),
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      scale: 1,
    };
  }

  function pinchMove(event: TouchEvent): void {
    if (event.touches.length !== 2 || !pinch || !options.handleScale.pinch) return;
    const [a, b] = [event.touches[0], event.touches[1]];
    const scale = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.distance;
    const zoom = (scale - pinch.scale) * 5;
    const { x } = pinch;
    pinch.scale = scale;
    change(() => model.timeScale().zoom(x, zoom));
    crosshair.refresh();
    preventDefault(event);
  }

  removals.push(
    listen<MouseEvent>(root, 'mouseenter', hover),
    listen<MouseEvent>(root, 'mousemove', hover),
    listen<MouseEvent>(root, 'mouseleave', mouseLeave),
    listen<MouseEvent>(root, 'mousedown', mouseDown),
    listen<WheelEvent>(root, 'wheel', wheel, { passive: false }),
    listen<TouchEvent>(root, 'touchstart', touchStart, { passive: true }),
    // Also makes mobile Safari let the document's touchmove be cancelled.
    listen<TouchEvent>(root, 'touchmove', pinchMove, { passive: false }),
    listen<TouchEvent>(root, 'touchend', (event) => checkPinch(event.touches)),
    listen<TouchEvent>(root, 'touchcancel', (event) => checkPinch(event.touches)),
  );

   return {
    /** Brings the cursor over a pane up to what is now under it, which a change to the primitives can move. */
    refreshCursor(): void {
      if (over && resizing() === null) dom.cursor(crosshair.hovered()?.cursorStyle ?? '');
    },
    /** The separator to light: the one dragged, else the one under the pointer while panes can be resized. */
    separator: (): number | null => resizing() ?? (options.layout.panes.enableResize ? hoveredSeparator : null),
    dispose(): void {
      clearLongTap();
      mouse?.release();
      finger?.release();
      mouse = null;
      finger = null;
      removals.splice(0).forEach((remove) => remove());
    },
  };
}
