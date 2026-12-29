import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopover } from '../../lib/useAnchoredPopover';

/** A toolbar button of the Alerts panel and the popover it opens, which takes the focus and closes on Escape. */
export function ToolPopover({ label, icon, disabled, children }: { label: string; icon: ReactNode; disabled?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';

  useEffect(() => {
    if (open && placed) pop.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus({ preventScroll: true });
  }, [open, placed]);

  return (
    <>
      <button ref={button} type="button" className="ghost icon alerts-tool" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        {icon}
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="alerts-pop" role="dialog" aria-label={label} style={style} onKeyDown={onKeyDown}>
            {children(() => {
              setOpen(false);
              button.current?.focus();
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
