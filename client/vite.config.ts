import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { keepOutOfEntry } from '../scripts/build/keepOutOfEntry';

const clientRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: clientRoot,
  // Vela is the chart engine of /webgl2 alone, FerroChart of /webgl3, alphacharts of /webgl4, TradeCanvas of /webgl5
  // and TapeDelta of /webgl6.
  plugins: [
    react(),
    keepOutOfEntry('@luxalgo/vela'),
    keepOutOfEntry('@ferrochart/core'),
    keepOutOfEntry('@alphacharts/core'),
    keepOutOfEntry('@tradecanvas/chart'),
    keepOutOfEntry('@tradecanvas/core'),
    keepOutOfEntry('@tradecanvas/commons'),
    keepOutOfEntry('kline-orderbook-chart'),
  ],
  // TapeDelta finds its WebAssembly beside its own module, which the dev server's pre-bundling would move.
  optimizeDeps: { exclude: ['kline-orderbook-chart'] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    // The limit is not raised for Vela's chunk (about 1.6 MB, 440 kB gzipped) or TradeCanvas's (about 1 MB, 300 kB
    // gzipped), which Vite warns about beside the main one: each is a published library, fetched only by its test page.
    chunkSizeWarningLimit: 900,
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 5173,
    strictPort: false,
    // In development the API runs on the Node server (default :8787).
    proxy: {
      '/api': {
        target: process.env.VOST_SERVER_URL ?? 'http://localhost:8787',
        changeOrigin: true,
      },
      // The built-in manual (npm run build writes it to client/dist/docs, which the API server serves).
      '/docs': {
        target: process.env.VOST_SERVER_URL ?? 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
