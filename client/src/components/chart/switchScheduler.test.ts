import { describe, expect, it } from 'vitest';
import { createSwitchScheduler, fillSteps } from './switchScheduler';

/** A scheduler on a hand-driven clock and task queue: each step says how long it takes. */
function rig() {
  let time = 0;
  let key = 'a';
  const tasks: Array<() => void> = [];
  const busy: boolean[] = [];
  const ran: string[] = [];
  const scheduler = createSwitchScheduler({
    currentKey: () => key,
    onBusy: (on) => busy.push(on),
    now: () => time,
    defer: (fn) => {
      tasks.push(fn);
      return () => void tasks.splice(tasks.indexOf(fn), 1);
    },
  });
  const step = (name: string, ms = 10) => () => {
    time += ms;
    ran.push(name);
  };
  return { scheduler, step, ran, busy, tasks, nextTask: () => tasks.shift()?.(), switchTo: (k: string) => { key = k; } };
}

describe('createSwitchScheduler', () => {
  it('runs steps in order and hands over to a later task once the budget is used', () => {
    const r = rig();
    r.scheduler.add('a', r.step('1'), r.step('2'), r.step('3'), r.step('4'), r.step('5'));
    r.scheduler.run();
    expect(r.ran).toEqual(['1', '2']);
    expect(r.scheduler.pending()).toBe(true);
    r.nextTask();
    expect(r.ran).toEqual(['1', '2', '3', '4']);
    r.nextTask();
    expect(r.ran).toEqual(['1', '2', '3', '4', '5']);
    expect(r.scheduler.pending()).toBe(false);
    expect(r.busy).toEqual([true, false]);
  });

  it('reports nothing when everything fits one task', () => {
    const r = rig();
    r.scheduler.add('a', r.step('1', 1), r.step('2', 1));
    r.scheduler.run();
    expect(r.ran).toEqual(['1', '2']);
    expect(r.busy).toEqual([]);
  });

  it('drops what is left of an older data set when a newer one is added', () => {
    const r = rig();
    r.scheduler.add('a', r.step('a1', 50), r.step('a2'));
    r.scheduler.run();
    r.switchTo('b');
    r.scheduler.add('b', r.step('b1'));
    r.scheduler.run();
    expect(r.tasks).toHaveLength(0);
    expect(r.ran).toEqual(['a1', 'b1']);
    expect(r.busy).toEqual([true, false]);
  });

  it('runs nothing of a data set the chart has left, before the newer switch has queued anything', () => {
    const r = rig();
    r.scheduler.add('a', r.step('a1', 50), r.step('a2'));
    r.scheduler.run();
    r.switchTo('b');
    r.nextTask();
    expect(r.ran).toEqual(['a1']);
    expect(r.scheduler.pending()).toBe(false);
  });

  it('appends steps of the same data set, leaving a run under way to its own task', () => {
    const r = rig();
    r.scheduler.add('a', r.step('1', 50), r.step('2'));
    r.scheduler.run();
    r.scheduler.add('a', r.step('3'));
    r.scheduler.run();
    expect(r.ran).toEqual(['1']);
    expect(r.tasks).toHaveLength(1);
    r.nextTask();
    expect(r.ran).toEqual(['1', '2', '3']);
  });

  it('flush runs everything now and leaves no task behind', () => {
    const r = rig();
    r.scheduler.add('a', r.step('1', 50), r.step('2', 50), r.step('3', 50));
    r.scheduler.run();
    r.scheduler.flush();
    expect(r.ran).toEqual(['1', '2', '3']);
    expect(r.tasks).toHaveLength(0);
    expect(r.busy).toEqual([true, false]);
  });

  it('cancel drops the rest', () => {
    const r = rig();
    r.scheduler.add('a', r.step('1', 50), r.step('2'));
    r.scheduler.run();
    r.scheduler.cancel();
    expect(r.tasks).toHaveLength(0);
    expect(r.scheduler.pending()).toBe(false);
    expect(r.ran).toEqual(['1']);
  });

  it('starts in a later task, busy from the moment it is asked', () => {
    const r = rig();
    r.scheduler.add('a', r.step('1'), r.step('2'), r.step('3'));
    r.scheduler.start();
    r.scheduler.start();
    r.scheduler.run(); // already going: left alone
    expect(r.ran).toEqual([]);
    expect(r.busy).toEqual([true]);
    expect(r.tasks).toHaveLength(1);
    r.nextTask();
    expect(r.ran).toEqual(['1', '2']);
    r.nextTask();
    expect(r.ran).toEqual(['1', '2', '3']);
    expect(r.busy).toEqual([true, false]);
  });

  it('starts nothing with an empty queue, and a flush takes a start over', () => {
    const r = rig();
    r.scheduler.start();
    expect(r.tasks).toHaveLength(0);
    r.scheduler.add('a', r.step('1'));
    r.scheduler.start();
    r.scheduler.flush();
    expect(r.ran).toEqual(['1']);
    expect(r.tasks).toHaveLength(0);
    expect(r.busy).toEqual([true, false]);
  });
});

describe('fillSteps', () => {
  it('makes the data in one step and sends that data in the next', () => {
    let made = 0;
    const sent: number[][] = [];
    const [make, send] = fillSteps(() => [++made], (data) => sent.push(data));
    expect(made).toBe(0);
    make();
    expect([made, sent]).toEqual([1, []]);
    send();
    expect([made, sent]).toEqual([1, [[1]]]);
  });
});
