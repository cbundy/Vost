import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { defaultIndicator } from '../../lib/indicatorCompute';
import { dismissFlowHint, FLOW_HINT_TEXT, FlowHint, flowHintFor, flowHintSeen, listenForDismiss } from './FlowHint';

const strike = defaultIndicator('flow-by-strike');
const render = (active = true) => renderToStaticMarkup(createElement(FlowHint, { drawn: [strike], active }));

describe('the Flow by Strike hint', () => {
  it('is for the active chart that shows a Flow by Strike, while never closed', () => {
    expect(flowHintFor([strike], true, false)).toBe(strike);
    expect(flowHintFor([strike], false, false)).toBeNull();
    expect(flowHintFor([strike], true, true)).toBeNull();
    expect(flowHintFor([{ ...strike, visible: false }], true, false)).toBeNull();
    expect(flowHintFor([defaultIndicator('net-flow')], true, false)).toBeNull();
  });

  it('shows its text until closed, and then never again, on any chart', () => {
    expect(flowHintSeen()).toBe(false);
    expect(render()).toContain(FLOW_HINT_TEXT);
    expect(render()).toContain('>Got it</button>');
    expect(render(false)).toBe('');
    dismissFlowHint();
    expect(flowHintSeen()).toBe(true);
    expect(render()).toBe('');
  });

  it('closes on Escape and a press outside it, but not while something covers it', () => {
    const doc = new EventTarget() as EventTarget & { elementFromPoint: () => unknown };
    const inside = {};
    const hint = { contains: (node: unknown) => node === inside, getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }) };
    let covering: unknown = inside;
    doc.elementFromPoint = () => covering;
    const close = vi.fn();
    const stop = listenForDismiss(doc as unknown as Document, hint as unknown as HTMLElement, close);
    const down = (target: unknown) => {
      const ev = new Event('pointerdown');
      Object.defineProperty(ev, 'target', { value: target });
      doc.dispatchEvent(ev);
    };
    const key = (name: string) => doc.dispatchEvent(Object.assign(new Event('keydown'), { key: name }));

    down(inside);
    key('a');
    expect(close).not.toHaveBeenCalled();
    down({});
    key('Escape');
    expect(close).toHaveBeenCalledTimes(2);

    covering = {}; // a drawer over the chart
    down({});
    key('Escape');
    expect(close).toHaveBeenCalledTimes(2);

    covering = inside;
    stop();
    down({});
    key('Escape');
    expect(close).toHaveBeenCalledTimes(2);
  });
});
