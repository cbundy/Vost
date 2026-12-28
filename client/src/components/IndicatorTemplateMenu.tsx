import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { TEMPLATE_NAME_MAX, type IndicatorTemplate } from '../lib/indicatorSettings';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';
import { SettingHelpButton } from './HelpPopover';

type View = { kind: 'list' } | { kind: 'name' } | { kind: 'overwrite'; name: string };

/** The Template row of the indicator settings: the applied template's name and the menu that applies, saves and deletes them. */
export function IndicatorTemplateMenu({
  templates,
  applied,
  onApply,
  onSave,
  onDelete,
  onUseForNew,
  onReset,
}: {
  templates: readonly IndicatorTemplate[];
  /** The name of the template the settings are those of, or null. */
  applied: string | null;
  onApply: (t: IndicatorTemplate) => void;
  onSave: (name: string) => void;
  onDelete: (name: string) => void;
  /** Absent for a Pine script, which has no per-kind default. */
  onUseForNew?: () => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [name, setName] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  const { style, onKeyDown } = useAnchoredPopover(open, close, button, pop);
  const placed = style.visibility !== 'hidden';

  // The name field, the Overwrite button or the first item takes the focus as each view shows.
  useEffect(() => {
    if (open && placed) pop.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
  }, [open, placed, view.kind]);

  const done = (act: () => void) => () => {
    act();
    close();
    button.current?.focus();
  };
  const save = (n: string) => done(() => onSave(n))();
  const submit = () => {
    const n = name.trim();
    if (n === '') return;
    if (templates.some((t) => t.name === n)) setView({ kind: 'overwrite', name: n });
    else save(n);
  };
  const keys = (e: KeyboardEvent) => {
    if (view.kind === 'list' && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && pop.current) {
      e.preventDefault();
      const items = [...pop.current.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }
    onKeyDown(e);
  };

  return (
    <div className="ind-template-row">
      <span className="ds-label">
        Template
        <SettingHelpButton id="template" />
      </span>
      <button
        ref={button}
        type="button"
        className="ind-template-select"
        aria-label={`Template: ${applied ?? 'No template'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setView({ kind: 'list' });
          setName('');
          setOpen((o) => !o);
        }}
      >
        <span>{applied ?? 'No template'}</span>
        <span aria-hidden>▾</span>
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="ind-template-menu" role={view.kind === 'list' ? 'menu' : 'group'} aria-label="Templates" style={style} onKeyDown={keys}>
            {view.kind === 'list' && (
              <>
                {templates.length === 0 && <div className="ind-template-none">No saved templates</div>}
                {templates.map((t) => (
                  <div className="ind-template-item" key={t.name} role="none">
                    <button type="button" role="menuitem" className="ind-template-entry" aria-current={t.name === applied || undefined} onClick={done(() => onApply(t))}>
                      {t.name}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ind-template-delete"
                      aria-label={`Delete template ${t.name}`}
                      title="Delete"
                      onClick={() => {
                        onDelete(t.name);
                        pop.current?.querySelector<HTMLElement>('.ind-template-action')?.focus(); // an item that stays
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button type="button" role="menuitem" className="ind-template-action" onClick={() => setView({ kind: 'name' })}>
                  + Save as template...
                </button>
                <div className="ind-template-sep" role="separator" />
                {onUseForNew && (
                  <button type="button" role="menuitem" className="ind-template-action" onClick={done(onUseForNew)}>
                    Use these settings for new ones
                  </button>
                )}
                <button type="button" role="menuitem" className="ind-template-action" onClick={done(onReset)}>
                  Reset to original settings
                </button>
              </>
            )}
            {view.kind === 'name' && (
              <form
                className="ind-template-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <input type="text" value={name} maxLength={TEMPLATE_NAME_MAX} placeholder="Template name" aria-label="Template name" onChange={(e) => setName(e.target.value)} />
                <button type="submit" className="primary" disabled={name.trim() === ''}>
                  Save
                </button>
              </form>
            )}
            {view.kind === 'overwrite' && (
              <div className="ind-template-confirm">
                <span>Overwrite “{view.name}”?</span>
                <button type="button" className="primary" onClick={() => save(view.name)}>
                  Overwrite
                </button>
                <button type="button" className="ind-template-action" onClick={() => setView({ kind: 'name' })}>
                  Back
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
