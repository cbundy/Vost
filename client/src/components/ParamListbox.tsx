import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { IndicatorParamSpec } from '../lib/indicatorCompute';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';

/** The settings dialog's list of a param that takes only its choices: each with its description, the chosen one ticked. */
export function ParamListbox({ param, value, onChange }: { param: IndicatorParamSpec; value: number; onChange: (value: number) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';
  // Focusing the chosen option also scrolls it into view.
  useEffect(() => {
    if (open && placed) pop.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
  }, [open, placed]);
  const chosen = param.choices?.find((c) => c.value === value);

  const onListKey = (e: KeyboardEvent) => {
    const options = [...(pop.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : null;
    if (to === null) return onKeyDown(e);
    e.preventDefault();
    options[Math.min(options.length - 1, Math.max(0, to))]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" role="combobox" className="ind-choice" aria-label={param.label} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{chosen?.label}</span>
        <span aria-hidden>▾</span>
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="ind-choice-list" role="listbox" aria-label={param.label} style={style} onKeyDown={onListKey}>
            {(param.choices ?? []).map((c) => (
              <button
                key={c.value}
                type="button"
                role="option"
                className="ind-option"
                tabIndex={c.value === value ? 0 : -1}
                aria-selected={c.value === value}
                onClick={() => {
                  onChange(c.value);
                  setOpen(false);
                  button.current?.focus();
                }}
              >
                <span className="ind-option-text">
                  <span>{c.label}</span>
                  {c.description && <span className="ind-option-note">{c.description}</span>}
                </span>
                <span className="ind-option-tick" aria-hidden>
                  {c.value === value ? '✓' : ''}
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
