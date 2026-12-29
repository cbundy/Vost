/**
 * The assistant's conversation with the model behind `/api/assistant`. It lives here, outside the panel, so it
 * survives switching sections and closing the panel; a reload loses it. One turn runs at a time.
 */
import { create } from 'zustand';
import { assistantContext, type AssistantContext } from '../lib/assistantContext';
import { readSse } from '../lib/sse';
import { visibleRange } from '../lib/visibleRange';
import { getActiveChart, useStore } from './store';

const BASE = '/api/assistant';
const UNREACHABLE = 'Cannot reach the Vost server';
const CUT_OFF = 'The connection ended before the reply was complete';

/** `pending` waits for the user; `sending` for the server to take the answer. */
export type ConfirmState = 'pending' | 'sending' | 'approved' | 'declined' | 'expired';

export type ReplyPart =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; ok: boolean; summary: string }
  | { type: 'confirm'; id: string; tool: string; args: Record<string, unknown>; destructive: boolean; state: ConfirmState }
  | { type: 'error'; message: string };

export type AssistantMessage = { key: number; role: 'user'; text: string } | { key: number; role: 'assistant'; parts: ReplyPart[] };

export interface AssistantState {
  /** `off`: the server has no model server set. `failed`: the server did not say. */
  status: 'loading' | 'off' | 'on' | 'failed';
  /** Why the server or its model server has no list of models. */
  problem: string | null;
  models: string[];
  /** The model the next message names; null leaves the choice to the server. */
  model: string | null;
  messages: AssistantMessage[];
  /** The key of the reply that is streaming, else null. */
  running: number | null;
  load(): Promise<void>;
  setModel(model: string): void;
  send(text: string): Promise<void>;
  confirm(id: string, approve: boolean): Promise<void>;
  /** Aborts the turn and keeps what has arrived. */
  stop(): void;
  newChat(): void;
}

export interface AssistantDeps {
  fetch: typeof fetch;
  context: () => AssistantContext;
  savedModel: () => string | null;
  saveModel: (model: string) => void;
}

/** The user's words and the assistant's text of the turns so far; tool results and cards stay on the page. */
type Sent = { role: 'user' | 'assistant'; content: string };

function history(messages: readonly AssistantMessage[]): Sent[] {
  return messages.flatMap((m): Sent[] => {
    if (m.role === 'user') return [{ role: m.role, content: m.text }];
    const content = m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n\n');
    return content ? [{ role: m.role, content }] : [];
  });
}

async function errorOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error) return body.error;
  } catch {
    /* no JSON: nothing of the body is shown */
  }
  return `The assistant request failed (HTTP ${res.status})`;
}

export function createAssistantStore(deps: AssistantDeps) {
  return create<AssistantState>()((set, get) => {
    let turn: AbortController | null = null;
    let lastKey = 0;
    let loads = 0;

    const edit = (key: number, change: (parts: ReplyPart[]) => ReplyPart[]): void => {
      set({ messages: get().messages.map((m) => (m.key === key && m.role === 'assistant' ? { ...m, parts: change(m.parts) } : m)) });
    };
    const append = (key: number, part: ReplyPart): void => edit(key, (parts) => [...parts, part]);
    const setCard = (key: number, id: string, state: ConfirmState): void =>
      edit(key, (parts) => parts.map((p) => (p.type === 'confirm' && p.id === id ? { ...p, state } : p)));

    /** Puts one event into the reply; false once the turn is over. */
    const take = (key: number, event: string, raw: string): boolean => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        append(key, { type: 'error', message: 'The server sent a reply the page cannot read' });
        return false;
      }
      switch (event) {
        case 'text': {
          const delta = String(data.delta ?? '');
          edit(key, (parts) => {
            const last = parts.at(-1);
            return last?.type === 'text' ? [...parts.slice(0, -1), { type: 'text', text: last.text + delta }] : [...parts, { type: 'text', text: delta }];
          });
          return true;
        }
        case 'tool':
          append(key, { type: 'tool', name: String(data.name), ok: data.ok === true, summary: String(data.summary ?? '') });
          return true;
        case 'confirm':
          append(key, {
            type: 'confirm',
            id: String(data.id),
            tool: String(data.tool),
            args: (data.args ?? {}) as Record<string, unknown>,
            destructive: data.destructive === true,
            state: 'pending',
          });
          return true;
        case 'error':
          append(key, { type: 'error', message: String(data.message ?? CUT_OFF) });
          return false;
        case 'done':
          return false;
        default:
          return true;
      }
    };

    /**
     * Runs one request of reply `key`. `answered` gets the reply's status before anything of it is read.
     * A stopped or cleared turn changes nothing after its abort.
     */
    const run = async (key: number, path: string, body: unknown, answered: (status: number | null) => void): Promise<void> => {
      const controller = new AbortController();
      turn = controller;
      set({ running: key });
      let over = false;
      let status: number | null = null;
      try {
        const res = await deps.fetch(`${BASE}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        status = res.status;
        answered(status);
        if (!res.ok || !res.body) {
          const message = await errorOf(res);
          // A 404 is told on the card that was answered.
          if (!controller.signal.aborted && !(path === '/confirm' && res.status === 404)) append(key, { type: 'error', message });
          return;
        }
        await readSse(res.body, (event, data) => {
          if (controller.signal.aborted) return false;
          const more = take(key, event, data);
          over ||= !more;
          return more;
        });
        if (!over && !controller.signal.aborted) append(key, { type: 'error', message: CUT_OFF });
      } catch {
        if (controller.signal.aborted) return;
        if (status === null) answered(null);
        append(key, { type: 'error', message: status === null ? UNREACHABLE : CUT_OFF });
      } finally {
        if (turn === controller) {
          turn = null;
          set({ running: null });
        }
      }
    };

    const stop = (): void => {
      const controller = turn;
      if (!controller) return;
      turn = null;
      controller.abort();
      // An answer the server had not taken yet can be given again; if it had, that says 404.
      set({
        running: null,
        messages: get().messages.map((m) =>
          m.role === 'assistant' ? { ...m, parts: m.parts.map((p) => (p.type === 'confirm' && p.state === 'sending' ? { ...p, state: 'pending' as const } : p)) } : m,
        ),
      });
    };

    return {
      status: 'loading',
      problem: null,
      models: [],
      model: null,
      messages: [],
      running: null,

      async load() {
        const load = ++loads;
        let next: Partial<AssistantState>;
        try {
          const res = await deps.fetch(BASE);
          if (!res.ok) {
            next = { status: 'failed', problem: await errorOf(res) };
          } else {
            const body = (await res.json()) as { configured?: unknown; models?: unknown; defaultModel?: unknown; error?: unknown };
            const models = Array.isArray(body.models) ? body.models.filter((m): m is string => typeof m === 'string') : [];
            const saved = deps.savedModel();
            const model = saved && models.includes(saved) ? saved : typeof body.defaultModel === 'string' ? body.defaultModel : null;
            const problem = typeof body.error === 'string' && body.error ? body.error : models.length ? null : 'The model server lists no model';
            next = body.configured === true ? { status: 'on', problem, models, model } : { status: 'off', problem: null, models: [], model: null };
          }
        } catch {
          next = { status: 'failed', problem: UNREACHABLE };
        }
        if (load === loads) set(next);
      },

      setModel(model) {
        set({ model });
        deps.saveModel(model);
      },

      async send(text) {
        const content = text.trim();
        if (!content || turn) return;
        const asked: AssistantMessage = { key: ++lastKey, role: 'user', text: content };
        const reply: AssistantMessage = { key: ++lastKey, role: 'assistant', parts: [] };
        const messages = history([...get().messages, asked]);
        set({ messages: [...get().messages, asked, reply] });
        const model = get().model;
        await run(reply.key, '/chat', { ...(model ? { model } : {}), messages, context: deps.context() }, () => undefined);
      },

      async confirm(id, approve) {
        if (turn) return;
        const reply = get().messages.find((m) => m.role === 'assistant' && m.parts.some((p) => p.type === 'confirm' && p.id === id && p.state === 'pending'));
        if (!reply) return;
        setCard(reply.key, id, 'sending');
        await run(reply.key, '/confirm', { id, approve }, (status) => {
          if (status === 404) setCard(reply.key, id, 'expired');
          else if (status !== null && status >= 200 && status < 300) setCard(reply.key, id, approve ? 'approved' : 'declined');
          else setCard(reply.key, id, 'pending');
        });
      },

      stop,

      newChat() {
        stop();
        set({ messages: [] });
      },
    };
  });
}

export const useAssistant = createAssistantStore({
  fetch: (input, init) => fetch(input, init),
  context: () => {
    const chart = getActiveChart().getState();
    return assistantContext(chart, visibleRange(chart.id));
  },
  savedModel: () => useStore.getState().assistantModel,
  saveModel: (model) => useStore.getState().setAssistantModel(model),
});

/**
 * Puts drafted Pine code into a new indicator of the active chart as an unapplied draft and opens the editor on
 * it: generated code runs only once the user has read it and pressed the editor's apply button.
 */
export function openPineDraft(code: string): void {
  const chart = getActiveChart().getState();
  const id = chart.addIndicator('pine');
  chart.setPineDraft(id, code);
  useStore.getState().openPineEditor(id);
}

/**
 * Sends a question from outside the panel (the command palette) once the server has said whether there is a model
 * server. With none set nothing is sent: the panel shows how to set one.
 */
export function askAssistant(text: string, store: Pick<typeof useAssistant, 'getState' | 'subscribe'> = useAssistant): void {
  const send = () => {
    if (store.getState().status !== 'off') void store.getState().send(text);
  };
  if (store.getState().status !== 'loading') return send();
  const stop = store.subscribe((s) => {
    if (s.status === 'loading') return;
    stop(); // before sending: send changes the state
    send();
  });
  void store.getState().load();
}
