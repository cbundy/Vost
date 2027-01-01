import { pickRailTool } from '../rail.ts';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';

const PAGES = ['webgl2', 'webgl3', 'webgl4', 'webgl5', 'webgl6', 'webgl7'];
/** The pages shot with a drawing and trade markers over the engine's candles. */
const DRAWN = ['webgl4', 'webgl6'];

/** A trend line drawn with the mouse, and the trade markers of a backtest, over the engine's candles. */
async function drawOverEngine(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  await ctx.step('run a backtest for its trade markers', async () => {
    await page.locator('.dock-tab', { hasText: 'Backtest' }).click();
    await page.getByRole('button', { name: /Run backtest/ }).click();
    await page.getByText(/Backtest finished/).waitFor();
    await page.locator('.toast button').click();
    await page.locator('button[title="Collapse"]').click();
  });
  await ctx.step('zoom out to more trades', async () => {
    const box = (await page.locator('.chart-container').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 240);
    await page.waitForTimeout(500);
  });
  await ctx.step('draw a trend line', async () => {
    await pickRailTool(page, 'Lines', 'Trend Line');
    const box = (await page.locator('.chart-container').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.22, { steps: 12 });
    await page.mouse.up();
    // The drawing is saved a moment after it is placed.
    await page.waitForTimeout(700);
    if ((await storedDrawings(ctx)).length !== 1) throw new Error('the trend line was not drawn');
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.12);
    // Off the chart, so that no crosshair is in the shot.
    await page.mouse.move(box.x + box.width / 2, 0);
  });
}

export const enginePages: Scenario = {
  name: 'engine-pages',
  description:
    'The chart app on each chart engine page, /webgl2 to /webgl7, one desktop screenshot per page; on /webgl4 and /webgl6 with a trend line and trade markers over the candles',
  viewports: ['desktop'],
  async run(ctx) {
    for (const name of PAGES) {
      await ctx.step(`open /${name}`, () => ctx.page.goto(`/${name}`));
      await ctx.waitForChart();
      // TapeDelta downloads its engine after the chart is on the page.
      if (name === 'webgl6') await ctx.step('wait for TapeDelta', () => ctx.page.locator('[data-tapedelta="ready"]').waitFor());
      const drawn = DRAWN.includes(name);
      if (drawn) await drawOverEngine(ctx);
      await ctx.screenshot(name);
      // The other pages are shot without it.
      if (drawn) await ctx.step('remove the drawing', () => ctx.settings.put('drawings.v2', null));
    }
  },
};
