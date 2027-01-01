import type { Scenario } from '../scenario.ts';

const PAGES = ['webgl2', 'webgl3', 'webgl4', 'webgl5', 'webgl6', 'webgl7'];

export const enginePages: Scenario = {
  name: 'engine-pages',
  description: 'The chart app on each chart engine page, /webgl2 to /webgl7, one desktop screenshot per page',
  viewports: ['desktop'],
  async run(ctx) {
    for (const name of PAGES) {
      await ctx.step(`open /${name}`, () => ctx.page.goto(`/${name}`));
      await ctx.waitForChart();
      // TapeDelta downloads its engine after the chart is on the page.
      if (name === 'webgl6') await ctx.step('wait for TapeDelta', () => ctx.page.locator('[data-tapedelta="ready"]').waitFor());
      await ctx.screenshot(name);
    }
  },
};
