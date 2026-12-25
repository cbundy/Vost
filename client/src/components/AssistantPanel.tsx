/** The side panel's Assistant section: a chat with the model the server is set to use. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { splitReply } from '../lib/assistantText';
import { openPineDraft, useAssistant, type ReplyPart } from '../state/assistant';
import { useStore } from '../state/store';

const GUIDE_URL = '/docs/assistant.html';
const OUTCOME = { approved: 'Approved', declined: 'Declined', expired: 'Not waiting any more: already answered, or expired' } as const;

/** `onOpenEditor` runs before the Pine editor opens (the narrow-screen drawer closes itself). */
export function AssistantPanel({ onOpenEditor }: { onOpenEditor?: () => void }) {
  const status = useAssistant((s) => s.status);
  const problem = useAssistant((s) => s.problem);
  const models = useAssistant((s) => s.models);
  const model = useAssistant((s) => s.model);
  const messages = useAssistant((s) => s.messages);
  const running = useAssistant((s) => s.running);
  const load = useAssistant((s) => s.load);
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  /** Whether the list follows new text: it stops while the user reads further up. */
  const follow = useRef(true);
  const busy = running !== null;

  useEffect(() => {
    void load();
  }, [load]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && follow.current) list.scrollTop = list.scrollHeight;
  }, [messages, status]);

  const submit = () => {
    if (busy || !text.trim()) return;
    follow.current = true;
    void useAssistant.getState().send(text);
    setText('');
  };

  return (
    <section className="sidebar-section assistant" aria-label="Assistant">
      {(status === 'on' || messages.length > 0) && (
        <div className="as-bar">
          {status === 'on' && models.length > 0 ? (
            <select aria-label="Model" title="Model" value={model ?? ''} onChange={(e) => useAssistant.getState().setModel(e.target.value)}>
              {(model && !models.includes(model) ? [model, ...models] : models).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <span />
          )}
          <button type="button" onClick={() => useAssistant.getState().newChat()} disabled={messages.length === 0}>
            New chat
          </button>
        </div>
      )}

      {status === 'loading' && <div className="sidebar-empty">Looking for the model server…</div>}
      {status === 'off' && (
        <div className="sidebar-empty as-setup">
          <p>
            The assistant is off. Set <code>VOST_LLM_URL</code> on the Vost server to an OpenAI-compatible model server, such as Ollama at{' '}
            <code>http://localhost:11434/v1</code>, then restart Vost.
          </p>
          <p>
            <a href={GUIDE_URL} target="_blank" rel="noreferrer">
              How to set up the assistant
            </a>
          </p>
          <button type="button" onClick={() => void load()}>
            Check again
          </button>
        </div>
      )}
      {(status === 'failed' || status === 'on') && problem && (
        <div className="as-problem" role="alert">
          <span>{problem}</span>
          <button type="button" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      <div
        className="as-messages"
        ref={listRef}
        role="log"
        aria-label="Conversation"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {status === 'on' && messages.length === 0 && <div className="sidebar-empty">Ask about the chart you are on, your alerts or a Pine script.</div>}
        {messages.map((m) =>
          m.role === 'user' ? (
            <div className="as-msg as-user" key={m.key}>
              {m.text}
            </div>
          ) : (
            <div className="as-msg as-reply" key={m.key}>
              {m.parts.map((part, i) => (
                <Part key={i} part={part} busy={busy} onOpenEditor={onOpenEditor} />
              ))}
              {running === m.key && <div className="as-note">Working…</div>}
              {running !== m.key && m.parts.length === 0 && <div className="as-note">No reply</div>}
            </div>
          ),
        )}
      </div>

      {status === 'on' && (
        <div className="as-composer">
          <textarea
            aria-label="Message"
            placeholder="Ask about this chart"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
          />
          {busy ? (
            <button type="button" onClick={() => useAssistant.getState().stop()}>
              Stop
            </button>
          ) : (
            <button type="button" className="primary" onClick={submit} disabled={!text.trim()}>
              Send
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Part({ part, busy, onOpenEditor }: { part: ReplyPart; busy: boolean; onOpenEditor?: () => void }) {
  if (part.type === 'tool') {
    return (
      <div className={`as-chip${part.ok ? '' : ' failed'}`} title={part.summary}>
        <b>{part.name}</b>
        <span className="as-chip-state">{part.ok ? 'ok' : 'failed'}</span>
        <span className="as-chip-summary">{part.summary}</span>
      </div>
    );
  }
  if (part.type === 'error') {
    return (
      <div className="as-error" role="alert">
        {part.message}
      </div>
    );
  }
  if (part.type === 'confirm') return <ConfirmCard card={part} busy={busy} />;
  return (
    <>
      {splitReply(part.text).map((block, i) =>
        block.type === 'text' ? (
          <div className="as-text" key={i}>
            {block.text}
          </div>
        ) : (
          <div className="as-code" key={i}>
            <pre>{block.code}</pre>
            {block.pine && (
              <div className="as-actions">
                <button
                  type="button"
                  onClick={() => {
                    onOpenEditor?.();
                    openPineDraft(block.code);
                  }}
                >
                  Open in Pine editor
                </button>
                <button type="button" onClick={() => void copy(block.code)}>
                  Copy
                </button>
              </div>
            )}
          </div>
        ),
      )}
    </>
  );
}

async function copy(code: string): Promise<void> {
  const { pushToast } = useStore.getState();
  try {
    // Absent on a plain-http page that is not localhost: the call throws.
    await navigator.clipboard.writeText(code);
    pushToast('success', 'Copied the Pine code.');
  } catch {
    pushToast('info', 'The browser did not allow copying: select the code and copy it.');
  }
}

function ConfirmCard({ card, busy }: { card: Extract<ReplyPart, { type: 'confirm' }>; busy: boolean }) {
  const answer = (approve: boolean) => void useAssistant.getState().confirm(card.id, approve);
  const args = Object.entries(card.args);
  return (
    <div className={`as-confirm${card.destructive ? ' destructive' : ''}`} role="group" aria-label={`Confirm ${card.tool}`}>
      <div className="as-confirm-title">
        The assistant wants to run <b>{card.tool}</b>
      </div>
      {card.destructive && <div className="as-destructive">Destructive: this cannot be undone.</div>}
      {args.length > 0 && (
        <dl>
          {args.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.state === 'pending' || card.state === 'sending' ? (
        <div className="as-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => answer(true)}>
            Approve
          </button>
          <button type="button" disabled={busy} onClick={() => answer(false)}>
            Decline
          </button>
        </div>
      ) : (
        <div className="as-outcome">{OUTCOME[card.state]}</div>
      )}
    </div>
  );
}
