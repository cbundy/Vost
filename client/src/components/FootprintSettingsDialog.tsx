import { useEffect, useState, type ReactNode } from 'react';
import { FOOTPRINT_HELP, footprintHelpHref, type FootprintHelpId } from '../lib/footprintHelp';
import {
  CANDLE_OPTIONS,
  CANDLE_POSITION_OPTIONS,
  classicPreset,
  DISPLAY_MODE_OPTIONS,
  FOOTPRINT_STAT_ROWS,
  ROW_SPLIT_OPTIONS,
  ROW_TICKS,
  THRESHOLD_UNIT_OPTIONS,
  UNIT_OPTIONS,
  type RowSplit,
  type StatId,
} from '../lib/footprintSettings';
import { useChart } from '../state/chartContext';
import { HelpPopover } from './HelpPopover';
import { Modal } from './Modal';
import { NumField } from './NumField';
import { OptionListbox } from './OptionListbox';

const TABS = ['General', 'Profile', 'Imbalance', 'Filters', 'Colors'] as const;
/** How often the automatic row size is asked for: the chart under the dialog moves with its trades. */
const TICKS_MS = 500;

function Help({ id }: { id: FootprintHelpId }) {
  const { title, text, anchor } = FOOTPRINT_HELP[id];
  return <HelpPopover title={title} text={text} href={footprintHelpHref(anchor)} />;
}

function Row({ help, children }: { help: FootprintHelpId; children: ReactNode }) {
  return (
    <div className="ds-row">
      <span className="ds-label">
        {FOOTPRINT_HELP[help].title}
        <Help id={help} />
      </span>
      <span className="ds-control">{children}</span>
    </div>
  );
}

function Switch({ label, on, onToggle }: { label: string; on: boolean; onToggle(): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="dom-switch" onClick={onToggle}>
      <span aria-hidden="true">{on ? 'ON' : 'OFF'}</span>
    </button>
  );
}

/** The bars of a picture button: each row's segments as [x, width, opacity]. */
const PICTURES: Record<RowSplit, ReadonlyArray<ReadonlyArray<readonly [number, number, number]>>> = {
  none: [[[0, 28, 1]], [[0, 54, 1]], [[0, 40, 1]], [[0, 18, 1]]],
  time: [
    [[0, 6, 0.5], [8, 6, 1], [16, 3, 0.7]],
    [[0, 9, 0.6], [11, 18, 0.8], [31, 14, 1], [47, 7, 0.6]],
    [[0, 5, 1], [7, 12, 0.6], [21, 20, 1]],
    [[0, 8, 1], [10, 8, 0.6]],
  ],
};

function SplitPicture({ split }: { split: RowSplit }) {
  return (
    <svg viewBox="0 0 54 34" width="54" height="34" fill="currentColor" aria-hidden="true" focusable="false">
      {PICTURES[split].map((row, i) => row.map(([x, width, opacity]) => <rect key={`${i}-${x}`} x={x} y={i * 9} width={width} height="7" opacity={opacity} />))}
    </svg>
  );
}

/** The settings of the chart's Volume Footprint. Every edit shows on the chart at once and closing keeps it. */
export function FootprintSettingsDialog({ autoTicks, onClose }: { autoTicks(): number | null; onClose(): void }) {
  const settings = useChart((s) => s.footprintSettings);
  const set = useChart((s) => s.setFootprintSettings);
  const [ticks, setTicks] = useState(autoTicks);
  useEffect(() => {
    const timer = setInterval(() => setTicks(autoTicks()), TICKS_MS);
    return () => clearInterval(timer);
  }, [autoTicks]);

  const rowSizes = [{ value: null as number | null, label: 'Auto' }, ...ROW_TICKS.map((n) => ({ value: n as number | null, label: `${n} ${n === 1 ? 'tick' : 'ticks'}` }))];
  const toggleStat = (id: StatId) => set({ stats: settings.stats.includes(id) ? settings.stats.filter((s) => s !== id) : [...settings.stats, id] });

  return (
    <Modal title="Volume Footprint" onClose={onClose} width={420} className="ind-settings fp-settings">
      <div className="ds-tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => {
          const general = t === 'General';
          return (
            <button key={t} type="button" role="tab" aria-selected={general} className={`ds-tab${general ? ' active' : ''}`} disabled={!general} title={general ? undefined : 'Coming soon'}>
              {t}
            </button>
          );
        })}
      </div>
      <div className="ds-panel" role="tabpanel" aria-label="General">
        <h3 className="ds-section">Data</h3>
        <Row help="unit">
          <OptionListbox label="Unit" options={UNIT_OPTIONS} value={settings.unit} onChange={(unit) => set({ unit })} />
        </Row>
        <Row help="bigTrades">
          <Switch label="Big trades only" on={settings.bigTrades} onToggle={() => set({ bigTrades: !settings.bigTrades })} />
        </Row>
        {settings.bigTrades && (
          <>
            <Row help="minVolume">
              <NumField label="Min cell volume" value={settings.minVolume} min={0} onCommit={(minVolume) => set({ minVolume })} />
            </Row>
            <Row help="thresholdUnit">
              <OptionListbox label="Threshold unit" options={THRESHOLD_UNIT_OPTIONS} value={settings.thresholdUnit} onChange={(thresholdUnit) => set({ thresholdUnit })} />
            </Row>
          </>
        )}
        <h3 className="ds-section">Display</h3>
        <Row help="display">
          <OptionListbox label="Display mode" options={DISPLAY_MODE_OPTIONS} value={settings.display} onChange={(display) => set({ display })} />
        </Row>
        <Row help="splitRows">
          <span className="fp-pictures" role="radiogroup" aria-label="Split rows by">
            {ROW_SPLIT_OPTIONS.map((o) => (
              <label key={o.value} className="fp-picture">
                <button type="button" role="radio" aria-checked={settings.splitRows === o.value} aria-label={o.label} onClick={() => set({ splitRows: o.value })}>
                  <SplitPicture split={o.value} />
                </button>
                <span aria-hidden="true">{o.label}</span>
              </label>
            ))}
          </span>
        </Row>
        <Row help="rowSize">
          <OptionListbox
            label="Row size"
            options={rowSizes}
            value={settings.rowTicks}
            shown={settings.rowTicks === null && ticks !== null ? `Auto (${ticks} ${ticks === 1 ? 'tick' : 'ticks'})` : undefined}
            onChange={(rowTicks) => set({ rowTicks })}
          />
        </Row>
        <Row help="inspector">
          <Switch label="Show hover inspector" on={settings.inspector} onToggle={() => set({ inspector: !settings.inspector })} />
        </Row>
        <Row help="candle">
          <OptionListbox label="Candle" options={CANDLE_OPTIONS} value={settings.candle} onChange={(candle) => set({ candle })} />
        </Row>
        <Row help="candlePosition">
          <OptionListbox
            label="Candle Position"
            options={CANDLE_POSITION_OPTIONS}
            value={settings.candlePosition}
            disabled={settings.candle === 'none'}
            onChange={(candlePosition) => set({ candlePosition })}
          />
        </Row>
        <Row help="preset">
          <button type="button" onClick={() => set(classicPreset(settings))}>
            Apply
          </button>
        </Row>
        <h3 className="ds-section">
          {FOOTPRINT_HELP.stats.title}
          <Help id="stats" />
        </h3>
        <div className="fp-chips" role="group" aria-label="Stats rows">
          {FOOTPRINT_STAT_ROWS.map((r) => (
            <button key={r.id} type="button" className="fp-chip" aria-pressed={settings.stats.includes(r.id)} onClick={() => toggleStat(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
