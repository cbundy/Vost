import { useEffect, useState, type ReactNode } from 'react';
import { ROW_TICKS } from '../lib/footprintSettings';
import { chartTheme, theme } from '../lib/theme';
import { COLOR_SCHEMES, paletteOf, type SchemeColors } from '../lib/tpoColors';
import { TPO_HELP, tpoHelpHref, type TpoHelpId } from '../lib/tpoHelp';
import {
  BLOCK_DISPLAY_OPTIONS,
  BLOCK_OPTIONS,
  COLOR_MODE_OPTIONS,
  EXTEND_LINE_OPTIONS,
  FONT_OPTIONS,
  FONT_WEIGHT_OPTIONS,
  LEVEL_LINE_OPTIONS,
  MAX_THICKNESS,
  SESSION_OPTIONS,
  SESSION_ZONE_OPTIONS,
  TRADING_HOUR_OPTIONS,
  VALUE_AREA_METHOD_OPTIONS,
  type TpoLevel,
} from '../lib/tpoSettings';
import { useChart } from '../state/chartContext';
import { HelpPopover } from './HelpPopover';
import { IntervalSelect } from './IndicatorVisibilityTab';
import { Modal } from './Modal';
import { NumField } from './NumField';
import { OptionListbox } from './OptionListbox';

const TABS = ['General', 'Color', 'Profile', 'Volume', 'Style', 'Visibility'] as const;
type Tab = (typeof TABS)[number];
/** How often the automatic row size is asked for: the chart under the dialog moves with its trades. */
const TICKS_MS = 500;

function Help({ id }: { id: TpoHelpId }) {
  const { title, text, anchor } = TPO_HELP[id];
  return <HelpPopover title={title} text={text} href={tpoHelpHref(anchor)} />;
}

function Row({ help, hint, children }: { help: TpoHelpId; hint?: string; children: ReactNode }) {
  return (
    <div className="ds-row">
      <span className="ds-label">
        {TPO_HELP[help].title}
        {hint && <span className="ds-readout">{hint}</span>}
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

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The minutes after midnight of a 24-hour `h:mm` or `hh:mm`, or null. */
export function parseTime(text: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** A time of day that keeps what is typed and only passes on a valid one. */
function TimeField({ label, minutes, disabled, onCommit }: { label: string; minutes: number; disabled: boolean; onCommit(minutes: number): void }) {
  const [text, setText] = useState(() => hhmm(minutes));
  const wrong = parseTime(text) === null;
  return (
    <span className="ds-num">
      <input
        type="text"
        inputMode="numeric"
        maxLength={5}
        value={text}
        aria-label={label}
        aria-invalid={wrong}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          const next = parseTime(e.target.value);
          if (next !== null) onCommit(next);
        }}
      />
      {wrong && (
        <span className="ds-error" role="alert">
          Enter a time as hh:mm.
        </span>
      )}
    </span>
  );
}

/** A count of blocks or profiles: a whole number, 0 for none. */
function CountField({ label, value, onCommit }: { label: string; value: number; onCommit(n: number): void }) {
  return (
    <NumField
      label={label}
      value={value}
      min={0}
      step={1}
      refusal="Enter a whole number."
      onCommit={(n) => {
        if (!Number.isSafeInteger(n)) return false;
        onCommit(n);
      }}
    />
  );
}

function Swatches({ colors }: { colors: readonly string[] }) {
  return (
    <span className="tpo-swatches" aria-hidden="true">
      {colors.map((color, i) => (
        <span key={i} style={{ background: color }} />
      ))}
    </span>
  );
}

/** The settings of the chart's Time Price Opportunity. Every edit shows on the chart at once and closing keeps it. */
export function TpoSettingsDialog({ autoTicks, onClose }: { autoTicks(): number | null; onClose(): void }) {
  const settings = useChart((s) => s.tpoSettings);
  const set = useChart((s) => s.setTpoSettings);
  const timeframe = useChart((s) => s.timeframe);
  const [tab, setTab] = useState<Tab>('General');
  const [ticks, setTicks] = useState(autoTicks);
  useEffect(() => {
    const timer = setInterval(() => setTicks(autoTicks()), TICKS_MS);
    return () => clearInterval(timer);
  }, [autoTicks]);

  const rowSizes = [{ value: null as number | null, label: 'Auto' }, ...ROW_TICKS.map((n) => ({ value: n as number | null, label: `${n} ${n === 1 ? 'tick' : 'ticks'}` }))];
  const ownHours = settings.tradingHour === 'custom';
  const custom = settings.customColors ?? paletteOf({ ...settings, customColorsOn: false });
  const setCustom = (at: number, color: string) => set({ customColors: custom.map((c, i) => (i === at ? color : c)) as unknown as SchemeColors });

  const levelColor = (level: TpoLevel, label: string) => (
    <input type="color" aria-label={`${label} color`} value={settings[`${level}Color`] ?? theme.text} disabled={!settings[`${level}On`]} onChange={(e) => set({ [`${level}Color`]: e.target.value })} />
  );
  const thickness = (level: TpoLevel, label: string) => (
    <NumField
      label={`${label} thickness`}
      value={settings[`${level}Thickness`]}
      min={0}
      max={MAX_THICKNESS}
      step={1}
      disabled={!settings[`${level}On`]}
      refusal="Enter a whole number."
      onCommit={(n) => {
        if (!Number.isInteger(n)) return false;
        set({ [`${level}Thickness`]: n });
      }}
    />
  );
  const levelSwitch = (key: `${TpoLevel}On` | `${TpoLevel}Label`, label: string, disabled?: boolean) => (
    <Switch label={label} on={settings[key]} disabled={disabled} onToggle={() => set({ [key]: !settings[key] })} />
  );

  return (
    <Modal title="Time Price Opportunity" onClose={onClose} width={420} className="ind-settings fp-settings tpo-settings">
      <div className="ds-tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ds-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="ds-panel" role="tabpanel" aria-label={tab} key={tab}>
        {tab === 'General' && (
          <>
            <Row help="session">
              <OptionListbox label="Session type" options={SESSION_OPTIONS} value={settings.session} onChange={(session) => set({ session })} />
            </Row>
            <Row help="profileLength" hint="0 = off">
              <CountField label="Profile length" value={settings.profileLength} onCommit={(profileLength) => set({ profileLength })} />
            </Row>
            <Row help="customSessions">
              <Switch label="Custom sessions" on={settings.customSessions} onToggle={() => set({ customSessions: !settings.customSessions })} />
            </Row>
            <Row help="dayEvening">
              <Switch
                label="Day / evening sessions (RTH / ETH)"
                on={settings.dayEvening}
                disabled={!settings.customSessions || settings.session !== 'daily'}
                onToggle={() => set({ dayEvening: !settings.dayEvening })}
              />
            </Row>
            <Row help="tradingHour">
              <OptionListbox label="Trading hour" options={TRADING_HOUR_OPTIONS} value={settings.tradingHour} onChange={(tradingHour) => set({ tradingHour })} />
            </Row>
            <Row help="startTime">
              <TimeField label="Start time" minutes={settings.startMinutes} disabled={!ownHours} onCommit={(startMinutes) => set({ startMinutes })} />
            </Row>
            <Row help="endTime">
              <TimeField label="End time" minutes={settings.endMinutes} disabled={!ownHours} onCommit={(endMinutes) => set({ endMinutes })} />
            </Row>
            <Row help="timeZone">
              <OptionListbox label="Timezone" options={SESSION_ZONE_OPTIONS} value={settings.timeZone} disabled={!ownHours} onChange={(timeZone) => set({ timeZone })} />
            </Row>
            <h3 className="ds-section">Calculation</h3>
            <Row help="blockSize">
              <OptionListbox label="Block size" options={BLOCK_OPTIONS} value={settings.blockMinutes} onChange={(blockMinutes) => set({ blockMinutes })} />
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
            <Row help="composite">
              <CountField label="Rolling composite sessions" value={settings.compositeSessions} onCommit={(compositeSessions) => set({ compositeSessions })} />
            </Row>
          </>
        )}
        {tab === 'Color' && (
          <>
            <h3 className="ds-section">Palette</h3>
            <Row help="colorScheme">
              <OptionListbox
                label="Color scheme"
                options={COLOR_SCHEMES}
                value={settings.colorScheme}
                columns={2}
                listClassName="tpo-schemes"
                renderOption={(o) => <Swatches colors={COLOR_SCHEMES.find((c) => c.value === o.value)!.colors} />}
                onChange={(colorScheme) => set({ colorScheme })}
              />
            </Row>
            <Row help="customColors">
              <Switch
                label="Custom colors"
                on={settings.customColorsOn}
                // The first time, they start as the chosen scheme's.
                onToggle={() => set({ customColorsOn: !settings.customColorsOn, customColors: custom })}
              />
            </Row>
            {settings.customColorsOn && (
              <Row help="customSwatches">
                {custom.map((color, i) => (
                  <input key={i} type="color" aria-label={`Custom color ${i + 1}`} value={color} onChange={(e) => setCustom(i, e.target.value)} />
                ))}
              </Row>
            )}
            <h3 className="ds-section">Block styling</h3>
            <Row help="blockDisplay">
              <OptionListbox label="Block display" options={BLOCK_DISPLAY_OPTIONS} value={settings.blockDisplay} onChange={(blockDisplay) => set({ blockDisplay })} />
            </Row>
            <Row help="font">
              <OptionListbox label="Font" options={FONT_OPTIONS} value={settings.font} onChange={(font) => set({ font })} />
            </Row>
            <Row help="fontWeight">
              <OptionListbox label="Font weight" options={FONT_WEIGHT_OPTIONS} value={settings.fontWeight} onChange={(fontWeight) => set({ fontWeight })} />
            </Row>
            <Row help="colorMode">
              <OptionListbox label="Color mode" options={COLOR_MODE_OPTIONS} value={settings.colorMode} onChange={(colorMode) => set({ colorMode })} />
            </Row>
            <Row help="colorPerSession">
              <Switch label="Color each session differently" on={settings.colorPerSession} onToggle={() => set({ colorPerSession: !settings.colorPerSession })} />
            </Row>
            <Row help="outsideVa">
              <Switch label="Outside VA colors" on={settings.outsideVa} onToggle={() => set({ outsideVa: !settings.outsideVa })} />
            </Row>
            <Row help="outsideColor">
              <input
                type="color"
                aria-label="Outside VA color"
                value={settings.outsideColor ?? chartTheme.text}
                disabled={!settings.outsideVa}
                onChange={(e) => set({ outsideColor: e.target.value })}
              />
            </Row>
            <Row help="highlightStartEnd">
              <Switch label="Highlight start/end" on={settings.highlightStartEnd} onToggle={() => set({ highlightStartEnd: !settings.highlightStartEnd })} />
            </Row>
            <Row help="highlightOpen">
              <Switch label="Highlight open" on={settings.highlightOpen} onToggle={() => set({ highlightOpen: !settings.highlightOpen })} />
            </Row>
            <Row help="highlightClose">
              <Switch label="Highlight close" on={settings.highlightClose} onToggle={() => set({ highlightClose: !settings.highlightClose })} />
            </Row>
            <h3 className="ds-section">Level lines</h3>
            <Row help="levelLineStyle">
              <OptionListbox label="Line style" options={LEVEL_LINE_OPTIONS} value={settings.levelLineStyle} onChange={(levelLineStyle) => set({ levelLineStyle })} />
            </Row>
          </>
        )}
        {tab === 'Profile' && (
          <>
            <h3 className="ds-section">Value area</h3>
            <Row help="valueAreaPct">
              <NumField label="Value Area" value={settings.valueAreaPct} min={1} max={100} onCommit={(valueAreaPct) => set({ valueAreaPct })} />
            </Row>
            <Row help="valueAreaMethod">
              <OptionListbox label="Value area method" options={VALUE_AREA_METHOD_OPTIONS} value={settings.valueAreaMethod} onChange={(valueAreaMethod) => set({ valueAreaMethod })} />
            </Row>
            <Row help="valueAreaFromVolume">
              <Switch label="Value area from volume" on={settings.valueAreaFromVolume} onToggle={() => set({ valueAreaFromVolume: !settings.valueAreaFromVolume })} />
            </Row>
            <h3 className="ds-section">Core levels</h3>
            <Row help="extendLines">
              <OptionListbox label="Extend lines" options={EXTEND_LINE_OPTIONS} value={settings.extendLines} onChange={(extendLines) => set({ extendLines })} />
            </Row>
            <Row help="midpoint">
              <Switch label="Midpoint" on={settings.midpoint} onToggle={() => set({ midpoint: !settings.midpoint })} />
            </Row>
            <Row help="pocOn">{levelSwitch('pocOn', 'Point of Control (POC)')}</Row>
            <Row help="pocColor">{levelColor('poc', 'POC')}</Row>
            <Row help="pocThickness">{thickness('poc', 'POC')}</Row>
            <Row help="pocLabel">{levelSwitch('pocLabel', 'Show POC label', !settings.pocOn)}</Row>
            <Row help="vahOn">{levelSwitch('vahOn', 'Value Area High (VAH)')}</Row>
            <Row help="vahColor">{levelColor('vah', 'VAH')}</Row>
            <Row help="vahThickness">{thickness('vah', 'VAH')}</Row>
            <Row help="vahLabel">{levelSwitch('vahLabel', 'Show VAH label', !settings.vahOn)}</Row>
            <Row help="valOn">{levelSwitch('valOn', 'Value Area Low (VAL)')}</Row>
            <Row help="valColor">{levelColor('val', 'VAL')}</Row>
            <Row help="valThickness">{thickness('val', 'VAL')}</Row>
            <Row help="valLabel">{levelSwitch('valLabel', 'Show VAL label', !settings.valOn)}</Row>
            <Row help="initialBalance">
              <Switch label="Initial balance" on={settings.initialBalance} onToggle={() => set({ initialBalance: !settings.initialBalance })} />
            </Row>
            <Row help="singlePrints">
              <Switch label="Single prints" on={settings.singlePrints} onToggle={() => set({ singlePrints: !settings.singlePrints })} />
            </Row>
          </>
        )}
        {tab === 'Volume' && (
          <>
            <Row help="volumeProfile">
              <Switch label="Volume profile" on={settings.volumeProfile} onToggle={() => set({ volumeProfile: !settings.volumeProfile })} />
            </Row>
            <h3 className="ds-section">Filters</h3>
            <Row help="volumeThreshold">
              <NumField label="Volume threshold" value={settings.volumeThreshold} min={0} disabled={!settings.volumeProfile} onCommit={(volumeThreshold) => set({ volumeThreshold })} />
            </Row>
          </>
        )}
        {tab === 'Style' && (
          <>
            <h3 className="ds-section">Price marker</h3>
            <Row help="pocAxisLabel">
              <Switch label="Axis label" on={settings.pocAxisLabel} onToggle={() => set({ pocAxisLabel: !settings.pocAxisLabel })} />
            </Row>
            <Row help="pocNameLabel">
              <Switch label="Name label" on={settings.pocNameLabel} disabled={!settings.pocAxisLabel} onToggle={() => set({ pocNameLabel: !settings.pocNameLabel })} />
            </Row>
            <Row help="pocPriceLine">
              <Switch label="Price line" on={settings.pocPriceLine} onToggle={() => set({ pocPriceLine: !settings.pocPriceLine })} />
            </Row>
          </>
        )}
        {tab === 'Visibility' && (
          <>
            <Row help="allIntervals">
              {/* Off, the list starts with the chart's own interval. */}
              <Switch label="All intervals" on={settings.showOn === null} onToggle={() => set({ showOn: settings.showOn ? null : [timeframe] })} />
            </Row>
            {settings.showOn && (
              <Row help="intervals">
                <IntervalSelect showOn={settings.showOn} timeframe={timeframe} onShowOn={(showOn) => set({ showOn })} />
              </Row>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
