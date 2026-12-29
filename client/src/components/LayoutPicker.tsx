import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ARRANGEMENTS,
  CUSTOM_GRID,
  DEFAULT_ARRANGEMENT_ID,
  LAYOUT_COUNTS,
  TRINITY_IDS,
  arrangementsWithCount,
  customArrangementId,
  getArrangement,
  type Arrangement,
  type LayoutLook,
  type LayoutSync,
} from '../lib/layouts';
import { useTopKeydown } from '../lib/useDialogKeys';
import { useStore } from '../state/store';

const SYNC_ROWS: Array<{ key: keyof LayoutSync; label: string; info: string }> = [
  { key: 'symbol', label: 'Symbol', info: 'Changing the symbol on one chart changes it on every chart' },
  { key: 'interval', label: 'Interval', info: 'Changing the interval on one chart changes it on every chart' },
  { key: 'crosshair', label: 'Crosshair', info: 'Moving the crosshair on one chart shows it on every chart' },
  { key: 'time', label: 'Time', info: 'Scrolling or zooming one chart moves every chart to the same time' },
  { key: 'priceScale', label: 'Price scale', info: 'The price scale mode follows on every chart, and its price range on charts of the same symbol' },
  { key: 'dateRange', label: 'Date range', info: 'Applying a date range to one chart applies it to every chart' },
];

const LOOKS: Array<{ id: LayoutLook; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'clean', label: 'Clean' },
];

/** The space the menu keeps to the window's edges. */
const MENU_MARGIN = 8;

const W = 24;
const H = 18;
const PAD = 1.5;

/** An arrangement drawn from its cell data: a rounded frame and the edges shared by two cells. */
export function ArrangementIcon({ arrangement: a }: { arrangement: Arrangement }) {
  const x = (col: number) => PAD + (col / a.cols) * (W - 2 * PAD);
  const y = (row: number) => PAD + (row / a.rows) * (H - 2 * PAD);
  const edges: Array<[number, number, number, number]> = [];
  for (const c of a.cells) {
    if (c.col + c.colSpan < a.cols) edges.push([x(c.col + c.colSpan), y(c.row), x(c.col + c.colSpan), y(c.row + c.rowSpan)]);
    if (c.row + c.rowSpan < a.rows) edges.push([x(c.col), y(c.row + c.rowSpan), x(c.col + c.colSpan), y(c.row + c.rowSpan)]);
  }
  return (
    <svg className="layout-icon" width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true" focusable="false">
      <rect x={PAD} y={PAD} width={W - 2 * PAD} height={H - 2 * PAD} rx="2.5" />
      {edges.map((e, i) => (
        <line key={i} x1={e[0]} y1={e[1]} x2={e[2]} y2={e[3]} />
      ))}
    </svg>
  );
}

/** A chart in miniature: Standard with its legend lines and price scale, Clean with little but the price line. */
function LookThumbnail({ look }: { look: LayoutLook }) {
  return (
    <svg width="100%" viewBox="0 0 108 50" fill="none" aria-hidden="true" focusable="false">
      <path d="M8 9h20" stroke="currentColor" strokeWidth="2.5" />
      {look === 'standard' && (
        <g stroke="currentColor" opacity="0.45" strokeWidth="1.5">
          <path d="M8 15h34M8 20h26" />
          <path d="M87 4v42M92 9h9M92 16h9M92 39h9" />
        </g>
      )}
      <path d={`M8 31l8-5 9 11 10-12 9 9 9-6 8 8 9-7 ${look === 'standard' ? '8 4 6-3' : '12 6 9-4'}`} stroke="currentColor" strokeWidth="1.2" />
      {look === 'standard' ? <path d="M91 25h12M91 31h12" stroke="currentColor" strokeWidth="4" /> : <path d="M93 31h10" stroke="currentColor" strokeWidth="4" />}
    </svg>
  );
}

/** The Standard and Clean cards, a radio group: one tab stop, the arrow keys move the choice. */
function LookCards() {
  const look = useStore((s) => s.look);
  const setLook = useStore((s) => s.setLook);
  return (
    <div
      className="layout-looks"
      role="radiogroup"
      aria-labelledby="layout-look-heading"
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = (LOOKS.findIndex((l) => l.id === look) + step + LOOKS.length) % LOOKS.length;
        setLook(LOOKS[next].id);
        e.currentTarget.querySelectorAll('button')[next].focus();
      }}
    >
      {LOOKS.map((l) => (
        <button key={l.id} type="button" role="radio" className="layout-look-card" aria-checked={look === l.id} tabIndex={look === l.id ? 0 : -1} onClick={() => setLook(l.id)}>
          <span className="layout-look-frame">
            <LookThumbnail look={l.id} />
          </span>
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** One headed part of the menu. */
function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className={`layout-section layout-${id}`} role="group" aria-labelledby={`layout-${id}-heading`}>
      <div className="layout-heading" id={`layout-${id}-heading`}>
        {title}
      </div>
      {children}
    </div>
  );
}

function ArrangementButton({ arrangement, label, selected, onPick }: { arrangement: Arrangement; label: string; selected: boolean; onPick: (id: string) => void }) {
  return (
    <button
      type="button"
      className={`layout-option${selected ? ' selected' : ''}`}
      aria-label={label}
      aria-pressed={selected}
      title={arrangement.label}
      onClick={() => onPick(arrangement.id)}
    >
      <ArrangementIcon arrangement={arrangement} />
    </button>
  );
}

const CUSTOM_CELLS = Array.from({ length: CUSTOM_GRID * CUSTOM_GRID }, (_, i) => ({ c: (i % CUSTOM_GRID) + 1, r: Math.floor(i / CUSTOM_GRID) + 1 }));

/**
 * The hand-sized grid: the cell under the pointer (or focus) lights the block from the top-left that a click makes.
 * At rest it shows the current arrangement, when that is such a grid.
 */
function CustomGrid({ current, onPick }: { current: string; onPick: (id: string) => void }) {
  const [over, setOver] = useState<{ c: number; r: number } | null>(null);
  const block = over ?? CUSTOM_CELLS.find((x) => customArrangementId(x.c, x.r) === current);
  return (
    <div className="layout-cells" onMouseLeave={() => setOver(null)}>
      {CUSTOM_CELLS.map(({ c, r }) => {
        const label = `${c} ${c === 1 ? 'column' : 'columns'} by ${r} ${r === 1 ? 'row' : 'rows'}`;
        return (
          <button
            key={`${c}x${r}`}
            type="button"
            className={`layout-cell${block && c <= block.c && r <= block.r ? ' lit' : ''}`}
            aria-label={label}
            title={label}
            onMouseEnter={() => setOver({ c, r })}
            onFocus={() => setOver({ c, r })}
            onBlur={() => setOver(null)}
            onClick={() => onPick(customArrangementId(c, r))}
          />
        );
      })}
    </div>
  );
}

/** The top bar's "Select layout" button and its menu of the arrangements, grouped by chart count. */
export function LayoutPicker() {
  const arrangementId = useStore((s) => s.arrangementId);
  const setArrangement = useStore((s) => s.setArrangement);
  const sync = useStore((s) => s.sync);
  const setSync = useStore((s) => s.setSync);
  const single = useStore((s) => s.chartOrder.length < 2);
  const copyIndicators = useStore((s) => s.copyIndicatorsToOthers);
  const current = getArrangement(arrangementId) ?? getArrangement(DEFAULT_ARRANGEMENT_ID) ?? ARRANGEMENTS[0];
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const choose = (id: string) => {
    setArrangement(id);
    setOpen(false);
  };

  /* The button sits anywhere along the top bar: keep the menu inside the window, scrolling what does not fit. */
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const menu = menuRef.current;
      if (!menu) return;
      // A margin, not `left`: the stylesheet places the menu (under the button, or fixed at its place in the flow).
      menu.style.marginLeft = '';
      const box = menu.getBoundingClientRect();
      const over = box.right - (document.documentElement.clientWidth - MENU_MARGIN);
      if (over > 0) menu.style.marginLeft = `${-over}px`;
      menu.style.maxHeight = `${window.innerHeight - box.top - MENU_MARGIN}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev: MouseEvent) => {
      if (!wrapRef.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useTopKeydown(open, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    setOpen(false);
    btnRef.current?.focus();
  });

  return (
    <div className="layout-picker" ref={wrapRef}>
      <button
        ref={btnRef}
        className="ghost icon layout-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Select layout"
        title="Select layout"
        onClick={() => setOpen((v) => !v)}
      >
        <ArrangementIcon arrangement={current} />
      </button>
      {open && (
        <div ref={menuRef} className="layout-menu" role="dialog" aria-label="Select layout">
          <Section id="splits" title="Splits">
            {LAYOUT_COUNTS.map((n) => (
              <div className="layout-row" key={n}>
                <span className="layout-count">{n}</span>
                <div className="layout-options">
                  {arrangementsWithCount(n).map((a) => (
                    <ArrangementButton key={a.id} arrangement={a} label={a.label} selected={a.id === current.id} onPick={choose} />
                  ))}
                </div>
              </div>
            ))}
          </Section>
          <Section id="trinity" title="Trinity">
            <div className="layout-options">
              {TRINITY_IDS.map((id) => {
                const a = getArrangement(id)!;
                return <ArrangementButton key={id} arrangement={a} label={`Trinity: ${a.label}`} selected={id === current.id} onPick={choose} />;
              })}
            </div>
          </Section>
          <Section id="custom" title="Custom">
            <CustomGrid current={current.id} onPick={choose} />
          </Section>
          <Section id="sync" title="Sync">
            {SYNC_ROWS.map((r) => (
              <div className="layout-sync-row" key={r.key}>
                <span className="layout-sync-label" id={`layout-sync-${r.key}`}>
                  {r.label}
                </span>
                <button
                  type="button"
                  role="switch"
                  className="layout-pill"
                  title={r.info}
                  aria-checked={sync[r.key]}
                  aria-labelledby={`layout-sync-${r.key}`}
                  onClick={() => setSync(r.key, !sync[r.key])}
                >
                  <span aria-hidden="true">{sync[r.key] ? 'ON' : 'OFF'}</span>
                  <span className="layout-pill-dot" aria-hidden="true" />
                </button>
              </div>
            ))}
            <p className="layout-sync-hint">Sync takes effect once the layout has two or more charts.</p>
          </Section>
          <Section id="look" title="Look">
            <LookCards />
            <p className="layout-look-hint">Clean takes effect once the layout has two or more charts.</p>
            <button type="button" className="layout-copy" disabled={single} onClick={() => copyIndicators()}>
              Copy indicators to other splits
            </button>
          </Section>
        </div>
      )}
    </div>
  );
}
