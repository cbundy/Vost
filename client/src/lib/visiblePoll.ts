/** A repeated server read that only runs while the tab is visible: the shape behind the perp stats and options polls. */

export interface PollDocLike {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
  removeEventListener(type: 'visibilitychange', fn: () => void): void;
}

export interface VisiblePollDeps {
  doc?: PollDocLike;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

export interface VisiblePoll<T> {
  intervalMs: number;
  load: (signal: AbortSignal) => Promise<T>;
  onValue: (value: T) => void;
  onError: (err: unknown) => void;
}

/**
 * Loads now and every `intervalMs`, never while the tab is hidden, and at once when it is shown again. A tick while a
 * load is still running is skipped, and nothing is reported after a load was aborted. Returns the stop function.
 */
export function startVisiblePoll<T>({ intervalMs, load, onValue, onError }: VisiblePoll<T>, deps: VisiblePollDeps = {}): () => void {
  const doc = deps.doc ?? document;
  const setTick = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
  const clearTick = deps.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));

  let inflight: AbortController | null = null;
  let timer: unknown;

  const tick = (): void => {
    if (inflight) return;
    const abort = (inflight = new AbortController());
    load(abort.signal).then(
      (value) => {
        if (abort.signal.aborted) return;
        inflight = null;
        onValue(value);
      },
      (err: unknown) => {
        if (abort.signal.aborted) return;
        inflight = null;
        onError(err);
      },
    );
  };
  const pause = (): void => {
    if (timer !== undefined) clearTick(timer);
    timer = undefined;
    inflight?.abort();
    inflight = null;
  };
  const begin = (): void => {
    if (timer !== undefined) return;
    timer = setTick(tick, intervalMs);
    tick();
  };
  const onVisibility = (): void => (doc.hidden ? pause() : begin());
  doc.addEventListener('visibilitychange', onVisibility);
  if (!doc.hidden) begin();

  return () => {
    pause();
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
