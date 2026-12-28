/**
 * Runs the work of a symbol or timeframe switch in pieces, so no single task holds the page. Steps belong to one data
 * set (`dataKey`): they run in the order added, and a newer data set drops whatever an older one has not run yet, so
 * old data never lands on the new series.
 */

/** A task takes no further step once it has run this long. */
const BUDGET_MS = 16;

/**
 * The two steps of a fill: making the data, then handing it to the chart. The library's part of a long history is one
 * call that cannot be split, so our part does not run in the same task as it.
 */
export function fillSteps<T>(make: () => T, send: (data: T) => void): Array<() => void> {
  let data: T;
  return [
    () => {
      data = make();
    },
    () => send(data),
  ];
}

export interface SwitchSchedulerOptions {
  /** The data set now on the chart: steps of any other are dropped. */
  currentKey: () => string;
  /** Called with true when work is left for a later task, and false when the last of it has run or been dropped. */
  onBusy?: (busy: boolean) => void;
  /** Runs `fn` in a later task and returns how to call that off. */
  defer?: (fn: () => void) => () => void;
  now?: () => number;
}

const later = (fn: () => void) => {
  const timer = setTimeout(fn, 0);
  return () => clearTimeout(timer);
};

export function createSwitchScheduler({ currentKey, onBusy, defer = later, now = () => performance.now() }: SwitchSchedulerOptions) {
  let key = '';
  let queue: Array<() => void> = [];
  let cancelTimer: (() => void) | null = null;
  let busy = false;

  const setBusy = (on: boolean) => {
    if (busy === on) return;
    busy = on;
    onBusy?.(on);
  };
  const stopTimer = () => {
    cancelTimer?.();
    cancelTimer = null;
  };
  const cancel = () => {
    stopTimer();
    queue = [];
    setBusy(false);
  };
  /** Runs steps until none is left or the budget is used up. */
  const pump = (budget: number) => {
    stopTimer();
    const start = now();
    while (queue.length > 0) {
      if (currentKey() !== key) {
        queue = [];
        break;
      }
      queue.shift()!();
      if (queue.length > 0 && now() - start >= budget) {
        setBusy(true);
        cancelTimer = defer(() => pump(BUDGET_MS));
        return;
      }
    }
    setBusy(false);
  };

  return {
    /** Appends steps for the data set `forKey`, first dropping the steps left of any other. */
    add(forKey: string, ...steps: Array<() => void>): void {
      if (forKey !== key) {
        cancel();
        key = forKey;
      }
      queue.push(...steps);
    },
    /** Starts on the queue in a later task, so it does not add to the one that queued it. A run already going is left alone. */
    start(): void {
      if (cancelTimer !== null || queue.length === 0) return;
      setBusy(true);
      cancelTimer = defer(() => pump(BUDGET_MS));
    },
    /** Starts on the queue now; what does not fit this task follows in later ones. A run already going is left alone. */
    run(): void {
      if (cancelTimer === null) pump(BUDGET_MS);
    },
    /** Runs everything left at once: for a change that needs the series filled, or is about to remove them. */
    flush(): void {
      pump(Infinity);
    },
    cancel,
    pending: (): boolean => queue.length > 0,
  };
}

export type SwitchScheduler = ReturnType<typeof createSwitchScheduler>;
