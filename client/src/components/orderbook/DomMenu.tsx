/** A small menu of the DOM header: one choice of a few, closed by Escape and a click outside. */
import { useEffect, useRef, useState } from 'react';
import { useTopKeydown } from '../../lib/useDialogKeys';
import { ChevronDownIcon } from '../Icons';

export function DomMenu<T>({
  name,
  value,
  options,
  text,
  title,
  disabled,
  onPick,
}: {
  /** What is chosen, such as "Price step". */
  name: string;
  value: T;
  options: readonly T[];
  text: (option: T) => string;
  title?: string;
  disabled?: boolean;
  onPick: (option: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    setOpen(false);
    trigger.current?.focus();
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (ev: MouseEvent) => {
      if (!wrap.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  return (
    <div className="dom-size" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="ghost dom-size-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name} ${text(value)}`}
        title={title ?? name}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {text(value)}
        <ChevronDownIcon />
      </button>
      {open && (
        <div className="dom-size-menu" role="menu" aria-label={name}>
          {options.map((option, i) => (
            <button
              key={i}
              type="button"
              className="dom-size-item"
              role="menuitemradio"
              aria-checked={option === value}
              onClick={() => {
                onPick(option);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              {text(option)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
