import { useEffect, useRef, type KeyboardEvent } from 'react';
import { CHART_TYPE_GROUPS, CHART_TYPES, isChartType, ORDER_FLOW_TYPES, type ChartTypeId } from '../lib/chartTypes';
import { useChart } from '../state/chartContext';
import { ChartTypeIcon } from './ChartTypeIcons';
import { TopBarPopover } from './TopBarMore';

export const ORDER_FLOW_HINT = 'Comes with order flow';

/** The entries, grouped as in the reference menu. Unavailable ones stay focusable, so their tooltip can be read. */
function ChartTypeList({ current, onPick }: { current: ChartTypeId; onPick: (type: ChartTypeId) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, []);

  const onKeyDown = (ev: KeyboardEvent) => {
    const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    if (!step || items.length === 0) return;
    ev.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + step + items.length) % items.length].focus();
  };

  const item = (id: ChartTypeId, label: string) => (
    <button key={id} type="button" role="menuitemradio" aria-checked={id === current} onClick={() => onPick(id)}>
      <ChartTypeIcon type={id} />
      <span className="chart-type-label">{label}</span>
      <span className="chart-type-check" aria-hidden="true">
        {id === current ? '\u2713' : ''}
      </span>
    </button>
  );

  return (
    <div className="chart-type-list" role="menu" aria-label="Chart types" ref={listRef} onKeyDown={onKeyDown}>
      {CHART_TYPE_GROUPS.map((group) => (
        <div className="chart-type-group" role="group" key={group[0].id}>
          {group.map((t) => item(t.id, t.label))}
        </div>
      ))}
      <div className="chart-type-group" role="group">
        {ORDER_FLOW_TYPES.map((t) =>
          isChartType(t.id) ? (
            item(t.id, t.label)
          ) : (
            <button key={t.id} type="button" role="menuitemradio" aria-checked={false} aria-disabled="true" title={ORDER_FLOW_HINT}>
              <ChartTypeIcon type={t.id} />
              <span className="chart-type-label">{t.label}</span>
            </button>
          ),
        )}
      </div>
      <div className="chart-type-group" role="group">
        <button type="button" role="menuitemcheckbox" aria-checked={false} aria-disabled="true" title={ORDER_FLOW_HINT}>
          <span className="chart-type-icon" />
          <span className="chart-type-label">
            Hide bars
            <span className="chart-type-sub">Footprint and TPO only</span>
          </span>
        </button>
      </div>
    </div>
  );
}

/** The toolbar's chart type button (showing the current type's icon) and its menu, for the active chart. */
export function ChartTypeMenu({ onPicked }: { onPicked?: () => void }) {
  const chartType = useChart((s) => s.chartType);
  const setChartType = useChart((s) => s.setChartType);
  const label = CHART_TYPES.find((t) => t.id === chartType)?.label ?? '';
  return (
    <TopBarPopover
      label="Chart type"
      title={`Chart type: ${label}`}
      icon={<ChartTypeIcon type={chartType} />}
      align="left"
      buttonClassName="icon chart-type-btn"
      className="chart-type-pop"
    >
      {(close) => (
        <ChartTypeList
          current={chartType}
          onPick={(type) => {
            setChartType(type);
            close(true);
            onPicked?.();
          }}
        />
      )}
    </TopBarPopover>
  );
}
