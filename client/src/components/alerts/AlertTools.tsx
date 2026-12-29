/** The popovers of the Alerts panel's toolbar: add, delete all and settings. */
import { useState } from 'react';
import { sendTelegramTest, type AlertTab } from '../../lib/alerts';
import { INDICATOR_META } from '../../lib/indicatorCompute';
import { pineIndicatorName } from '../../lib/pine/title';
import { useAlerts } from '../../state/alerts';
import { useChart } from '../../state/chartContext';
import { TrashIcon } from '../DrawingIcons';
import { GearIcon } from '../Icons';
import { errorText } from './AlertRow';
import { ToolPopover } from './ToolPopover';

/** What an alert can be set on: the chart's price, and its indicators, which have no alerts yet. */
export function AddAlertMenu() {
  const symbol = useChart((s) => s.symbol);
  const indicators = useChart((s) => s.indicators);
  const pineRuns = useChart((s) => s.pineRuns);
  const openCreate = useAlerts((s) => s.openCreate);
  return (
    <ToolPopover label="Add alert on" icon={<span className="alerts-plus" aria-hidden="true">+</span>}>
      {(close) => (
        <>
          <div className="alerts-pop-head">Alert on</div>
          <button
            type="button"
            className="ghost alerts-pop-row"
            onClick={() => {
              close();
              openCreate();
            }}
          >
            <span>Price</span>
            <span className="muted-2">{symbol}</span>
          </button>
          {indicators.length > 0 && <div className="alerts-pop-head">Indicators</div>}
          {indicators.map((spec) => (
            <button key={spec.id} type="button" className="ghost alerts-pop-row alerts-pop-indicator" disabled>
              <span>{spec.kind === 'pine' ? pineIndicatorName(spec.source ?? '', pineRuns[spec.id]?.result?.declaration.title) : INDICATOR_META[spec.kind].name}</span>
              <span className="alerts-pop-why">There is no alert for that yet</span>
            </button>
          ))}
        </>
      )}
    </ToolPopover>
  );
}

export function DeleteAll({ tab, count, busy, onConfirm }: { tab: AlertTab; count: number; busy: boolean; onConfirm: () => void }) {
  const name = tab === 'active' ? 'Active' : 'History';
  return (
    <ToolPopover label="Delete all alerts" icon={<TrashIcon />} disabled={busy || count === 0}>
      {(close) => (
        <div className="alerts-confirm">
          <span>
            Delete {count === 1 ? 'the 1 alert' : `all ${count} alerts`} on the {name} tab?
          </span>
          <div className="alerts-confirm-actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                close();
                onConfirm();
              }}
            >
              Delete all
            </button>
          </div>
        </div>
      )}
    </ToolPopover>
  );
}

function Telegram({ configured }: { configured: boolean | null }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  if (configured === null) return null;
  if (!configured) {
    return (
      <div className="alerts-telegram" data-testid="telegram-line">
        Telegram is off: set <code>VOST_TELEGRAM_BOT_TOKEN</code> and <code>VOST_TELEGRAM_CHAT_ID</code> on the server to get alerts on your phone.
      </div>
    );
  }
  return (
    <div className="alerts-telegram" data-testid="telegram-line">
      <span>Telegram is on</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setResult(null);
          sendTelegramTest()
            .then(() => setResult({ ok: true, text: 'Test message sent' }))
            .catch((err: unknown) => setResult({ ok: false, text: errorText(err) }))
            .finally(() => setBusy(false));
        }}
      >
        Send test message
      </button>
      {result && (
        <span className={result.ok ? 'alerts-ok' : 'alerts-error'} role="status">
          {result.text}
        </span>
      )}
    </div>
  );
}

export function AlertSettings() {
  const telegram = useAlerts((s) => s.telegramConfigured);
  const sound = useAlerts((s) => s.sound);
  const setSound = useAlerts((s) => s.setSound);
  return (
    <ToolPopover label="Alert settings" icon={<GearIcon />}>
      {() => (
        <>
          <Telegram configured={telegram} />
          <label className="alerts-sound">
            <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Sound
          </label>
        </>
      )}
    </ToolPopover>
  );
}
