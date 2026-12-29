import { useState } from 'react';
import type { Alert } from '../../../../shared/alerts.ts';
import { STATUS_LABEL, alertTab, deleteAlert, editAlert, fmtLevel, rowSummary } from '../../lib/alerts';
import { fmtTime } from '../../lib/format';
import { useAlerts } from '../../state/alerts';

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** One alert of the panel's list, with pause or resume, edit and delete. */
export function AlertRow({ alert, timeZone, onError }: { alert: Alert; timeZone: string; onError: (text: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const upsert = useAlerts((s) => s.upsert);
  const remove = useAlerts((s) => s.remove);
  const openEdit = useAlerts((s) => s.openEdit);
  const when = (ms: number): string => fmtTime(ms / 1000, { timeZone });

  /** Runs one call on the alert, with the row's buttons off and its failure shown by the panel. */
  const run = (call: Promise<void>): void => {
    setBusy(true);
    onError(null);
    call.catch((err: unknown) => onError(errorText(err))).finally(() => setBusy(false));
  };
  const pause = (): void => run(editAlert(alert.id, { status: alert.status === 'paused' ? 'active' : 'paused' }).then(upsert));
  const del = (): void => run(deleteAlert(alert.id).then(() => remove(alert.id)));

  return (
    <li className={`alerts-item ${alert.status}`} data-testid="alert-row">
      <div className="alerts-item-head">
        <b>{alert.symbol}</b>
        <span className="muted-2">{alert.provider}</span>
        <span className="alerts-interval muted-2">{alert.interval}</span>
        <span className={`alerts-status ${alert.status}`}>{STATUS_LABEL[alert.status]}</span>
      </div>
      <div className="alerts-summary">{rowSummary(alert)}</div>
      {alert.note && <div className="alerts-note">{alert.note}</div>}
      <div className="alerts-meta muted-2">Created {when(alert.createdAt)}</div>
      {alertTab(alert) === 'history' && (
        <div className="alerts-meta">
          Fired {alert.fireCount} {alert.fireCount === 1 ? 'time' : 'times'}
          {alert.lastFiredAt != null && `, last ${when(alert.lastFiredAt)}`}
        </div>
      )}
      {alert.triggeredAt != null && (
        <div className="alerts-meta">
          Triggered {when(alert.triggeredAt)}
          {alert.triggerPrice != null ? ` at ${fmtLevel(alert.triggerPrice)}` : ''}
          {' - '}
          {alert.telegram === 'sent' && 'Telegram: sent'}
          {alert.telegram === 'failed' && `Telegram: failed${alert.telegramError ? ` (${alert.telegramError})` : ''}`}
          {(alert.telegram === 'off' || !alert.telegram) && 'Telegram: off'}
        </div>
      )}
      {alert.notify?.webhook && alert.webhook && (
        <div className="alerts-meta">{alert.webhook === 'sent' ? 'Webhook: sent' : `Webhook: failed${alert.webhookError ? ` (${alert.webhookError})` : ''}`}</div>
      )}
      <div className="alerts-actions">
        {alertTab(alert) === 'active' && (
          <button disabled={busy} onClick={pause}>
            {alert.status === 'paused' ? 'Resume' : 'Pause'}
          </button>
        )}
        <button disabled={busy} onClick={() => openEdit(alert.id)}>
          Edit
        </button>
        <button disabled={busy} onClick={del}>
          Delete
        </button>
      </div>
    </li>
  );
}
