/** Settings > Charts: how history loads, what the chart shows, and when a Pine script's higher timeframe updates. */
import { useStore } from '../../state/store';
import { CHART_TOGGLES, type ChartToggleState } from '../../lib/chartToggles';
import type { HistoryLoading } from '../../lib/historyPaging';

const PINE_OPTIONS: { value: 'forming' | 'finished'; label: string; hint: string }[] = [
  { value: 'forming', label: 'Follow the forming bar (as TradingView)', hint: 'A script that declares a higher timeframe follows its unfinished bar live.' },
  { value: 'finished', label: 'Only finished bars (no repaint)', hint: 'A script that declares a higher timeframe uses only its finished bars, so live values match a reload.' },
];

const HISTORY_OPTIONS: { value: HistoryLoading; label: string; hint: string }[] = [
  { value: 'scroll', label: 'Load as you scroll back', hint: 'Older bars load in pages as you scroll or zoom back.' },
  { value: 'all', label: 'Load all bars at once', hint: 'The Number of bars menu sets how many bars load; nothing pages in later.' },
];

export function ChartsPage() {
  const historyLoading = useStore((s) => s.historyLoading);
  const setHistoryLoading = useStore((s) => s.setHistoryLoading);
  const toggles: ChartToggleState = {
    barCountdown: useStore((s) => s.barCountdown),
    setBarCountdown: useStore((s) => s.setBarCountdown),
    highLowLabels: useStore((s) => s.highLowLabels),
    setHighLowLabels: useStore((s) => s.setHighLowLabels),
    drawByHoldingIntro: useStore((s) => s.drawByHoldingIntro),
    setDrawByHoldingIntro: useStore((s) => s.setDrawByHoldingIntro),
  };
  const pineHigherBars = useStore((s) => s.pineHigherBars);
  const setPineHigherBars = useStore((s) => s.setPineHigherBars);
  return (
    <>
      <section className="settings-group">
        <h3>Chart</h3>
        <div className="settings-card">
        <fieldset className="settings-row">
          <legend>Chart history</legend>
          {HISTORY_OPTIONS.map((o) => (
            <label key={o.value} className="settings-radio">
              <input type="radio" name="historyLoading" value={o.value} checked={historyLoading === o.value} onChange={() => setHistoryLoading(o.value)} />
              <span>
                <span className="settings-radio-label">{o.label}</span>
                <span className="hint settings-radio-hint">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {CHART_TOGGLES.map((t) => (
          <div key={t.key} className="settings-row">
            <label className="settings-radio">
              <input type="checkbox" checked={toggles[t.key]} onChange={(e) => t.set(toggles, e.target.checked)} />
              <span>
                <span className="settings-radio-label">{t.label}</span>
                <span className="hint settings-radio-hint">{t.hint}</span>
              </span>
            </label>
          </div>
        ))}
        </div>
      </section>
      <section className="settings-group">
        <h3>Pine scripts</h3>
        <div className="settings-card">
        <fieldset className="settings-row">
          <legend>Higher timeframes on the live bar</legend>
          {PINE_OPTIONS.map((o) => (
            <label key={o.value} className="settings-radio">
              <input type="radio" name="pineHigherBars" value={o.value} checked={pineHigherBars === o.value} onChange={() => setPineHigherBars(o.value)} />
              <span>
                <span className="settings-radio-label">{o.label}</span>
                <span className="hint settings-radio-hint">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        </div>
      </section>
    </>
  );
}
