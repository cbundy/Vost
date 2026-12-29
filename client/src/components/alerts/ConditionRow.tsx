/** One condition of the alert view: its kind and the values that kind takes. */
import { useId, type Ref } from 'react';
import { ALERT_CONDITION_KINDS, type AlertConditionKind } from '../../../../shared/alerts.ts';
import { CONDITION_TAG, chipPrice, fieldsOf, fmtInput, type ConditionErrors, type ConditionField, type DraftCondition } from '../../lib/alertForm';
import { conditionLabel } from '../../lib/alerts';
import { AlertMenu } from './AlertMenu';

const CHIPS = [0.5, 1, 2, 5, 10];

const FIELD: Record<ConditionField, { label: string; placeholder: string }> = {
  level: { label: 'Target price', placeholder: 'Custom price...' },
  upper: { label: 'Upper', placeholder: 'Upper price' },
  lower: { label: 'Lower', placeholder: 'Lower price' },
  percent: { label: 'Percent', placeholder: 'Percent' },
  bars: { label: 'Bars', placeholder: 'Bars' },
};

const KINDS = [{ items: ALERT_CONDITION_KINDS.map((k) => ({ value: k, label: conditionLabel(k), tag: CONDITION_TAG[k] })) }];

export function ConditionRow({
  index,
  condition,
  errors,
  price,
  firstRef,
  onChange,
  onRemove,
}: {
  index: number;
  condition: DraftCondition;
  errors: ConditionErrors;
  /** The current price, for the chips; absent while unknown. */
  price?: number;
  /** Goes on the first field, which the view focuses when it opens. */
  firstRef?: Ref<HTMLInputElement>;
  onChange: (next: DraftCondition) => void;
  /** Absent for the first condition, which stays. */
  onRemove?: () => void;
}) {
  const id = useId();
  // "Target price", or "Target price 2" for the second condition, so each control has its own name.
  const named = (label: string): string => (index === 0 ? label : `${label} ${index + 1}`);
  const fields = fieldsOf(condition.kind);

  return (
    <div className="alert-create-condition" data-testid="alert-condition">
      {onRemove && (
        <div className="alert-create-and">
          <span>And when</span>
          <button type="button" className="ghost alert-create-remove" aria-label={`Remove condition ${index + 1}`} onClick={onRemove}>
            ×
          </button>
        </div>
      )}
      <div className="alert-create-label">Condition</div>
      <AlertMenu label={named('Condition')} groups={KINDS} value={condition.kind} onSelect={(kind) => onChange({ ...condition, kind: kind as AlertConditionKind })}>
        <span className="alert-create-value">{conditionLabel(condition.kind)}</span>
        <span className="alert-create-tag">{CONDITION_TAG[condition.kind]}</span>
      </AlertMenu>
      <div className={fields.length > 1 ? 'alert-create-pair' : undefined}>
        {fields.map((field, i) => (
          <div key={field}>
            <label className="alert-create-label" htmlFor={`${id}-${field}`}>
              {FIELD[field].label}
            </label>
            <input
              ref={i === 0 ? firstRef : undefined}
              id={`${id}-${field}`}
              className="alert-create-input"
              type="text"
              inputMode={field === 'bars' ? 'numeric' : 'decimal'}
              autoComplete="off"
              aria-label={named(FIELD[field].label)}
              aria-invalid={errors[field] !== undefined}
              aria-describedby={errors[field] ? `${id}-${field}-error` : undefined}
              placeholder={FIELD[field].placeholder}
              value={condition[field]}
              onChange={(e) => onChange({ ...condition, [field]: e.target.value })}
            />
            {errors[field] && (
              <div id={`${id}-${field}-error`} className="alert-create-field-error">
                {errors[field]}
              </div>
            )}
          </div>
        ))}
      </div>
      {fields[0] === 'level' && (
        <div className="alert-create-chips">
          {CHIPS.map((pct) => (
            <button
              key={pct}
              type="button"
              className="alert-create-chip"
              aria-label={named(`+${pct}%`)}
              disabled={price === undefined}
              onClick={() => price !== undefined && onChange({ ...condition, level: fmtInput(chipPrice(price, pct)) })}
            >
              +{pct}%
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
