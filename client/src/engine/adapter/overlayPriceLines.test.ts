// @vitest-environment happy-dom
import { LineSeries, LineStyle } from 'lightweight-charts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { textOn } from './overlayPriceLines';
import { setupStubDom, stubOverlay } from './testing/stubEngine';

let dom: ReturnType<typeof setupStubDom>;
beforeEach(() => {
  dom = setupStubDom();
});
afterEach(() => dom.restore());

function setup(options: object = {}) {
  const overlay = stubOverlay(dom);
  const series = overlay.api.addSeries(LineSeries);
  const line = series.createPriceLine({ price: 50, ...options });
  overlay.flush();
  /** What the next frame draws in the pane and on the right axis. */
  const drawn = () => {
    overlay.flush();
    overlay.take('pane-0');
    overlay.take('right-0');
    overlay.api.applyOptions({});
    overlay.flush();
    const pane = overlay.take('pane-0');
    const axis = overlay.take('right-0');
    return { strokes: pane.filter((d) => d.op === 'stroke'), pane, axis };
  };
  return { ...overlay, series, line, drawn };
}

describe('a price line over an engine that has none', () => {
  it('lies at its price’s y with its value on the price axis, with our engine’s defaults', () => {
    const { drawn, line, series } = setup();
    const { strokes, axis } = drawn();
    // y = 200 - 50, in device pixels; a dashed line of one CSS pixel.
    expect(strokes).toMatchObject([{ path: [[0, 300], [800, 300]], strokeStyle: '#FF0000', lineWidth: 2, dash: [4, 4] }]);
    expect(axis.find((d) => d.op === 'fillRect')).toMatchObject({ fillStyle: '#FF0000', path: [[0, 141]] });
    expect(axis.find((d) => d.op === 'fillText')).toMatchObject({ text: '50.00', fillStyle: '#FFFFFF' });
    expect(line.options()).toMatchObject({ lineStyle: LineStyle.Dashed, lineWidth: 1, lineVisible: true, axisLabelVisible: true });
    expect(series.priceLines()).toEqual([line]);
  });

  it('writes its title in the pane, and takes the label colours given', () => {
    const { drawn } = setup({ title: 'stop', axisLabelColor: '#ffffff', axisLabelTextColor: '#123456' });
    const { pane, axis } = drawn();
    expect(pane.find((d) => d.op === 'fillText')).toMatchObject({ text: 'stop', fillStyle: '#123456' });
    expect(pane.find((d) => d.op === 'fillRect')).toMatchObject({ fillStyle: '#ffffff' });
    expect(axis.find((d) => d.op === 'fillRect')).toMatchObject({ fillStyle: '#ffffff' });
  });

  it('moves with applyOptions and goes with removePriceLine', () => {
    const { drawn, line, series } = setup();
    line.applyOptions({ price: 80, color: '#00ff00', lineStyle: LineStyle.Solid });
    expect(drawn().strokes).toMatchObject([{ path: [[0, 240], [800, 240]], strokeStyle: '#00ff00', dash: [] }]);
    series.removePriceLine(line);
    const after = drawn();
    expect([after.strokes, after.axis]).toEqual([[], []]);
    expect(series.priceLines()).toEqual([]);
  });

  it('hides each part alone', () => {
    const { drawn, line } = setup({ title: 'stop' });
    line.applyOptions({ lineVisible: false });
    let now = drawn();
    expect(now.strokes).toEqual([]);
    expect(now.axis.map((d) => d.text)).toContain('50.00');
    line.applyOptions({ lineVisible: true, axisLabelVisible: false });
    now = drawn();
    expect(now.strokes).toHaveLength(1);
    expect(now.axis).toEqual([]);
    // As in the library, no value label means no title.
    expect(now.pane.filter((d) => d.op === 'fillText')).toEqual([]);
  });

  it('is not drawn while its series is hidden', () => {
    const { drawn, series } = setup();
    series.applyOptions({ visible: false });
    const now = drawn();
    expect([now.strokes, now.axis]).toEqual([[], []]);
  });

  it('chooses black or white over the label’s colour', () => {
    expect([textOn('#ffffff'), textOn('#000'), textOn('rgb(250, 250, 250)'), textOn('rgba(0, 0, 0, 0.5)'), textOn('red')]).toEqual([
      '#000000',
      '#FFFFFF',
      '#000000',
      '#FFFFFF',
      '#FFFFFF',
    ]);
  });
});
