/**
 * What TradeCanvas needs of the browser: a 2D canvas. Its WebGL 2 renderer draws the bars and volume only, over 2D
 * canvases for all else, and it falls back to Canvas 2D by itself, so WebGL is not asked about.
 */

/** Whether the browser can draw a TradeCanvas chart at all, asked once before the app renders. */
export function tradeSupported(document: Pick<Document, 'createElement'>): boolean {
  return document.createElement('canvas').getContext('2d') !== null;
}
