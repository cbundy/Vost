import { createElement, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { useFind } from './useFind.ts';

describe('useFind', () => {
  // The market search builds its reattach from getClient and runs it from an effect. A getClient that is new on every
  // render runs that effect again, which aborts the followed search and cancels its job on the server.
  it('hands out the same getClient on every render of the page', () => {
    const seen: unknown[] = [];
    function Page() {
      const [renders, setRenders] = useState(0);
      seen.push(useFind(1, []).getClient);
      if (renders < 2) setRenders(renders + 1); // renders the page again, keeping the hook's state
      return null;
    }
    renderToString(createElement(Page));
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(1);
  });
});
