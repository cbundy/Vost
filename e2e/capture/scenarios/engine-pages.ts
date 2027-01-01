import { pickRailTool } from '../rail.ts';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { storedDrawings } from '../saved.ts';

const PAGES = ['webgl2', 'webgl3', 'webgl4', 'webgl5', 'webgl6', 'webgl7'];
/** The pages shot with a drawing and trade markers over the engine's candles. */
const DRAWN = ['webgl4', 'webgl5', 'webgl6'];

/** A trend line drawn with the mouse, and the trade markers of a backtest, over the engine's candles. */
async function drawOverEngine(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  await ctx.step('run a backtest for its trade markers', async () => {
    await page.locator('.dock-tab', { hasText: 'Backtest' }).click();
    // A click waits for the page to be idle again, and these thousands of trades hold it for several seconds on an
    // engine under the overlay: 7 s on /webgl5 on the machine this was sized on, near the 10 s a step is given.
    await page.getByRole('button', { name: /Run backtest/ }).click({ timeout: 60_000 });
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

/** The price scale's mode, picked from the chart's right-click menu, and checked there. */
async function pickScaleMode({ page }: ScenarioContext, label: string): Promise<void> {
  const box = (await page.locator('.chart-container').boundingBox())!;
  const openMenu = () => page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.12, { button: 'right' });
  const item = page.getByRole('menuitemradio', { name: label, exact: true });
  await openMenu();
  await item.click();
  await openMenu();
  if ((await item.getAttribute('aria-checked')) !== 'true') throw new Error(`${label} is not checked`);
  await page.keyboard.press('Escape');
  // Off the chart, so that no crosshair is in the shot.
  await page.mouse.move(box.x + box.width / 2, 0);
  await page.waitForTimeout(500);
}

/** The price axis as TapeDelta painted it: it writes its labels in WebGL, where only the picture holds them. */
async function priceAxis({ page }: ScenarioContext): Promise<Buffer> {
  const box = (await page.locator('[data-tapedelta]').boundingBox())!;
  return page.screenshot({ clip: { x: box.x + box.width - 55, y: box.y, width: 55, height: box.height * 0.8 } });
}

export const enginePages: Scenario = {
  name: 'engine-pages',
  description:
    'The chart app on each chart engine page, /webgl2 to /webgl7, one desktop screenshot per page; on /webgl4, /webgl5 and /webgl6 with a trend line and trade markers over the candles, and /webgl6 again with the price scale in Logarithmic',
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
      if (name === 'webgl6') {
        await ctx.step('switch the price scale to Logarithmic', async () => {
          const linear = await priceAxis(ctx);
          await pickScaleMode(ctx, 'Logarithmic');
          if (linear.equals(await priceAxis(ctx))) throw new Error('the price axis did not change');
        });
        await ctx.screenshot(`${name}-log`);
        // The other pages are shot without the log scale.
        await ctx.step('back to Linear', () => pickScaleMode(ctx, 'Linear'));
      }
      // The other pages are shot without it.
      if (drawn) await ctx.step('remove the drawing', () => ctx.settings.put('drawings.v2', null));
    }
  },
};
