/** The view that creates an alert on the chart's market, or edits a stored one, with every option the server takes. */
import { useEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import { ALERT_TRIGGERS, MAX_CONDITIONS, type Alert, type AlertCheck, type AlertTrigger } from '../../../../shared/alerts.ts';
import type { Interval } from '../../../../shared/market.ts';
import { catalogEntry } from '../../../../shared/providerCatalog.ts';
import {
  EXPIRY_OPTIONS,
  TRIGGER_LABEL,
  alertInterval,
  buildEdit,
  buildInput,
  draftFromAlert,
  draftSummary,
  fmtInput,
  intervalRefusal,
  newCondition,
  newDraft,
  validateDraft,
  type AlertDraft,
  type ExpiryOption,
} from '../../lib/alertForm';
import { createAlert, editAlert, fmtLevel } from '../../lib/alerts';
import { fmtTime } from '../../lib/format';
import { useAlerts } from '../../state/alerts';
import { useStore } from '../../state/store';
import { AlertMenu } from './AlertMenu';
import { errorText } from './AlertRow';
import { ConditionRow } from './ConditionRow';
import { NotesBlock } from './NotesBlock';
import { NotifyBlock } from './NotifyBlock';
import { useMarketPrice } from './useMarketPrice';

const CHECKS: ReadonlyArray<{ id: AlertCheck; name: string }> = [
  { id: 'instant', name: 'Instantly' },
  { id: 'close', name: 'On candle close' },
];

const TRIGGERS = [{ items: ALERT_TRIGGERS.map((t) => ({ value: t, label: TRIGGER_LABEL[t] })) }];

/** The panel gives the view a new key for each alert edited and, while creating, when the chart's market changes. */
export function CreateAlertView({
  alert,
  chartProvider,
  chartSymbol,
  chartTimeframe,
  initialLevel,
  targetRef,
}: {
  /** The stored alert being edited; absent when creating one. */
  alert?: Alert;
  chartProvider: string;
  chartSymbol: string;
  chartTimeframe: Interval;
  initialLevel?: number;
  /** The first condition's first field. */
  targetRef: Ref<HTMLInputElement>;
}) {
  const upsert = useAlerts((s) => s.upsert);
  const showList = useAlerts((s) => s.showList);
  const emailConfigured = useAlerts((s) => s.emailConfigured);
  const webhookAvailable = useAlerts((s) => s.webhookAvailable);
  const timeZone = useStore((s) => s.timeZone);
  const provider = alert?.provider ?? chartProvider;
  const symbol = alert?.symbol ?? chartSymbol.trim().toUpperCase();
  const interval = alert?.interval ?? alertInterval(provider, chartTimeframe);
  // A chart on an interval the provider lacks still has a price to show.
  const price = useMarketPrice(provider, symbol, interval ?? catalogEntry(provider)?.timeframes[0] ?? null);
  const [draft, setDraft] = useState<AlertDraft>(() => (alert ? draftFromAlert(alert) : newDraft({ price, level: initialLevel })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A price that arrives after the view opened fills the first target, once and only while it is untouched.
  const seeded = useRef(alert !== undefined || initialLevel !== undefined || price !== undefined);
  useEffect(() => {
    if (seeded.current || price === undefined) return;
    seeded.current = true;
    setDraft((d) => {
      const [first, ...rest] = d.conditions;
      return first.level === '' ? { ...d, conditions: [{ ...first, level: fmtInput(price) }, ...rest] } : d;
    });
  }, [price]);

  const patch = (change: Partial<AlertDraft>) => {
    seeded.current ||= change.conditions !== undefined;
    setDraft((d) => ({ ...d, ...change }));
  };
  const errors = validateDraft(draft);
  const summary = draftSummary(draft);
  const blocked = interval === null ? intervalRefusal(provider) : null;
  const message = errors.first ?? blocked;

  const submit = (ev: FormEvent): void => {
    ev.preventDefault();
    if (message !== null || busy || interval === null) return;
    setBusy(true);
    setError(null);
    const asked = useAlerts.getState().draftSeq;
    (alert ? editAlert(alert.id, buildEdit(draft, alert)) : createAlert(buildInput(draft, { provider, symbol, interval })))
      .then((saved) => {
        upsert(saved);
        // The view may have been left while the request was out.
        const s = useAlerts.getState();
        if (s.view === 'create' && s.draftSeq === asked) showList('active');
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  // The expiry the view opened with, so the choice keeps its words even if that time passes meanwhile.
  const [kept] = useState(() => (draft.expiry === 'keep' ? (alert?.expiresAt ?? null) : null));
  const expiries = [
    ...(kept === null ? [] : [{ value: 'keep', label: `Keep: ${fmtTime(kept / 1000, { timeZone })}` }]),
    ...EXPIRY_OPTIONS.map((o) => ({ value: o.id as string, label: o.label })),
  ];

  return (
    <form className="alert-create" noValidate onSubmit={submit}>
      <div className="alert-create-body">
        <div className="alert-create-market" data-testid="alert-market">
          <span className="alert-create-coin" aria-hidden="true">
            {symbol.charAt(0)}
          </span>
          <span className="alert-create-name">
            <b>{symbol}</b>
            <span className="muted-2">
              {catalogEntry(provider)?.name ?? provider}
              {interval !== null && ` - ${interval}`}
            </span>
          </span>
          <span className="alert-create-price">
            <span className="alert-create-label">Current</span>
            <b>{price === undefined ? '-' : fmtLevel(price)}</b>
          </span>
        </div>
        <div className="alert-create-on">
          <span className="muted">Alert on</span>
          <span>
            <b>Price</b> <span className="muted-2">{symbol}</span>
          </span>
        </div>

        {draft.conditions.map((condition, i) => (
          <ConditionRow
            key={i}
            index={i}
            condition={condition}
            errors={errors.conditions[i]}
            price={price}
            firstRef={i === 0 ? targetRef : undefined}
            onChange={(next) => patch({ conditions: draft.conditions.map((c, j) => (j === i ? next : c)) })}
            onRemove={i === 0 ? undefined : () => patch({ conditions: draft.conditions.filter((_, j) => j !== i) })}
          />
        ))}
        {draft.conditions.length > 1 && <div className="alert-create-hint">All conditions must be true on the same candle.</div>}
        {draft.conditions.length < MAX_CONDITIONS && (
          <button type="button" className="ghost alert-create-add" onClick={() => patch({ conditions: [...draft.conditions, newCondition()] })}>
            <span className="alert-create-plus" aria-hidden="true">
              +
            </span>
            Add condition
          </button>
        )}
        {summary !== null && (
          <div className="alert-create-summary" data-testid="alert-summary">
            {summary}
          </div>
        )}

        <div className="alert-create-section">
          <div className="alert-create-label">Check</div>
          <div className="alert-create-segmented" role="group" aria-label="Check">
            {CHECKS.map((c) => (
              <button key={c.id} type="button" aria-pressed={draft.check === c.id} onClick={() => patch({ check: c.id })}>
                {c.name}
              </button>
            ))}
          </div>
          {draft.check === 'close' && <div className="alert-create-hint">Checks the finished candle only, so the fired value can differ from the live value.</div>}
          <div className="alert-create-pair">
            <div>
              <div className="alert-create-label">Trigger</div>
              <AlertMenu label="Trigger" groups={TRIGGERS} value={draft.trigger} onSelect={(v) => patch({ trigger: v as AlertTrigger })}>
                <span className="alert-create-value">{TRIGGER_LABEL[draft.trigger]}</span>
              </AlertMenu>
            </div>
            <div>
              <div className="alert-create-label">Expiration</div>
              <AlertMenu label="Expiration" groups={[{ items: expiries }]} value={draft.expiry} onSelect={(v) => patch({ expiry: v as ExpiryOption })}>
                <span className="alert-create-value">{expiries.find((o) => o.value === draft.expiry)?.label}</span>
              </AlertMenu>
            </div>
          </div>
        </div>

        <NotifyBlock draft={draft} emailConfigured={emailConfigured} webhookAvailable={webhookAvailable} webhookError={errors.webhook} onChange={patch} />
        <NotesBlock draft={draft} error={errors.note} onChange={patch} />
      </div>
      <div className="alert-create-foot">
        {error && (
          <div className="alerts-error" role="alert" data-testid="alerts-error">
            {error}
          </div>
        )}
        {message !== null && (
          <div className="alert-create-problem" data-testid="alert-problem">
            {message}
          </div>
        )}
        <button className="primary alert-create-submit" type="submit" disabled={busy || message !== null}>
          {!alert ? 'Create alert' : alert.status === 'active' ? 'Save' : 'Save and re-arm'}
        </button>
      </div>
    </form>
  );
}
