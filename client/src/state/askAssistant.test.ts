import { describe, expect, it, vi } from 'vitest';
import { askAssistant, createAssistantStore } from './assistant';

function setup(configured: boolean) {
  const posts: string[] = [];
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts.push(String(init.body));
      return new Response('event: done\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream' } });
    }
    return Response.json({ configured, models: ['m'], defaultModel: 'm' });
  });
  const store = createAssistantStore({ fetch: fetch as unknown as typeof globalThis.fetch, context: () => ({}) as never, savedModel: () => null, saveModel: () => {} });
  return { store, posts };
}

describe('a question from the command palette', () => {
  it('is sent once, with the model, after the server has answered', async () => {
    const { store, posts } = setup(true);
    askAssistant('what is this', store);
    // The panel asks too as it opens, which supersedes the first answer.
    void store.getState().load();
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(JSON.parse(posts[0])).toMatchObject({ model: 'm', messages: [{ role: 'user', content: 'what is this' }] });
    expect(store.getState().messages).toHaveLength(2);
  });

  it('is not sent with no model server: the panel shows how to set one', async () => {
    const { store, posts } = setup(false);
    askAssistant('what is this', store);
    await vi.waitFor(() => expect(store.getState().status).toBe('off'));
    expect(posts).toEqual([]);
    expect(store.getState().messages).toEqual([]);
  });
});
