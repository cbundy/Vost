import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Source } from '../../../shared/timeframes.ts';
import type { DataProvider } from '../lib/providers/http';
import { useTopKeydown } from '../lib/useDialogKeys';
import { useStore } from '../state/store';

/** Where the provider's bars come from under the Build setting. */
export function useIntervalSource(provider: DataProvider): Source {
  const build = useStore((s) => s.buildTimeframes);
  return build && !provider.offline ? 'built' : 'native';
}

/**
 * The floating panel of the interval picker and the legend's list, under its
 * anchor and inside the viewport (the toolbar row scrolls, so it is not placed
 * inside it). Closes on Escape, on a press outside it and its anchor, and when
 * the window changes width.
 */
export function IntervalPopover({
  anchor,
  label,
  className,
  onClose,
  onKey,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  className: string;
  /** `refocus` is true when the keyboard closed it. */
  onClose: (refocus: boolean) => void;
  /** Keys other than Escape. */
  onKey?: (ev: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const pop = ref.current;
    if (!pop || !anchor.isConnected) return;
    const at = anchor.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const top = at.bottom + 6;
    pop.style.top = `${top}px`;
    pop.style.left = `${Math.max(8, Math.min(at.left, clientWidth - 8 - pop.offsetWidth))}px`;
    pop.style.maxHeight = `${clientHeight - top - 8}px`;
  });

  useTopKeydown(true, (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      onClose(true);
    } else onKey?.(ev);
  });

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const width = window.innerWidth;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Element;
      // A help popover opened from inside is portalled to the body: a press on it is not a press outside.
      if (!ref.current?.contains(target) && !anchor.contains(target) && !target.closest?.('.help-popover')) close.current(false);
    };
    // Only the width: a phone's keyboard changes the height while the form is typed into.
    const onResize = () => {
      if (window.innerWidth !== width) close.current(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor]);

  return createPortal(
    <div ref={ref} className={`interval-pop ${className}`} role="dialog" aria-label={label} tabIndex={-1}>
      {children}
    </div>,
    document.body,
  );
}
