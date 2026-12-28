import { describe, expect, it } from 'vitest';
import { createOrderBook } from './orderBook.ts';

describe('order book', () => {
  const filled = () => {
    const book = createOrderBook();
    // out of order, and prices that sort differently as text than as numbers
    book.snapshot([[9, 1], [100, 2], [11, 3]], [[1000, 1], [101, 2], [200, 3]]);
    return book;
  };

  it('keeps each side best first', () => {
    expect(filled().top(10)).toEqual({ bids: [[100, 2], [11, 3], [9, 1]], asks: [[101, 2], [200, 3], [1000, 1]] });
  });

  it('sets the size of a level, adds new ones and removes at size 0', () => {
    const book = filled();
    book.apply([[100, 5], [50, 1], [9, 0]], [[101, 0], [102, 7], [999, 0]]);
    expect(book.top(10)).toEqual({ bids: [[100, 5], [50, 1], [11, 3]], asks: [[102, 7], [200, 3], [1000, 1]] });
  });

  it('gives the n levels nearest the touch and keeps the rest', () => {
    const book = filled();
    expect(book.top(2)).toEqual({ bids: [[100, 2], [11, 3]], asks: [[101, 2], [200, 3]] });
    book.apply([[100, 0]], [[101, 0]]);
    expect(book.top(2)).toEqual({ bids: [[11, 3], [9, 1]], asks: [[200, 3], [1000, 1]] });
  });

  it('a snapshot replaces the whole book', () => {
    const book = filled();
    book.snapshot([[1, 1]], []);
    expect(book.top(10)).toEqual({ bids: [[1, 1]], asks: [] });
  });
});
