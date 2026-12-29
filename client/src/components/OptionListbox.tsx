import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';

/** A list of choices opened from a button: each with its description when it has one, the chosen one ticked. */
export function OptionListbox<T>({
  label,
  options,
  value,
  shown,
  disabled,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string; description?: string }>;
  value: T;
  /** What the closed button reads, when not the chosen option's label. */
  shown?: string;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';
  // Focusing the chosen option also scrolls it into view.
  useEffect(() => {
    if (open && placed) pop.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
  }, [open, placed]);
  const chosen = options.find((c) => c.value === value);

  const onListKey = (e: KeyboardEvent) => {
    const items = [...(pop.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to === null) return onKeyDown(e);
    e.preventDefault();
    items[Math.min(items.length - 1, Math.max(0, to))]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" role="combobox" className="ind-choice" aria-label={label} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        <span>{shown ?? chosen?.label}</span>
        <span aria-hidden>▾</span>
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="ind-choice-list" role="listbox" aria-label={label} style={style} onKeyDown={onListKey}>
            {options.map((c) => (
              <button
                key={String(c.value)}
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
