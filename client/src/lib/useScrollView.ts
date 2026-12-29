/** Where a scrolling list is and how tall it shows, for windowing and for knowing which rows are in view. */
import { useCallback, useRef, useState } from 'react';

export function useScrollView() {
  const [view, setView] = useState({ top: 0, height: 0 });
  const el = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  const measure = useCallback(() => {
    const node = el.current;
    if (!node) return;
    const top = node.scrollTop;
    const height = node.clientHeight;
    setView((v) => (v.top === top && v.height === height ? v : { top, height }));
  }, []);

  /* A callback ref: the list mounts with the panel. */
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      observer.current?.disconnect();
      el.current = node;
      if (!node) return;
      observer.current = new ResizeObserver(measure);
      observer.current.observe(node);
      measure();
    },
    [measure],
  );

  return { ...view, el, ref, onScroll: measure };
}

/** The first and past-the-last row of rows with these tops and heights that show in the view. */
export function rowsInView(offsets: ReadonlyArray<{ top: number; height: number }>, top: number, height: number): [number, number] {
  let first = 0;
  while (first < offsets.length && offsets[first].top + offsets[first].height <= top) first++;
  let last = first;
  while (last < offsets.length && offsets[last].top < top + height) last++;
  return [first, last];
}
