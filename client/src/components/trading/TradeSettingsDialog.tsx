import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DEFAULT_TRADE_SETTINGS, FILL_SOUNDS, type FillSound, type TradeSettings } from '../../../../shared/trading.ts';
import { useTrading } from '../../state/trading';
import { SearchIcon } from '../Icons';
import { Modal } from '../Modal';
import { Empty, message, useCanTrade } from './common';
import { playFillSound } from './fillSound';
import { saveSettings, type SettingsPatch } from './settingsSave';
import { filterSections, SHOW_ON_CHART_ROWS, TRADE_SECTIONS, type NumberKey, type TradeControl, type TradeRow } from './tradeRows';
import { useTradingNotices } from './useTradingNotices';

const PAUSE_MINUTES = [5, 15, 30, 60, 120, 240];

/** Saves a change; rejects with the server's reason. */
type Save = (patch: SettingsPatch) => Promise<void>;

function Switch({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`trade-switch${checked ? ' on' : ''}`} onClick={onClick}>
      <span>{checked ? 'ON' : 'OFF'}</span>
      <i aria-hidden="true" />
    </button>
  );
}

/**
 * A typed value saved on Enter or leaving the field. While it is not saved the field keeps the typed text; a
 * refused one goes back to the saved value. Escape closes the dialog and drops it.
 */
function TextSetting({ label, saved, prefix, suffix, placeholder, className, onCommit }: {
  label: string;
  saved: string;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  className?: string;
  onCommit: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const dropped = useRef(false);
  /** The draft on its way: Enter and then leaving the field send it once. */
  const sending = useRef<string | null>(null);
  const commit = () => {
    const text = draft;
    if (text === null || dropped.current || text === sending.current) return;
    if (text.trim() === saved) return setDraft(null);
    sending.current = text;
    // A newer draft, typed while this one was being saved, stays.
    void onCommit(text.trim()).finally(() => {
      sending.current = null;
      setDraft((d) => (d === text ? null : d));
    });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') dropped.current = true;
  };
  return (
    <span className={`trade-field${className ? ` ${className}` : ''}`}>
      {prefix && <span aria-hidden="true">{prefix}</span>}
      <input type="text" inputMode="decimal" aria-label={label} value={draft ?? saved} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
      {suffix && <span aria-hidden="true">{suffix}</span>}
    </span>
  );
}

/** The typed number, or the text itself for the server to refuse. */
const typed = (text: string): number | string => (text !== '' && Number.isFinite(Number(text)) ? Number(text) : text);

function NumberSetting({ label, settings, control, save }: { label: string; settings: TradeSettings; control: Extract<TradeControl, { kind: 'number' }>; save: Save }) {
  const key: NumberKey = control.key;
  const value = settings[key];
  return (
    <TextSetting
      label={label}
      saved={value === null ? '' : String(value)}
      prefix={control.prefix}
      suffix={control.suffix}
      placeholder={control.emptyIsNull ? 'No limit' : undefined}
      onCommit={(text) => save(() => ({ [key]: text === '' && control.emptyIsNull ? null : typed(text) }))}
    />
  );
}

function SoundSetting({ settings, save }: { settings: TradeSettings; save: Save }) {
  // The slider follows the hand and saves when it lets go.
  const [dragged, setDragged] = useState<number | null>(null);
  const volume = dragged ?? settings.soundVolume;
  const commit = () => {
    if (dragged === null) return;
    void save(() => ({ soundVolume: dragged })).finally(() => setDragged((d) => (d === dragged ? null : d)));
  };
  return (
    <span className="trade-sound">
      <select aria-label="Fill sound" value={settings.fillSound} onChange={(e) => {
          // Read now: the patch is worked out later, when React has put the saved value back in the list.
          const fillSound = e.target.value as FillSound;
          void save(() => ({ fillSound }));
        }}>
        {FILL_SOUNDS.map((s) => (
          <option key={s} value={s}>
            {s[0].toUpperCase() + s.slice(1)}
          </option>
        ))}
      </select>
      <input type="range" min={0} max={1} step={0.05} aria-label="Volume" value={volume} onChange={(e) => setDragged(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <button type="button" className="ghost icon" title="Play the sound" aria-label="Play the sound" onClick={() => playFillSound(settings.fillSound, volume)}>
        ▷
      </button>
      <Switch label="Sound on fill" checked={settings.soundOnFill} onClick={() => void save((s) => ({ soundOnFill: !s.soundOnFill }))} />
    </span>
  );
}

function Control({ row, settings, save, onShowOnChart }: { row: TradeRow; settings: TradeSettings; save: Save; onShowOnChart: () => void }) {
  const c = row.control;
  switch (c.kind) {
    case 'toggle':
      return <Switch label={row.label} checked={settings[c.key]} onClick={() => void save((s) => ({ [c.key]: !s[c.key] }))} />;
    case 'number':
      return <NumberSetting label={row.label} settings={settings} control={c} save={save} />;
    case 'sound':
      return <SoundSetting settings={settings} save={save} />;
    case 'pause': {
      const current = settings.pauseOneClickMinutes;
      const options = PAUSE_MINUTES.includes(current) ? PAUSE_MINUTES : [...PAUSE_MINUTES, current].sort((a, b) => a - b);
      return (
        <select
          aria-label={row.label}
          value={current}
          onChange={(e) => {
            const pauseOneClickMinutes = Number(e.target.value);
            void save(() => ({ pauseOneClickMinutes }));
          }}
        >
          {options.map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </select>
      );
    }
    case 'presets':
      return (
        <span className="trade-presets">
          {settings.sizePresets.map((p, i) => (
            <TextSetting
              key={i}
              label={`Size preset ${i + 1}`}
              prefix="$"
              saved={String(p)}
              onCommit={(text) => save((s) => ({ sizePresets: s.sizePresets.map((v, j) => (j === i ? typed(text) : v)) }))}
            />
          ))}
        </span>
      );
    case 'list':
      return (
        <TextSetting
          label={row.label}
          className="trade-field-wide"
          saved={settings[c.key].join(', ')}
          onCommit={(text) => save(() => ({ [c.key]: text.split(',').map((t) => typed(t.trim())) }))}
        />
      );
    case 'show-on-chart':
      return (
        <button type="button" className="ghost icon trade-row-link" aria-label={row.label} onClick={onShowOnChart}>
          ›
        </button>
      );
  }
}

/** A row and, under it, why the server refused its last change. */
function Row({ label, hint, save, children }: { label: string; hint?: string; save: Save; children: (save: Save) => ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const own: Save = (patch) => {
    setError(null);
    return save(patch).catch((err: unknown) => setError(message(err)));
  };
  return (
    <div className="trade-row" data-testid="trade-setting">
      <div className="trade-row-text">
        <span>{label}</span>
        {hint && <span className="hint">{hint}</span>}
      </div>
      {children(own)}
      {error && (
        <div className="trade-row-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function TradeSettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useTrading((s) => s.snapshot?.settings) ?? DEFAULT_TRADE_SETTINGS;
  const canTrade = useCanTrade();
  const notices = useTradingNotices();
  const [page, setPage] = useState<'main' | 'show-on-chart'>('main');
  const [query, setQuery] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const main = page === 'main';
  const searching = query !== null;
  useEffect(() => {
    if (searching) searchRef.current?.focus();
  }, [searching]);
  const sections = filterSections(TRADE_SECTIONS, query ?? '');

  const back = () => {
    if (!main) setPage('main');
    else if (searching) setQuery(null);
    else onClose();
  };

  return (
    <Modal
      title={main ? 'Trade settings' : 'Show on chart'}
      onClose={onClose}
      onBack={back}
      width={640}
      headActions={
        main && (
          <button type="button" className="ghost icon" title="Search settings" aria-label="Search settings" aria-pressed={searching} onClick={() => setQuery(searching ? null : '')}>
            <SearchIcon />
          </button>
        )
      }
    >
      <div className="trade-settings">
        {notices}
        {main && searching && <input ref={searchRef} type="text" className="trade-search" placeholder="Search settings" aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />}
        <fieldset disabled={!canTrade}>
          {main ? (
            <>
              {sections.map((section) => (
                <section key={section.title}>
                  <h3>{section.title}</h3>
                  <div className="trade-card">
                    {section.rows.map((row) => (
                      <Row key={row.label} label={row.label} hint={row.hint} save={saveSettings}>
                        {(save) => <Control row={row} settings={settings} save={save} onShowOnChart={() => setPage('show-on-chart')} />}
                      </Row>
                    ))}
                  </div>
                  {section.note && <p className="hint trade-note">{section.note}</p>}
                </section>
              ))}
              {sections.length === 0 && <Empty>No settings match</Empty>}
            </>
          ) : (
            <div className="trade-card">
              {SHOW_ON_CHART_ROWS.map((r) => (
                <Row key={r.key} label={r.label} save={saveSettings}>
                  {(save) => <Switch label={r.label} checked={settings[r.key]} onClick={() => void save((s) => ({ [r.key]: !s[r.key] }))} />}
                </Row>
              ))}
            </div>
          )}
        </fieldset>
      </div>
    </Modal>
  );
}
