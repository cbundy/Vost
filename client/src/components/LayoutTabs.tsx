import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { neighbourTab, openTabs } from '../lib/savedLayouts';
import { leaveLayout, useLayoutUi } from '../state/layoutUi';
import { useStore } from '../state/store';
import { PlusIcon } from './Icons';

/** Scrolls the strip, and nothing else on the page, far enough to show the selected tab. */
function revealSelected(strip: HTMLElement): void {
  const tab = strip.querySelector<HTMLElement>('.layout-tab.selected');
  if (!tab) return;
  const view = strip.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  // The room beside the tab for its flared corners.
  const pad = parseFloat(getComputedStyle(strip).paddingLeft) || 0;
  if (box.left - pad < view.left) strip.scrollLeft -= view.left - box.left + pad;
  else if (box.right + pad > view.right) strip.scrollLeft += box.right + pad - view.right;
}

/**
 * The open layouts as tabs beside the layouts button, with "+" for a new one. A click switches, a double-click renames,
 * the x, a middle click or Delete closes the tab (the layout stays saved); Left and Right move between tabs.
 */
export function LayoutTabs() {
  const saved = useStore((s) => s.savedLayouts);
  const dirty = useStore((s) => s.layoutDirty);
  const openLayout = useStore((s) => s.openLayout);
  const newTab = useStore((s) => s.newTab);
  const closeTab = useStore((s) => s.closeTab);
  const setDialog = useLayoutUi((s) => s.setDialog);
  const stripRef = useRef<HTMLDivElement>(null);
  /** The tab to focus once the strip has lost the one that held the focus. */
  const focusNext = useRef<string | null>(null);
  const tabs = openTabs(saved);
  const unsaved = !saved.autosave && dirty;
  const closable = tabs.length > 1;
  const tabButton = (id: string) => stripRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(id)}"]`);

  // Whatever changes which tab is selected or how wide the tabs are.
  const shape = [saved.currentId, unsaved, ...tabs.map((l) => `${l.id} ${l.name}`)].join('\n');
  useLayoutEffect(() => {
    if (stripRef.current) revealSelected(stripRef.current);
    if (focusNext.current) tabButton(focusNext.current)?.focus();
    focusNext.current = null;
  }, [shape]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const observer = new ResizeObserver(() => revealSelected(strip));
    observer.observe(strip);
    return () => observer.disconnect();
  }, []);

  const select = (id: string) => {
    if (id !== saved.currentId) leaveLayout(() => openLayout(id));
  };
  /** `refocus` hands the focus to the neighbour, for a close made from the keyboard. */
  const close = (id: string, refocus = false) => {
    if (!closable) return;
    const run = () => {
      if (refocus) focusNext.current = neighbourTab(useStore.getState().savedLayouts, id) ?? null;
      closeTab(id);
    };
    // Closing another tab leaves the screen as it is, so there is nothing to ask.
    if (id === saved.currentId) leaveLayout(run);
    else run();
  };
  const onKeyDown = (e: KeyboardEvent, id: string) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !['ArrowLeft', 'ArrowRight', 'Delete'].includes(e.key)) return;
    e.preventDefault();
    // The chart's own keys (pan, delete the selected drawing) must not act as well.
    e.stopPropagation();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const step = e.key === 'ArrowLeft' ? -1 : 1;
      const to = tabs[(tabs.findIndex((l) => l.id === id) + step + tabs.length) % tabs.length];
      tabButton(to.id)?.focus();
    } else close(id, true);
  };

  return (
    <div className="layout-tabs">
      <div
        className="layout-tabs-strip"
        role="tablist"
        aria-label="Open layouts"
        ref={stripRef}
        // A mouse wheel turns up and down only; the strip has no scrollbar to drag.
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {tabs.map((l) => {
          const selected = l.id === saved.currentId;
          return (
            <div
              key={l.id}
              role="presentation"
              className={`layout-tab${selected ? ' selected' : ''}`}
              // Stops the middle button's autoscroll, so that it can close the tab.
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => e.button === 1 && close(l.id)}
            >
              <button
                type="button"
                role="tab"
                className="layout-tab-btn"
                data-tab={l.id}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={selected && unsaved ? `${l.name} (unsaved changes)` : l.name}
                onClick={() => select(l.id)}
                onDoubleClick={() => setDialog({ kind: 'rename', id: l.id })}
                onKeyDown={(e) => onKeyDown(e, l.id)}
              >
                <span className="layout-name">{l.name}</span>
                {selected && unsaved && <span className="layout-unsaved" role="img" aria-label="Unsaved changes" />}
              </button>
              {closable ? (
                <button
                  type="button"
                  className="layout-tab-close"
                  aria-label={`Close ${l.name}`}
                  title={`Close ${l.name}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => close(l.id)}
                >
                  <span aria-hidden="true">✕</span>
                </button>
              ) : (
                <span className="layout-tab-close" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
      <span className="layout-tabs-divider" aria-hidden="true" />
      <button type="button" className="layout-tab-new" aria-label="New tab" title="New tab" onClick={() => leaveLayout(newTab)}>
        <PlusIcon />
      </button>
    </div>
  );
}
