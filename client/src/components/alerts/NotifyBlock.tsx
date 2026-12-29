/** "Notify via" of the alert view: toast, email, webhook, and the sound that plays. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MAX_WEBHOOK } from '../../../../shared/alerts.ts';
import type { AlertDraft } from '../../lib/alertForm';
import { findSound } from '../../lib/alertSounds';
import { useAnchoredPopover } from '../../lib/useAnchoredPopover';
import { BellIcon, LinkIcon, MailIcon } from './AlertIcons';
import { AlertMenu } from './AlertMenu';
import { SoundPicker } from './SoundPicker';

const DESTINATIONS = [{ items: [{ value: 'url', label: 'Custom URL...' }] }];

function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" className="alert-create-switch" aria-label={label} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      <span aria-hidden="true">{on ? 'ON' : 'OFF'}</span>
      <span className="alert-create-knob" aria-hidden="true" />
    </button>
  );
}

function SoundField({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';
  useEffect(() => {
    if (open && placed) pop.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [open, placed]);

  return (
    <>
      <div className="alert-create-label">Sound</div>
      <button ref={button} type="button" className="alert-create-select" aria-label="Sound" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="alert-create-value">{findSound(value).name}</span>
        <span className="alert-create-chevron" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="alert-create-sounds" role="dialog" aria-label="Sounds" style={style} onKeyDown={onKeyDown}>
            <SoundPicker value={value} onChange={onChange} />
          </div>,
          document.body,
        )}
    </>
  );
}

export function NotifyBlock({
  draft,
  emailConfigured,
  webhookAvailable,
  webhookError,
  onChange,
}: {
  draft: AlertDraft;
  /** null until the server has said. */
  emailConfigured: boolean | null;
  webhookAvailable: boolean | null;
  webhookError?: string;
  onChange: (patch: Partial<AlertDraft>) => void;
}) {
  const [webhookOpen, setWebhookOpen] = useState(draft.webhook !== '');

  return (
    <div className="alert-create-section">
      <div className="alert-create-label">Notify via</div>
      <div className="alert-create-card">
        <div className="alert-create-line">
          <BellIcon />
          <span>Toast</span>
          <Switch label="Toast" on={draft.toast} onChange={(toast) => onChange({ toast })} />
        </div>
        <div className="alert-create-line">
          <MailIcon />
          <span>Email</span>
          {/* An alert that already asks for email can still be switched off. */}
          <Switch label="Email" on={draft.email} disabled={emailConfigured !== true && !draft.email} onChange={(email) => onChange({ email })} />
        </div>
        {emailConfigured === false && <div className="alert-create-why">Email is not set up on this server.</div>}
        {webhookAvailable === false ? (
          <>
            <div className="alert-create-line">
              <LinkIcon />
              <span>Webhook</span>
            </div>
            <div className="alert-create-why">Webhooks are not available on this server.</div>
          </>
        ) : (
          <button type="button" className="ghost alert-create-line alert-create-expander" aria-expanded={webhookOpen} onClick={() => setWebhookOpen((o) => !o)}>
            <LinkIcon />
            <span>Webhook</span>
            <span className="alert-create-chevron" aria-hidden="true">
              {webhookOpen ? '▴' : '▾'}
            </span>
          </button>
        )}
      </div>
      {webhookOpen && webhookAvailable !== false && (
        <>
          <div className="alert-create-label">Destination</div>
          <AlertMenu label="Destination" groups={DESTINATIONS} value="url" onSelect={() => undefined}>
            <span className="alert-create-value">Custom URL...</span>
          </AlertMenu>
          <input
            className="alert-create-input"
            type="url"
            aria-label="Webhook URL"
            aria-invalid={webhookError !== undefined}
            placeholder="https://your-webhook-url.com"
            maxLength={MAX_WEBHOOK}
            value={draft.webhook}
            onChange={(e) => onChange({ webhook: e.target.value })}
          />
          {webhookError && <div className="alert-create-field-error">{webhookError}</div>}
        </>
      )}
      <SoundField value={draft.sound} onChange={(sound) => onChange({ sound })} />
    </div>
  );
}
