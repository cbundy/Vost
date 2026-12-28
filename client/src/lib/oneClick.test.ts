import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARMED_KEY, createOneClick, KEEP_MS, type OneClick, type OneClickSettings } from './oneClick';

const MIN = 60_000;

/** One browser: a shared storage whose writes reach every other tab's `storage` listeners, as the real one does. */
function browser() {
  const data = new Map<string, string>();
  const tabs: EventTarget[] = [];
  const made: OneClick[] = [];
  const tab = (settings: () => OneClickSettings | null) => {
    const events = new EventTarget();
    tabs.push(events);
    const tell = (key: string) => {
      for (const t of tabs) if (t !== events) t.dispatchEvent(Object.assign(new Event('storage'), { key }));
    };
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
        tell(k);
      },
      removeItem: (k: string) => {
        if (data.delete(k)) tell(k);
      },
    };
    const one = createOneClick({ settings, storage, events });
    made.push(one);
    return { one, input: () => events.dispatchEvent(new Event('pointerdown')) };
  };
  /** Closes every tab; the storage stays. */
  const close = () => {
    for (const o of made.splice(0)) o.stop();
    tabs.length = 0;
  };
  return { data, tab, close };
}

const keep = (): OneClickSettings => ({ keepTradingKey: true, pauseOneClickMinutes: 30 });
const once = (): OneClickSettings => ({ keepTradingKey: false, pauseOneClickMinutes: 30 });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let b: ReturnType<typeof browser>;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  b = browser();
});
afterEach(() => {
  b.close();
  vi.useRealTimers();
});

describe('one-click arming', () => {
  it('disarms after the idle minutes and says so', async () => {
    const { one } = b.tab(keep);
    const turns: boolean[] = [];
    one.subscribe((armed) => turns.push(armed));
    expect(one.isArmed()).toBe(false);
    one.arm();
    await wait(30 * MIN - 1);
    expect(one.isArmed()).toBe(true);
    await wait(1);
    expect(one.isArmed()).toBe(false);
    expect(turns).toEqual([true, false]);
  });

  it('input in this tab holds the pause off', async () => {
    const { one, input } = b.tab(keep);
    one.arm();
    for (let i = 0; i < 4; i++) {
      await wait(20 * MIN);
      input();
    }
    expect(one.isArmed()).toBe(true);
  });

  it('input in another tab holds the pause off', async () => {
    const armed = b.tab(once);
    const other = b.tab(once);
    const turns: boolean[] = [];
    armed.one.subscribe((a) => turns.push(a));
    armed.one.arm();
    await wait(20 * MIN);
    other.input();
    await wait(29 * MIN);
    expect(armed.one.isArmed()).toBe(true);
    await wait(MIN);
    expect(armed.one.isArmed()).toBe(false);
    expect(turns).toEqual([true, false]);
  });

  it('the first input after a pause does not bring it back, in any tab', async () => {
    const armed = b.tab(once);
    const other = b.tab(once);
    armed.one.arm();
    // The computer slept: time passed and no timer fired.
    vi.setSystemTime(Date.now() + 40 * MIN);
    other.input();
    expect(armed.one.isArmed()).toBe(false);
    armed.input();
    expect(armed.one.isArmed()).toBe(false);
  });

  it('survives a reload when kept', async () => {
    b.tab(keep).one.arm();
    b.close();
    await wait(10 * MIN);
    expect(b.tab(keep).one.isArmed()).toBe(true);
  });

  it('does not survive a reload when not kept', () => {
    const first = b.tab(once);
    first.one.arm();
    expect(first.one.isArmed()).toBe(true);
    expect(b.data.has(ARMED_KEY)).toBe(false);
    b.close();
    expect(b.tab(once).one.isArmed()).toBe(false);
  });

  it('counts the time with Vost closed toward the pause', async () => {
    b.tab(keep).one.arm();
    b.close();
    await wait(31 * MIN);
    expect(b.tab(keep).one.isArmed()).toBe(false);
  });

  it('is kept for at most 180 days of steady use', async () => {
    const day = 24 * 60 * MIN;
    const { one, input } = b.tab(() => ({ keepTradingKey: true, pauseOneClickMinutes: 2 * 24 * 60 }));
    one.arm();
    for (let d = 1; d < KEEP_MS / day; d++) {
      vi.setSystemTime(1_000_000 + d * day);
      input();
    }
    expect(one.isArmed()).toBe(true);
    vi.setSystemTime(1_000_000 + KEEP_MS);
    input();
    expect(one.isArmed()).toBe(false);
  });

  it('turning keep off drops the kept record', () => {
    let settings = keep();
    const { one } = b.tab(() => settings);
    one.arm();
    settings = once();
    one.refresh();
    expect(b.data.has(ARMED_KEY)).toBe(false);
    expect(one.isArmed()).toBe(true);
  });

  it('disarming in one tab disarms the others', () => {
    const first = b.tab(keep);
    const second = b.tab(keep);
    first.one.arm();
    expect(second.one.isArmed()).toBe(true);
    second.one.disarm();
    expect(first.one.isArmed()).toBe(false);
  });

  it('counts nothing as armed until the settings are known', () => {
    b.tab(keep).one.arm();
    b.close();
    let settings: OneClickSettings | null = null;
    const { one, input } = b.tab(() => settings);
    input();
    expect(one.isArmed()).toBe(false);
    settings = keep();
    expect(one.isArmed()).toBe(true);
  });
});
