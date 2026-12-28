import { useEffect, useRef } from 'react';
import { colorHex } from '../lib/drawingStyle';
import { addRecentColor, recentColorIndex, removeRecentColor } from '../lib/toolbarPickers';
import { theme, useAppearance } from '../lib/theme';
import { useStore } from '../state/store';
import { MinusIcon, PlusIcon } from './DrawingIcons';

const name = (c: string) => (c.startsWith('#') ? c.toUpperCase() : c[0].toUpperCase() + c.slice(1));

/**
 * The floating toolbar's colour row: minus (drops the drawing's colour from the list), the recent colours, and plus
 * (picks a new one, which is applied and listed first).
 */
export function DrawingSwatches({ label, value, onPick }: { label: string; value: unknown; onPick(color: string): void }) {
  useAppearance(); // the swatches show the active theme's colours
  const colors = useStore((s) => s.drawingRecentColors);
  const setColors = useStore((s) => s.setDrawingRecentColors);
  const input = useRef<HTMLInputElement>(null);
  const current = recentColorIndex(colors, value);
  const what = label.toLowerCase();

  /* The native `change` event, not React's `onChange` (every step of a drag in the picker): one pick, one undo step. */
  const picked = useRef<(color: string) => void>(() => {});
  picked.current = (color) => {
    setColors(addRecentColor(colors, color));
    onPick(color);
  };
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onChange = () => picked.current(el.value);
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);

  return (
    <div className="dt-colors" role="group" aria-label={label}>
      <button
        type="button"
        className="dt-btn dt-minus"
        aria-label={`Remove ${what}`}
        title={`Remove this ${what} from the swatches`}
        disabled={current < 0 || colors.length <= 1}
        onClick={() => setColors(removeRecentColor(colors, value))}
      >
        <MinusIcon />
      </button>
      {colors.map((c, i) => (
        <button
          key={c}
          type="button"
          className="dt-swatch"
          style={{ background: colorHex(c) ?? theme.accent }}
          aria-label={name(c)}
          title={name(c)}
          aria-pressed={i === current}
          onClick={() => onPick(c)}
        />
      ))}
      <button
        type="button"
        className="dt-add"
        aria-label={`Add ${what}`}
        title={`Add ${what}`}
        onClick={() => {
          const el = input.current;
          if (!el) return;
          el.value = colorHex(value) ?? theme.accent;
          el.click();
        }}
      >
        <PlusIcon />
      </button>
      <input ref={input} type="color" className="dt-color-input" tabIndex={-1} aria-label={`Custom ${what}`} />
    </div>
  );
}
