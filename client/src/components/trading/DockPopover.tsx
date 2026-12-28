import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTopKeydown } from '../../lib/useDialogKeys';

const GAP = 6;
const MARGIN = 8;

/**
 * A button at the right of the dock's tab strip with a panel above it. The
 * panel is fixed to the window, so a collapsed dock does not clip it.
 */
export function DockPopover({ label, title, className, popClass, button, children }: {
  label: string;
  title: string;
  className: string;
  popClass: string;
  button: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ right: number; bottom: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos({ right: Math.max(MARGIN, window.innerWidth - r.right), bottom: window.innerHeight - r.top + GAP });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (!popRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    setOpen(false);
    btnRef.current?.focus();
  });

  return (
    <>
      <button ref={btnRef} type="button" className={className} title={title} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {button}
      </button>
      {open && (
        <div ref={popRef} className={`dock-pop ${popClass}`} role="dialog" aria-label={label} style={pos ?? { right: -9999, bottom: 0 }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </>
  );
}
