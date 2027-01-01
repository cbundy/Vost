/**
 * What the real engine needs in a DOM emulator: its WebAssembly from the package, and a WebGL2 context that accepts every
 * call and draws nothing.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';

const wasm = readFileSync(path.join(import.meta.dirname, '../../../../../node_modules/kline-orderbook-chart/dist/chart_engine_bg.wasm'));

/** A WebGL2 context: constants are 1, every call answers with an object. */
const gl = new Proxy({}, { get: (_t, key) => (typeof key === 'string' && /^[A-Z0-9_]+$/.test(key) ? 1 : () => ({})) });

/** Node's `fetch` reads no file, and its streaming compile takes no happy-dom `Response`: the engine falls back. */
export const stubEngineDownload = () => vi.stubGlobal('fetch', async () => new Response(wasm));

/** Gives every canvas the WebGL2 context, over whatever `getContext` is in place. */
export function stubWebgl2(): void {
  const other = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string) => unknown;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
    return type === 'webgl2' ? gl : other.call(this, type);
  } as never;
}
