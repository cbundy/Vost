/** The Tape settings, in the popover of the toolbar's gear. */
import { useEffect, useState } from 'react';
import { MAX_MICRO_SPACING, MAX_PRINT_SCALE, MIN_MICRO_SPACING, MIN_PRINT_SCALE, TAPE_SPEEDS, TAPE_STYLES } from '../lib/tapeSettings';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';
import { HelpPopover } from './HelpPopover';

/** `help` is one line about the row, behind a help mark beside its label. */
function Switch({ label, help, on, onToggle }: { label: string; help?: string; on: boolean; onToggle(): void }) {
  return (
    <div className="tape-row">
      <span className="tape-name">
        {label}
        {help && <HelpPopover title={label} text={help} />}
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className="dom-switch" onClick={onToggle}>
        <span aria-hidden="true">{on ? 'ON' : 'OFF'}</span>
      </button>
    </div>
  );
}

function Choice<T extends string>({ title, options, value, onPick }: { title: string; options: ReadonlyArray<{ id: T; label: string; hint: string }>; value: T; onPick(id: T): void }) {
  return (
    <div className="tape-field">
      <span className="tape-label">{title}</span>
      <div className="tape-segments" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button key={o.id} type="button" className="tape-segment" role="radio" aria-checked={o.id === value} onClick={() => onPick(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <span className="tape-help">{options.find((o) => o.id === value)!.hint}</span>
    </div>
  );
}

/** Keeps what is typed, and passes on every value that is a size. */
function MinSize({ symbol, value, onCommit }: { symbol: string; value: number; onCommit(n: number): void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((t) => (Number(t) === value ? t : String(value)));
  }, [value]);
  return (
    <div className="tape-field">
      <span className="tape-label">
        Min print size<span className="tape-symbol">{symbol}</span>
      </span>
      <input
        type="number"
        min={0}
        step="any"
        aria-label="Min print size"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= 0) onCommit(n);
        }}
        onBlur={() => setText(String(value))}
      />
      <span className="tape-help">{value > 0 ? 'Smaller prints are not drawn' : 'Off, every print shows'}</span>
    </div>
  );
}

/** Low to High, so the slider runs against the stored width: High engages at the narrowest second. */
function Sensitivity({ on, spacing, onCommit }: { on: boolean; spacing: number; onCommit(n: number): void }) {
  const engaged = useChart((s) => s.tapeMicro);
  const flip = (n: number) => MIN_MICRO_SPACING + MAX_MICRO_SPACING - n;
  return (
    <div className="tape-field">
      <div className="tape-slider">
        <span>Low</span>
        <input
          type="range"
          aria-label="Microstructure sensitivity"
          aria-valuetext={`Engages at ${spacing} pixels a second`}
          min={MIN_MICRO_SPACING}
          max={MAX_MICRO_SPACING}
          step={10}
          disabled={!on}
          value={flip(spacing)}
          onChange={(e) => onCommit(flip(Number(e.target.value)))}
        />
        <span>High</span>
      </div>
      <span className="tape-help">{!on ? 'Turn on Microstructure mode to use' : engaged ? 'Engaged at this zoom' : 'Zoom in until microstructure engages'}</span>
    </div>
  );
}

export function TapeSettings({ symbol }: { symbol: string }) {
  const tape = useChart((s) => s.tape);
  const setTape = useChart((s) => s.setTape);
  const settings = useStore((s) => s.tapeSettings);
  const set = useStore((s) => s.setTapeSettings);
  const reset = useStore((s) => s.resetTapeSettings);
  return (
    <div className="tape-sheet">
      <div className="tape-head">
        <Switch label="Tape" on={tape} onToggle={() => setTape(!tape)} />
      </div>
      <Choice title="Speed" options={TAPE_SPEEDS} value={settings.speed} onPick={(speed) => set({ speed })} />
      <Choice title="Print style" options={TAPE_STYLES} value={settings.style} onPick={(style) => set({ style })} />
      <div className="tape-field">
        <span className="tape-label">Size</span>
        <div className="tape-slider">
          <input type="range" aria-label="Size" min={MIN_PRINT_SCALE} max={MAX_PRINT_SCALE} step={0.1} value={settings.size} onChange={(e) => set({ size: Number(e.target.value) })} />
          <span>{settings.size.toFixed(1)}x</span>
        </div>
      </div>
      <MinSize symbol={symbol} value={settings.minSize} onCommit={(minSize) => set({ minSize })} />
      <div className="tape-section">ON THE CHART</div>
      <Switch label="Bid/ask lines" help="Lines at the best bid and the best ask." on={settings.bidAsk} onToggle={() => set({ bidAsk: !settings.bidAsk })} />
      <Switch label="Size labels" on={settings.labels} onToggle={() => set({ labels: !settings.labels })} />
      <Switch label="Live edge strip" help="Buy and sell volume of the last 5 seconds, against the busiest 5 seconds so far." on={settings.edgeStrip} onToggle={() => set({ edgeStrip: !settings.edgeStrip })} />
      <Switch label="Microstructure mode" help="Zoomed in far enough, marks fractions of a second and shows the time to the millisecond." on={settings.microstructure} onToggle={() => set({ microstructure: !settings.microstructure })} />
      <Switch label="Candles" help="The one-second bars under the prints." on={settings.showCandles} onToggle={() => set({ showCandles: !settings.showCandles })} />
      <Switch label="Depth curves" help="Resting size added up from the best bid and ask outwards." on={settings.depthCurves} onToggle={() => set({ depthCurves: !settings.depthCurves })} />
      <Switch label="Delta and pull/stack slivers" help="Per price: buys minus sells, and size stacked minus pulled, since Tape turned on." on={settings.slivers} onToggle={() => set({ slivers: !settings.slivers })} />
      <div className="tape-section">WORKSPACE</div>
      <Switch label="Auto-open DOM panel" help="Turning Tape on opens the Orderbook panel if the side panel is closed." on={settings.autoOpenDom} onToggle={() => set({ autoOpenDom: !settings.autoOpenDom })} />
      <div className="tape-section">MICROSTRUCTURE SENSITIVITY</div>
      <Sensitivity on={settings.microstructure} spacing={settings.microSpacing} onCommit={(microSpacing) => set({ microSpacing })} />
      <button type="button" className="tape-reset" onClick={reset}>
        Reset all
      </button>
    </div>
  );
}
