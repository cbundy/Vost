import { useEffect, useState, type ReactNode } from 'react';
import { ROW_TICKS } from '../lib/footprintSettings';
import { TPO_HELP, tpoHelpHref, type TpoHelpId } from '../lib/tpoHelp';
import { BLOCK_OPTIONS, SESSION_OPTIONS, SESSION_ZONE_OPTIONS, TRADING_HOUR_OPTIONS } from '../lib/tpoSettings';
import { useChart } from '../state/chartContext';
import { HelpPopover } from './HelpPopover';
import { Modal } from './Modal';
import { NumField } from './NumField';
import { OptionListbox } from './OptionListbox';

const TABS = ['General', 'Color', 'Profile', 'Volume', 'Style', 'Visibility'] as const;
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

/** The settings of the chart's Time Price Opportunity. Every edit shows on the chart at once and closing keeps it. */
export function TpoSettingsDialog({ autoTicks, onClose }: { autoTicks(): number | null; onClose(): void }) {
  const settings = useChart((s) => s.tpoSettings);
  const set = useChart((s) => s.setTpoSettings);
  const [ticks, setTicks] = useState(autoTicks);
  useEffect(() => {
    const timer = setInterval(() => setTicks(autoTicks()), TICKS_MS);
    return () => clearInterval(timer);
  }, [autoTicks]);

  const rowSizes = [{ value: null as number | null, label: 'Auto' }, ...ROW_TICKS.map((n) => ({ value: n as number | null, label: `${n} ${n === 1 ? 'tick' : 'ticks'}` }))];
  const ownHours = settings.tradingHour === 'custom';

  return (
    <Modal title="Time Price Opportunity" onClose={onClose} width={420} className="ind-settings fp-settings tpo-settings">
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
      </div>
    </Modal>
  );
}
