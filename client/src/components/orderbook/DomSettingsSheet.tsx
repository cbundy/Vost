/** The DOM settings, sliding over the lower part of the panel. */
import { useEffect, useRef } from 'react';
import { DOM_THEMES, type DomSettings } from '../../lib/domSettings';
import { useAppearance } from '../../lib/theme';
import { useTopKeydown } from '../../lib/useDialogKeys';
import { useStore } from '../../state/store';
import { CloseIcon, ResetIcon } from '../Icons';
import { ladderColors } from './DomLadderCanvas';

type Flag = Exclude<keyof DomSettings, 'theme'>;

const GROUPS: ReadonlyArray<{ title: string; rows: ReadonlyArray<[Flag, string]> }> = [
  { title: 'COLUMNS', rows: [['svp', 'SVP'], ['delta', 'DELTA'], ['ps', 'P/S'], ['prints', 'PRINTS']] },
  { title: 'DISPLAY', rows: [['depthCurves', 'Depth curves'], ['edgeSlivers', 'Edge slivers'], ['ghost', 'Full-session ghost']] },
  { title: 'TRADED MARKS', rows: [['imbalance', 'Imbalance marks'], ['bigBoxes', 'Big-volume boxes']] },
];

export function DomSettingsSheet({ onClose }: { onClose: () => void }) {
  const settings = useStore((s) => s.domSettings);
  const setSettings = useStore((s) => s.setDomSettings);
  const reset = useStore((s) => s.resetDomSettings);
  useAppearance(); // the Chart candles swatches follow the chart palette
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);
  useTopKeydown(true, (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    onClose();
  });
  return (
    <>
      <div className="dom-sheet-backdrop" onMouseDown={onClose} />
      <div className="dom-sheet" role="dialog" aria-label="DOM settings">
        <div className="dom-sheet-head">
          <h3>DOM settings</h3>
          <button type="button" className="ghost icon" aria-label="Reset DOM settings" title="Reset to defaults" onClick={reset}>
            <ResetIcon />
          </button>
          <button type="button" className="ghost icon" aria-label="Close DOM settings" title="Close (Esc)" ref={closeRef} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="dom-sheet-body">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h4>{group.title}</h4>
              {group.rows.map(([key, label]) => (
                <div className="dom-sheet-row" key={key}>
                  <span>{label}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings[key]}
                    aria-label={label}
                    className="dom-switch"
                    onClick={() => setSettings({ [key]: !settings[key] })}
                  >
                    <span aria-hidden="true">{settings[key] ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
              ))}
            </section>
          ))}
          <section>
            <h4 id="dom-theme-title">LADDER THEME</h4>
            <div role="radiogroup" aria-labelledby="dom-theme-title">
              {DOM_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.theme === t.id}
                  className="dom-theme-row"
                  onClick={() => setSettings({ theme: t.id })}
                >
                  <span>{t.name}</span>
                  <span className="dom-swatches" aria-hidden="true">
                    {ladderColors(t.id).map((color, i) => (
                      <i key={i} style={{ background: color }} />
                    ))}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
