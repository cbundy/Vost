/** Runs the probe alone: `npx vitest run --config docs/spikes/vela/vitest.config.ts`. */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['docs/spikes/vela/*.test.ts'] },
});
