import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssistantStore, type AssistantMessage, type ReplyPart } from './assistant';
import { afterEachCleanup, stubStorage, track } from './stateTestKit';

const sse = (...events: Array<[string, unknown]>): string => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');
const stream = (...events: Array<[string, unknown]>): Response => new Response(`: ping\n\n${sse(...events)}`, { headers: { 'content-type': 'text/event-stream' } });
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const done: [string, unknown] = ['done', { reason: 'stop' }];
const confirmEvent: [string, unknown] = ['confirm', { id: 'c1', tool: 'create_alert', args: { level: 5 }, destructive: false }];

/** A stream that stays open after `events` and fails when the request is aborted, as a fetch body does. */
function open(signal: AbortSignal, ...events: Array<[string, unknown]>): Response {
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(sse(...events)));
        signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
      },
    }),
  );
}

interface Call {
  url: string;
  body: Record<string, unknown> | undefined;
  signal: AbortSignal | undefined;
}

function setup(...replies: Array<Response | ((signal: AbortSignal) => Response | Promise<Response>)>) {
  const calls: Call[] = [];
  let saved: string | null = null;
  const store = createAssistantStore({
    fetch: (async (input: string, init?: RequestInit) => {
      calls.push({ url: input, body: init?.body ? JSON.parse(init.body as string) : undefined, signal: init?.signal ?? undefined });
      const next = replies.shift();
      if (!next) throw new TypeError('fetch failed');
      return typeof next === 'function' ? next(init!.signal!) : next;
    }) as typeof fetch,
    context: () => ({ provider: 'demo', symbol: 'DEMO', timeframe: '1d', indicators: ['SMA'] }),
    savedModel: () => saved,
    saveModel: (m) => (saved = m),
  });
  return { store, calls, save: (m: string) => (saved = m) };
}

const parts = (m: AssistantMessage | undefined): ReplyPart[] => (m?.role === 'assistant' ? m.parts : []);
type Store = ReturnType<typeof setup>['store'];
const reply = (store: Store): ReplyPart[] => parts(store.getState().messages.at(-1));

describe('load', () => {
  it('configured:false is the setup state', async () => {
    const { store, calls } = setup(json({ configured: false, models: [], defaultModel: null }));
    await store.getState().load();
    expect(store.getState().status).toBe('off');
    expect(calls[0].url).toBe('/api/assistant');
  });

  it('takes the saved model when listed and the default when not', async () => {
    const listing = () => json({ configured: true, models: ['a', 'b'], defaultModel: 'a' });
    const t = setup(listing(), listing(), listing());
    await t.store.getState().load();
    expect(t.store.getState()).toMatchObject({ status: 'on', model: 'a', problem: null });
    t.save('b');
    await t.store.getState().load();
    expect(t.store.getState().model).toBe('b');
    t.save('gone');
    await t.store.getState().load();
    expect(t.store.getState().model).toBe('a');
  });

  it('keeps the reason of a listing that failed, an empty list and a refused request, and can retry', async () => {
    const { store } = setup(
      json({ configured: true, models: [], defaultModel: null, error: 'Cannot reach the model server' }),
      json({ configured: true, models: [], defaultModel: null }),
      json({ error: 'Not open to other websites' }, 403),
    );
    await store.getState().load();
    expect(store.getState()).toMatchObject({ status: 'on', problem: 'Cannot reach the model server' });
    await store.getState().load();
    expect(store.getState().problem).toBe('The model server lists no model');
    await store.getState().load();
    expect(store.getState()).toMatchObject({ status: 'failed', problem: 'Not open to other websites' });
    await store.getState().load();
    expect(store.getState()).toMatchObject({ status: 'failed', problem: 'Cannot reach the Vost server' });
  });

  it('saves the chosen model', async () => {
    const { store, calls } = setup(stream(done));
    store.getState().setModel('b');
    await store.getState().send('hi');
    expect(calls[0].body!.model).toBe('b');
  });
});

describe('a turn', () => {
  it('builds one reply from text deltas and tool chips', async () => {
    const { store } = setup(
      stream(['text', { delta: 'Loo' }], ['text', { delta: 'king.' }], ['tool', { name: 'get_history', args: {}, ok: true, summary: '300 bars' }], ['text', { delta: 'Up.' }], done),
    );
    await store.getState().send('  trend?  ');
    expect(store.getState().messages[0]).toMatchObject({ role: 'user', text: 'trend?' });
    expect(store.getState().messages).toHaveLength(2);
    expect(reply(store)).toEqual([
      { type: 'text', text: 'Looking.' },
      { type: 'tool', name: 'get_history', ok: true, summary: '300 bars' },
      { type: 'text', text: 'Up.' },
    ]);
    expect(store.getState().running).toBeNull();
  });

  it('sends the model, the history of user and assistant text only, and the context', async () => {
    const { store, calls } = setup(
      stream(['text', { delta: 'One.' }], ['tool', { name: 't', args: {}, ok: false, summary: 'no' }], ['text', { delta: 'Two.' }], done),
      stream(['error', { message: 'boom' }]),
      stream(done),
    );
    await store.getState().send('first');
    await store.getState().send('second');
    await store.getState().send('third');
    expect(calls[2]).toMatchObject({ url: '/api/assistant/chat' });
    expect(calls[2].body).toEqual({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'One.\n\nTwo.' },
        { role: 'user', content: 'second' },
        { role: 'user', content: 'third' },
      ],
      context: { provider: 'demo', symbol: 'DEMO', timeframe: '1d', indicators: ['SMA'] },
    });
  });

  it('shows an error event and a non-200 reply inline, with the server text only', async () => {
    const { store } = setup(
      stream(['text', { delta: 'a' }], ['error', { message: 'The model server answered 500' }], ['text', { delta: 'late' }]),
      json({ error: 'messages must be a non-empty array' }, 400),
      new Response('<html>secret</html>', { status: 502 }),
    );
    await store.getState().send('x');
    expect(reply(store)).toEqual([{ type: 'text', text: 'a' }, { type: 'error', message: 'The model server answered 500' }]);
    await store.getState().send('y');
    expect(reply(store)).toEqual([{ type: 'error', message: 'messages must be a non-empty array' }]);
    await store.getState().send('z');
    expect(reply(store)).toEqual([{ type: 'error', message: 'The assistant request failed (HTTP 502)' }]);
  });

  it('says so when the stream ends early or the server cannot be reached', async () => {
    const { store } = setup(stream(['text', { delta: 'half' }]));
    await store.getState().send('x');
    expect(reply(store).at(-1)).toEqual({ type: 'error', message: 'The connection ended before the reply was complete' });
    await store.getState().send('y');
    expect(reply(store)).toEqual([{ type: 'error', message: 'Cannot reach the Vost server' }]);
  });

  it('stop aborts the request and keeps the partial text; nothing else can be sent while it runs', async () => {
    const { store, calls } = setup((signal) => open(signal, ['text', { delta: 'partial' }]));
    const turn = store.getState().send('x');
    await vi.waitFor(() => expect(reply(store)).toHaveLength(1));
    await store.getState().send('again');
    expect(calls).toHaveLength(1);
    expect(calls[0].signal!.aborted).toBe(false);
    store.getState().stop();
    expect(calls[0].signal!.aborted).toBe(true);
    expect(store.getState().running).toBeNull();
    await turn;
    expect(reply(store)).toEqual([{ type: 'text', text: 'partial' }]);
  });

  it('newChat aborts the running turn and clears the conversation', async () => {
    const { store, calls } = setup((signal) => open(signal, ['text', { delta: 'partial' }]));
    const turn = store.getState().send('x');
    await vi.waitFor(() => expect(reply(store)).toHaveLength(1));
    store.getState().newChat();
    await turn;
    expect(calls[0].signal!.aborted).toBe(true);
    expect(store.getState()).toMatchObject({ messages: [], running: null });
  });
});

describe('confirm cards', () => {
  const asked = () => stream(['text', { delta: 'I will.' }], confirmEvent, ['done', { reason: 'confirm' }]);
  const card = (store: Store) => parts(store.getState().messages[1]).find((p) => p.type === 'confirm');

  it('a confirm event adds a pending card and ends the turn', async () => {
    const { store } = setup(asked());
    await store.getState().send('alert');
    expect(card(store)).toEqual({ type: 'confirm', id: 'c1', tool: 'create_alert', args: { level: 5 }, destructive: false, state: 'pending' });
    expect(store.getState().running).toBeNull();
  });

  for (const approve of [true, false]) {
    it(`${approve ? 'approve' : 'decline'} posts the answer and continues the same reply`, async () => {
      const { store, calls } = setup(asked(), stream(['text', { delta: 'Then.' }], done));
      await store.getState().send('alert');
      await store.getState().confirm('c1', approve);
      expect(calls[1]).toMatchObject({ url: '/api/assistant/confirm', body: { id: 'c1', approve } });
      expect(store.getState().messages).toHaveLength(2);
      expect(card(store)).toMatchObject({ state: approve ? 'approved' : 'declined' });
      expect(reply(store).at(-1)).toEqual({ type: 'text', text: 'Then.' });
      // Answered once: a second press sends nothing.
      await store.getState().confirm('c1', approve);
      expect(calls).toHaveLength(2);
    });
  }

  it('a 404 marks the card expired', async () => {
    const { store } = setup(asked(), json({ error: 'This action is not waiting any more' }, 404));
    await store.getState().send('alert');
    await store.getState().confirm('c1', true);
    expect(card(store)).toMatchObject({ state: 'expired' });
    expect(reply(store).filter((p) => p.type === 'error')).toEqual([]);
  });

  it('another failure shows the message and leaves the card to answer again', async () => {
    const { store } = setup(asked(), json({ error: 'Internal server error' }, 500));
    await store.getState().send('alert');
    await store.getState().confirm('c1', true);
    expect(card(store)).toMatchObject({ state: 'pending' });
    expect(reply(store).at(-1)).toEqual({ type: 'error', message: 'Internal server error' });
    await store.getState().confirm('c1', true);
    expect(card(store)).toMatchObject({ state: 'pending' });
  });

  it('stop before the server answered gives the card its buttons back', async () => {
    const { store } = setup(asked(), (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    await store.getState().send('alert');
    const turn = store.getState().confirm('c1', true);
    expect(card(store)).toMatchObject({ state: 'sending' });
    store.getState().stop();
    await turn;
    expect(card(store)).toMatchObject({ state: 'pending' });
    expect(reply(store).filter((p) => p.type === 'error')).toEqual([]);
  });
});

describe('openPineDraft', () => {
  afterEach(afterEachCleanup);

  it('adds a Pine indicator with the code as an unapplied draft and opens the editor on it', async () => {
    vi.resetModules();
    stubStorage();
    const { useStore, getActiveChart } = await import('./store');
    track(useStore);
    const { openPineDraft } = await import('./assistant');
    const code = '//@version=6\nindicator("Drafted")\nplot(close)';
    openPineDraft(code);
    const added = getActiveChart().getState().indicators.at(-1)!;
    expect(added).toMatchObject({ kind: 'pine', draft: code });
    expect(added.source).not.toBe(code);
    expect(getActiveChart().getState().selectedPineId).toBe(added.id);
    expect(useStore.getState().pineOpen).toBe(true);
  });
});
