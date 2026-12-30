import { useEffect, useState, type ReactNode } from 'react';
import { footprintColors, footprintThemeColors, type FootprintColors } from '../lib/footprintColors';
import { FOOTPRINT_HELP, footprintHelpHref, type FootprintHelpId } from '../lib/footprintHelp';
import {
  CANDLE_OPTIONS,
  CANDLE_POSITION_OPTIONS,
  classicPreset,
  DISPLAY_MODE_OPTIONS,
  FOOTPRINT_STAT_ROWS,
  HIGHLIGHT_ROW_OPTIONS,
  IMBALANCE_METHOD_OPTIONS,
  isImbalanceRatio,
  MAX_IMBALANCE_RATIO,
  MAX_POC_THICKNESS,
  MAX_STACKED_MIN,
  MAX_VALUE_AREA_PCT,
  ROW_SPLIT_OPTIONS,
  ROW_TICKS,
  THRESHOLD_UNIT_OPTIONS,
  UNIT_OPTIONS,
  type FootprintSettings,
  type RowSplit,
  type StatId,
} from '../lib/footprintSettings';
import { colorToHex } from '../lib/plotStyle';
import { useChart } from '../state/chartContext';
import { HelpPopover } from './HelpPopover';
import { Modal } from './Modal';
import { NumField } from './NumField';
import { OptionListbox } from './OptionListbox';

const TABS = ['General', 'Profile', 'Imbalance', 'Filters', 'Colors'] as const;
type Tab = (typeof TABS)[number];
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

function Switch({ label, on, disabled, onToggle }: { label: string; on: boolean; disabled?: boolean; onToggle(): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="dom-switch" disabled={disabled} onClick={onToggle}>
      <span aria-hidden="true">{on ? 'ON' : 'OFF'}</span>
    </button>
  );
}

function WholeField({ label, value, min = 1, max, disabled, onCommit }: { label: string; value: number; min?: number; max: number; disabled?: boolean; onCommit(n: number): void }) {
  return (
    <NumField
      label={label}
      value={value}
      min={min}
      max={max}
      step={1}
      disabled={disabled}
      refusal="Enter a whole number."
      onCommit={(n) => {
        if (!Number.isInteger(n)) return false;
        onCommit(n);
      }}
    />
  );
}

/** The settings that are on or off, by their key. */
type Flag = { [K in keyof FootprintSettings]: FootprintSettings[K] extends boolean ? K : never }[keyof FootprintSettings];

/** The chart's settings, how to change them, and a switch for one that is on or off. */
function useTab() {
  const settings = useChart((s) => s.footprintSettings);
  const set = useChart((s) => s.setFootprintSettings);
  /** `label` names the switch where the row's title is not enough to tell it from another. */
  const toggle = (key: Flag, label: string, disabled = false) => <Switch label={label} on={settings[key]} disabled={disabled} onToggle={() => set({ [key]: !settings[key] })} />;
  return { settings, set, toggle };
}

function ImbalanceTab({ onOpenScanner }: { onOpenScanner?: () => void }) {
  const { settings, set, toggle } = useTab();
  const off = !settings.imbalance;
  return (
    <>
      <Row help="imbalance">{toggle('imbalance', 'Imbalance')}</Row>
      <Row help="stackedMin">
        <WholeField label="Stacked imbalances" value={settings.stackedMin} min={0} max={MAX_STACKED_MIN} disabled={off} onCommit={(stackedMin) => set({ stackedMin })} />
      </Row>
      <Row help="imbalanceColorText">{toggle('imbalanceColorText', 'Color text', off)}</Row>
      <Row help="imbalanceNaked">{toggle('imbalanceNaked', 'Imbalance naked extension', off || settings.stackedMin === 0)}</Row>
      <h3 className="ds-section">Detection</h3>
      <Row help="imbalanceRatio">
        <NumField
          label="Ratio"
          value={settings.imbalanceRatio}
          disabled={off}
          refusal={`Enter a number above 1, up to ${MAX_IMBALANCE_RATIO}.`}
          onCommit={(imbalanceRatio) => {
            if (!isImbalanceRatio(imbalanceRatio)) return false;
            set({ imbalanceRatio });
          }}
        />
      </Row>
      <Row help="skipZero">{toggle('skipZero', 'Skip zero values', off)}</Row>
      <Row help="imbalanceMethod">
        <OptionListbox label="Method" options={IMBALANCE_METHOD_OPTIONS} value={settings.imbalanceMethod} disabled={off} onChange={(imbalanceMethod) => set({ imbalanceMethod })} />
      </Row>
      <Row help="imbalanceMinVolume">
        <NumField label="Minimum Volume" value={settings.imbalanceMinVolume} min={0} disabled={off} onCommit={(imbalanceMinVolume) => set({ imbalanceMinVolume })} />
      </Row>
      <Row help="clusterSearch">
        <button type="button" disabled={!onOpenScanner} title={onOpenScanner ? undefined : 'Not available for this market'} onClick={onOpenScanner}>
          Open scanner
        </button>
      </Row>
    </>
  );
}

function ProfileTab({ liquidations }: { liquidations: boolean }) {
  const { settings, set, toggle } = useTab();
  return (
    <>
      <h3 className="ds-section">Display</h3>
      <Row help="showValue">{toggle('showValue', 'Show Value')}</Row>
      <Row help="totalProfile">{toggle('totalProfile', 'Show total profile')}</Row>
      <Row help="background">{toggle('background', 'Background')}</Row>
      <h3 className="ds-section">Levels</h3>
      <Row help="valueArea">
        <WholeField label="Value Area" value={settings.valueAreaPct} max={MAX_VALUE_AREA_PCT} onCommit={(valueAreaPct) => set({ valueAreaPct })} />
      </Row>
      <Row help="levelsOnScale">{toggle('levelsOnScale', 'Show levels on price scale')}</Row>
      <div className="fp-group" role="group" aria-label="Point of Control">
        <Row help="poc">{toggle('poc', 'Point of Control (POC)')}</Row>
        <Row help="pocThickness">
          <WholeField label="Thickness" value={settings.pocThickness} max={MAX_POC_THICKNESS} disabled={!settings.poc} onCommit={(pocThickness) => set({ pocThickness })} />
        </Row>
        <Row help="pocOutline">{toggle('pocOutline', 'Outline', !settings.poc)}</Row>
        <Row help="pocNaked">{toggle('pocNaked', 'POC naked extension', !settings.poc)}</Row>
      </div>
      <div className="fp-group" role="group" aria-label="Value Area High">
        <Row help="vah">{toggle('vah', 'Value Area High (VAH)')}</Row>
        <Row help="vahNaked">{toggle('vahNaked', 'VAH naked extension', !settings.vah)}</Row>
      </div>
      <div className="fp-group" role="group" aria-label="Value Area Low">
        <Row help="val">{toggle('val', 'Value Area Low (VAL)')}</Row>
        <Row help="valNaked">{toggle('valNaked', 'VAL naked extension', !settings.val)}</Row>
      </div>
      <div className="fp-group" role="group" aria-label="Unfinished auctions">
        <Row help="unfinishedAuctions">{toggle('unfinishedAuctions', 'Unfinished auctions')}</Row>
        <Row help="auctionColor">
          <input type="color" className="ind-swatch" aria-label="Unfinished auction color" value={settings.auctionColor} disabled={!settings.unfinishedAuctions} onChange={(e) => set({ auctionColor: e.target.value })} />
        </Row>
      </div>
      <h3 className="ds-section">Largest &amp; Smallest Row</h3>
      <Row help="highlightRows">
        <OptionListbox label="Highlight" value={settings.highlightRows} options={HIGHLIGHT_ROW_OPTIONS} onChange={(highlightRows) => set({ highlightRows })} />
      </Row>
      <h3 className="ds-section">Liquidations</h3>
      <Row help="liquidations">
        {!liquidations && <span className="fp-note">Not available for this market</span>}
        <Switch label="Liquidation markers" on={liquidations && settings.liquidations} disabled={!liquidations} onToggle={() => set({ liquidations: !settings.liquidations })} />
      </Row>
    </>
  );
}

function FiltersTab() {
  const { settings, set } = useTab();
  return (
    <>
      <Row help="minCellShown">
        <NumField label="Hide cells below" value={settings.minCellShown} min={0} onCommit={(minCellShown) => set({ minCellShown })} />
      </Row>
      <Row help="minValueShown">
        <NumField label="Hide values below" value={settings.minValueShown} min={0} onCommit={(minValueShown) => set({ minValueShown })} />
      </Row>
    </>
  );
}

/** The colour settings, by their key. */
type ColorKey = 'buyColor' | 'sellColor' | 'pocColor' | 'valueAreaColor' | 'imbalanceBuyColor' | 'imbalanceSellColor' | 'textColor';

const NO_COLORS = { buyColor: null, sellColor: null, pocColor: null, valueAreaColor: null, imbalanceBuyColor: null, imbalanceSellColor: null, textColor: null } satisfies Record<ColorKey, null>;

function ColorsTab() {
  const { settings, set } = useTab();
  const colors = footprintColors(footprintThemeColors(), settings);
  /** A colour that is not set shows the one it follows. */
  const swatch = (key: ColorKey, drawn: keyof FootprintColors, label: string) => (
    <input type="color" className="ind-swatch" aria-label={label} value={colorToHex(colors[drawn]) ?? '#000000'} onChange={(e) => set({ [key]: e.target.value })} />
  );
  return (
    <>
      <Row help="buyColor">{swatch('buyColor', 'buy', 'Buy color')}</Row>
      <Row help="sellColor">{swatch('sellColor', 'sell', 'Sell color')}</Row>
      <Row help="pocColor">{swatch('pocColor', 'poc', 'POC color')}</Row>
      <Row help="valueAreaColor">{swatch('valueAreaColor', 'valueArea', 'Value area color')}</Row>
      <Row help="imbalanceBuyColor">{swatch('imbalanceBuyColor', 'imbalanceBuy', 'Imbalance buy color')}</Row>
      <Row help="imbalanceSellColor">{swatch('imbalanceSellColor', 'imbalanceSell', 'Imbalance sell color')}</Row>
      <Row help="textColor">{swatch('textColor', 'cellText', 'Text color')}</Row>
      <Row help="resetColors">
        <button type="button" onClick={() => set(NO_COLORS)}>
          Reset colors
        </button>
      </Row>
    </>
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

/**
 * The settings of the chart's Volume Footprint. Every edit shows on the chart at once and closing keeps it.
 * `liquidations`: whether the chart's market has liquidations to mark. `onOpenScanner` opens Cluster search, absent
 * while there is no footprint to search.
 */
export function FootprintSettingsDialog({
  autoTicks,
  liquidations,
  onClose,
  onOpenScanner,
}: {
  autoTicks(): number | null;
  liquidations: boolean;
  onClose(): void;
  onOpenScanner?: () => void;
}) {
  const settings = useChart((s) => s.footprintSettings);
  const set = useChart((s) => s.setFootprintSettings);
  const [tab, setTab] = useState<Tab>('General');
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
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ds-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="ds-panel" role="tabpanel" aria-label={tab} key={tab}>
        {tab === 'Profile' && <ProfileTab liquidations={liquidations} />}
        {tab === 'Imbalance' && <ImbalanceTab onOpenScanner={onOpenScanner} />}
        {tab === 'Filters' && <FiltersTab />}
        {tab === 'Colors' && <ColorsTab />}
        {tab === 'General' && (
          <>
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
          </>
        )}
      </div>
    </Modal>
  );
}
