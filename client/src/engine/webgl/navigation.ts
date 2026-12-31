/**
 * Moving around the chart: a drag of a pane, with the fling after it, and the animated return to the newest bar. Both
 * movements that go on after the input are advanced one frame at a time by `step`.
 */
import type { ChartModel, Series } from './model/chartModel';
import type { Pane } from './model/panes';
import type { PriceScale } from './model/priceScale';
import type { ChartState } from './options';

/** lightweight-charts 5.2.1's fling: speeds and distances in pixels, per millisecond. */
const KINETIC = { minSpeed: 0.2, maxSpeed: 7, damping: 0.997, minMove: 15, maxStartDelay: 50 };
const SCROLL_TO_REAL_TIME_MS = 400;

interface Sample {
  position: number;
  time: number;
}

/** The scroll position over time, or null once it has come to rest. */
type Motion = (time: number) => { position: number; done: boolean };

/** Follows a drag's latest positions, in bars, and tells how to carry on from them after release. */
export function createKinetic(barSpacing: number) {
  const minSpeed = KINETIC.minSpeed / barSpacing;
  const maxSpeed = KINETIC.maxSpeed / barSpacing;
  const minMove = KINETIC.minMove / barSpacing;
  /** Newest first, at most four. */
  let samples: Sample[] = [];
  return {
    add(position: number, time: number): void {
      const latest = samples[0];
      if (latest?.time === time) {
        latest.position = position;
        return;
      }
      if (latest && Math.abs(latest.position - position) < minMove) return;
      samples = [{ position, time }, ...samples].slice(0, 4);
    },
    release(position: number, time: number): Motion | null {
      if (samples.length < 2 || time - samples[0].time > KINETIC.maxStartDelay) return null;
      // The average speed of the last moves in one direction, the longer ones weighing more.
      let distance = 0;
      let weighted = 0;
      let direction = 0;
      for (let i = 0; i + 1 < samples.length; i++) {
        const moved = samples[i].position - samples[i + 1].position;
        const rate = moved / (samples[i].time - samples[i + 1].time);
        const speed = Math.sign(rate) * Math.min(Math.abs(rate), maxSpeed);
        if (i === 0) direction = Math.sign(speed);
        else if (Math.sign(speed) !== direction) break;
        distance += moved;
        weighted += moved * speed;
      }
      const speed = weighted / distance;
      if (!(Math.abs(speed) >= minSpeed)) return null;
      const damping = Math.log(KINETIC.damping);
      // Until the speed left is one epsilon.
      const duration = Math.log(damping / -Math.abs(speed)) / damping;
      return (now) => {
        const elapsed = Math.min(Math.max(now - time, 0), duration);
        return { position: position + (speed * (KINETIC.damping ** elapsed - 1)) / damping, done: elapsed === duration };
      };
    },
  };
}

interface Env {
  model: ChartModel;
  options: ChartState;
  now(): number;
}

interface Drag {
  pane: Pane<Series>;
  touch: boolean;
  price: PriceScale;
  kinetic: ReturnType<typeof createKinetic> | null;
  /** Where the drag took hold. */
  from: { clientX: number; clientY: number; x: number; y: number };
  started: boolean;
}

export function createNavigation({ model, options, now }: Env) {
  let motion: Motion | null = null;
  let drag: Drag | null = null;
  const time = () => model.timeScale();

  function stop(): void {
    motion = null;
  }

  return {
    stop,
    moving: () => motion !== null,

    /**
     * A drag of a pane has moved: `pointer` is where it is, `clientX`/`clientY` for telling whether it moved at all,
     * `x`/`y` within the pane. The first call, past the click slop, anchors the drag; the view follows the pointer from
     * there. True when it moved.
     */
    dragTo(pane: Pane<Series>, pointer: { clientX: number; clientY: number; x: number; y: number }, touch: boolean): boolean {
      if (time().isEmpty()) return false;
      const { clientX, clientY, x, y } = pointer;
      if (!drag) {
        drag = { pane, touch, price: pane.defaultPriceScale(options.defaultVisiblePriceScaleId), kinetic: null, from: { clientX, clientY, x, y }, started: false };
        return false;
      }
      if (!drag.started) {
        if (drag.from.clientX === clientX && drag.from.clientY === clientY) return false;
        drag.started = true;
        if (drag.touch ? options.kineticScroll.touch : options.kineticScroll.mouse) {
          drag.kinetic = createKinetic(time().barSpacing());
          drag.kinetic.add(time().scrollPosition(), now());
        }
        drag.price.startScroll(drag.from.y);
        time().startScroll(drag.from.x);
      }
      drag.price.scrollTo(y);
      time().scrollTo(x);
      drag.kinetic?.add(time().scrollPosition(), now());
      return true;
    },

    endDrag(): void {
      if (!drag) return;
      const { started, price, kinetic } = drag;
      drag = null;
      if (!started) return;
      price.endScroll();
      time().endScroll();
      motion = kinetic?.release(time().scrollPosition(), now()) ?? null;
    },

    /** To the configured `rightOffset` over 400 ms. */
    scrollToRealTime(): void {
      const from = time().scrollPosition();
      const to = time().options().rightOffset;
      const start = now();
      motion =
        from === to
          ? null
          : (at) => {
              const progress = Math.max(at - start, 0) / SCROLL_TO_REAL_TIME_MS;
              return progress >= 1 ? { position: to, done: true } : { position: from + (to - from) * progress, done: false };
            };
    },

    /** Moves the view to where the motion has got to. */
    step(): void {
      if (!motion) return;
      const run = motion;
      const { position, done } = run(now());
      if (done) motion = null;
      time().setScrollPosition(position);
    },
  };
}

export type Navigation = ReturnType<typeof createNavigation>;
