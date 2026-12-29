/** "Notes (optional)" of the alert view: the default or a typed message, with ready-made formats and placeholders. */
import { useLayoutEffect, useRef, useState } from 'react';
import { ALERT_FORMATS, ALERT_PLACEHOLDERS } from '../../../../shared/alertMessage.ts';
import { MAX_NOTE } from '../../../../shared/alerts.ts';
import { insertAt, type AlertDraft } from '../../lib/alertForm';
import { BracesIcon, MessageIcon, NotesIcon } from './AlertIcons';
import { AlertMenu } from './AlertMenu';

const MODES = [{ items: [{ value: 'default', label: 'Default message' }, { value: 'custom', label: 'Custom message' }] }];

const INSERTS = [
  { title: 'Formats', items: ALERT_FORMATS.map((f) => ({ value: f.id as string, label: f.label })) },
  { title: 'Variables', items: ALERT_PLACEHOLDERS.map((p) => ({ value: p.token as string, label: p.token })) },
];

export function NotesBlock({ draft, error, onChange }: { draft: AlertDraft; error?: string; onChange: (patch: Partial<AlertDraft>) => void }) {
  const [open, setOpen] = useState(draft.note !== '');
  const area = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes once the inserted text is on screen. */
  const caret = useRef<number | null>(null);
  const custom = draft.messageMode === 'custom';

  useLayoutEffect(() => {
    if (caret.current === null || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const insert = (value: string) => {
    const format = ALERT_FORMATS.find((f) => f.id === value);
    // A field not on screen yet takes a variable at its end.
    const from = area.current?.selectionStart ?? draft.note.length;
    const to = area.current?.selectionEnd ?? from;
    const next = format ? { text: format.template, cursor: format.template.length } : insertAt(draft.note, value, from, to);
    caret.current = next.cursor;
    onChange({ note: next.text, messageMode: 'custom' });
  };

  return (
    <div className="alert-create-section">
      <button type="button" className="ghost alert-create-line alert-create-expander" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <NotesIcon />
        <span>Notes (optional)</span>
        <span className="alert-create-chevron" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <>
          <div className="alert-create-pair">
            <AlertMenu label="Message" groups={MODES} value={draft.messageMode} onSelect={(v) => onChange({ messageMode: v as AlertDraft['messageMode'] })}>
              <MessageIcon />
              <span className="alert-create-value">{custom ? 'Custom message' : 'Default message'}</span>
            </AlertMenu>
            <AlertMenu label="Insert" groups={INSERTS} onSelect={insert} keepFocus>
              <BracesIcon />
              <span className="alert-create-value">Insert</span>
            </AlertMenu>
          </div>
          {custom && (
            <textarea
              ref={area}
              className="alert-create-input alert-create-note"
              aria-label="Note"
              aria-invalid={error !== undefined}
              placeholder="Add a note to this alert..."
              maxLength={MAX_NOTE}
              rows={4}
              value={draft.note}
              onChange={(e) => onChange({ note: e.target.value })}
            />
          )}
          {error && <div className="alert-create-field-error">{error}</div>}
        </>
      )}
    </div>
  );
}
