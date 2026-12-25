import { describe, expect, it } from 'vitest';
import { splitReply } from './assistantText';

describe('splitReply', () => {
  it('splits text and a pine block, and only pine is flagged', () => {
    const reply = 'Here:\n```pine\n//@version=6\n  plot(close)\n```\nAnd:\n```js\nx()\n```\n```\nraw\n```\n```pinescript\ny\n```\nDone.';
    expect(splitReply(reply)).toEqual([
      { type: 'text', text: 'Here:' },
      { type: 'code', lang: 'pine', code: '//@version=6\n  plot(close)', pine: true },
      { type: 'text', text: 'And:' },
      { type: 'code', lang: 'js', code: 'x()', pine: false },
      { type: 'code', lang: '', code: 'raw', pine: false },
      { type: 'code', lang: 'pinescript', code: 'y', pine: false },
      { type: 'text', text: 'Done.' },
    ]);
  });

  it('keeps an unterminated pine block as code, not offered to the editor', () => {
    expect(splitReply('```pine\nplot(close)')).toEqual([{ type: 'code', lang: 'pine', code: 'plot(close)', pine: false }]);
  });

  it('strips the indent of a fence inside a list, and needs a fence as long to close', () => {
    expect(splitReply('1. a\n   ````pine\n   x = 1\n   ```\n   ````')).toEqual([
      { type: 'text', text: '1. a' },
      { type: 'code', lang: 'pine', code: 'x = 1\n```', pine: true },
    ]);
  });

  it('leaves inline backticks and markup as text', () => {
    expect(splitReply('use `ta.sma` <img src=x onerror=alert(1)>')).toEqual([{ type: 'text', text: 'use `ta.sma` <img src=x onerror=alert(1)>' }]);
  });
});
