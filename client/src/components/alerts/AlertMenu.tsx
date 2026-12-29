/** The drop-down list of the alert view: a button and a listbox under it, worked with the arrow keys, Home, End and Enter. */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopover } from '../../lib/useAnchoredPopover';

export interface MenuItem {
  value: string;
  label: string;
  /** A word on the right, such as a condition's kind. */
  tag?: string;
}

export interface MenuGroup {
  title?: string;
  items: readonly MenuItem[];
}

const MIN_LIST_WIDTH = 180;

export function AlertMenu({
  label,
  groups,
  value,
  onSelect,
  children,
  keepFocus,
}: {
  label: string;
  groups: readonly MenuGroup[];
  /** The chosen item, ticked; absent for a menu of actions. */
  value?: string;
  onSelect: (value: string) => void;
  /** What the button shows. */
  children: ReactNode;
  /** The choice moves the focus itself: the button does not take it back. */
  keepFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';
  // Focusing the chosen option also scrolls it into view.
  useEffect(() => {
    if (!open || !placed) return;
    const list = pop.current;
    (list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]'))?.focus();
  }, [open, placed]);

  const onListKey = (e: KeyboardEvent) => {
    const options = [...(pop.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : null;
    // Tab leaves a listbox whole: its options are one stop.
    if (e.key === 'Tab') {
      if (e.shiftKey) e.preventDefault();
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (to === null) return onKeyDown(e);
    e.preventDefault();
    options[Math.min(options.length - 1, Math.max(0, to))]?.focus();
  };

  const choose = (next: string) => {
    setOpen(false);
    if (!keepFocus) button.current?.focus();
    onSelect(next);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        className="alert-create-select"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          setOpen(true);
        }}
      >
        {children}
        <span className="alert-create-chevron" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            className="alert-create-list"
            role="listbox"
            aria-label={label}
            style={{ ...style, width: Math.max(MIN_LIST_WIDTH, button.current?.offsetWidth ?? 0) }}
            onKeyDown={onListKey}
          >
            {groups.map((g, i) => (
              <div key={g.title ?? i} role={g.title ? 'group' : 'presentation'} aria-label={g.title}>
                {g.title && (
                  <div className="alert-create-list-head" aria-hidden="true">
                    {g.title}
                  </div>
                )}
                {g.items.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    role="option"
                    className="alert-create-option"
                    tabIndex={-1}
                    aria-selected={item.value === value}
                    onClick={() => choose(item.value)}
                  >
                    <span>{item.label}</span>
                    <span className="alert-create-tag">{item.tag}</span>
                    {value !== undefined && (
                      <span className="alert-create-tick" aria-hidden="true">
                        {item.value === value ? '✓' : ''}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
