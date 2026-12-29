/** The Tape settings, in the popover of the toolbar's gear. */
import { useEffect, useState } from 'react';
import { MAX_PRINT_SCALE, MIN_PRINT_SCALE, TAPE_SPEEDS, TAPE_STYLES } from '../lib/tapeSettings';
import { useChart } from '../state/chartContext';
import { useStore } from '../state/store';

function Switch({ label, on, onToggle }: { label: string; on: boolean; onToggle(): void }) {
  return (
    <div className="tape-row">
      <span>{label}</span>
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
      <Switch label="Candles" on={settings.showCandles} onToggle={() => set({ showCandles: !settings.showCandles })} />
      <Switch label="Size labels" on={settings.labels} onToggle={() => set({ labels: !settings.labels })} />
      <button type="button" className="tape-reset" onClick={reset}>
        Reset all
      </button>
    </div>
  );
}
