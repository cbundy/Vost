import { useEffect, useRef, useState } from 'react';
import type { SettingField } from '../lib/drawingStyle';
import { parseWidth, stepWidth } from '../lib/toolbarPickers';
import { WidthIcon } from './DrawingIcons';

/** Wheel travel (pixels) that makes one step, so a trackpad does not race through the range. */
const WHEEL_STEP = 40;

/**
 * The floating toolbar's width: typed (committed on leaving, which Enter does) or stepped with the arrow keys and the wheel.
 * Each committed change is one call of `onCommit`.
 */
export function DrawingWidthField({ field, value, onCommit }: { field: SettingField; value: number; onCommit(width: number): void }) {
  const input = useRef<HTMLInputElement>(null);
  /** What is being typed; null shows the drawing's width. */
  const [text, setText] = useState<string | null>(null);

  const commit = (next: number | null) => {
    setText(null);
    if (next !== null && next !== value) onCommit(next);
  };
  const step = (dir: 1 | -1) => commit(stepWidth(field, (text === null ? null : parseWidth(field, text)) ?? value, dir));
  const stepRef = useRef(step);
  stepRef.current = step;

  /* A native listener: React's wheel listener is passive, and the page must not scroll. */
  useEffect(() => {
    const el = input.current?.parentElement;
    if (!el) return;
    let travel = 0;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      travel += ev.deltaMode === 0 ? ev.deltaY : ev.deltaY * WHEEL_STEP;
      if (Math.abs(travel) < WHEEL_STEP) return;
      stepRef.current(travel < 0 ? 1 : -1);
      travel = 0;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <label className="dt-width" title={field.label}>
      <WidthIcon />
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-label={field.label}
        aria-valuenow={value}
        aria-valuemin={field.min}
        aria-valuemax={field.max}
        value={text ?? String(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== null) commit(parseWidth(field, text));
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            step(e.key === 'ArrowUp' ? 1 : -1);
          } else if (e.key === 'Enter') {
            // Leaving the field commits, and hands Ctrl+Z back to the chart.
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setText(null);
          }
        }}
      />
    </label>
  );
}
