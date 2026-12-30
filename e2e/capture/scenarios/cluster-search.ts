import type { Page } from 'playwright';
import { openFootprintChart, scaleBars, scriptTrades } from '../footprintTrades.ts';
import type { Scenario } from '../scenario.ts';

/** An hourly chart opens with older bars still to load, which Extend scan needs; a minute chart has paged them all in. */
const TIMEFRAME = '1h';
/** Wide enough bars for the footprint's rows to be drawn. */
const ZOOM = { desktop: 6, narrow: 7 } as const;

/** Holds every zero-delay timer, which is how a scan yields, until released: the dialog stays as it is mid-scan. */
const holdScan = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { setTimeout: (fn: () => void, ms?: number) => number; releaseScan?: () => void };
    const real = w.setTimeout.bind(window);
    const held: (() => void)[] = [];
    w.setTimeout = (fn, ms) => (ms === 0 ? (held.push(fn), 0) : real(fn, ms));
    w.releaseScan = () => {
      w.setTimeout = real;
      for (const fn of held) fn();
    };
  });
const releaseScan = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { releaseScan(): void }).releaseScan());

export const clusterSearch: Scenario = {
  name: 'cluster-search',
  description:
    'Cluster search over the Volume Footprint of an hourly BTC chart with scripted trades: opened from the Imbalance tab, one condition with its Try one chips, the type list, two groups, no conditions, a scan held mid-way with Cancel, the hits listed and ringed on the chart, a jump to one, Extend scan after a history page that failed (the older bars join, then the exchange has no more), and a preset saved and kept over a reload',
  viewports: ['desktop', 'narrow'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const row = page.locator('.legend-row', { hasText: 'Volume Footprint' });
    const dialog = page.locator('.cs-dialog');
    const button = (name: string | RegExp) => dialog.getByRole('button', { name, exact: typeof name === 'string' });
    const pick = async (list: string, option: string, nth = 0) => {
      await dialog.getByRole('combobox', { name: list, exact: true }).nth(nth).click();
      await page.getByRole('listbox', { name: list }).getByRole('option', { name: option, exact: true }).click();
    };
    const openScanner = async () => {
      await row.hover();
      await row.getByRole('button', { name: 'Volume Footprint - Settings' }).click();
      const settings = page.locator('.fp-settings');
      await settings.getByRole('tab', { name: 'Imbalance' }).click();
      await settings.getByRole('button', { name: 'Open scanner' }).click();
      await dialog.waitFor();
      await settings.waitFor({ state: 'detached' });
      await page.mouse.move(0, 0);
    };
    const results = dialog.getByRole('region', { name: 'Results' });
    const scanned = async () => Number(/Scanned (\d+) bar/.exec((await results.innerText()) ?? '')?.[1]);
    const showTop = () => dialog.locator('.modal-body').evaluate((el) => el.scrollTo(0, 0));
    const showResults = () => results.evaluate((el) => el.scrollIntoView({ block: 'end' }));

    await ctx.step('the footprint, its history stopping at a page that fails', async () => {
      await scriptTrades(ctx, { failOlder: true, timeframe: TIMEFRAME });
      await openFootprintChart(ctx, TIMEFRAME);
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: 'Chart type', exact: true }).click();
      await page.getByRole('menu', { name: 'Chart types' }).getByRole('menuitemradio', { name: 'Volume Footprint', exact: true }).click();
      if (narrow && (await page.getByRole('dialog', { name: 'More' }).count()) > 0) await page.keyboard.press('Escape');
      await row.locator('.footprint-chip').filter({ hasText: 'History incomplete' }).waitFor();
      await scaleBars(page, ZOOM[viewport]);
    });

    await ctx.step('Open scanner on the Imbalance tab opens Cluster search on one condition', async () => {
      await openScanner();
      await button('Stacked buy imbalances').waitFor();
      await dialog.getByText('Find bars in the loaded range where 3 or more consecutive imbalances formed on one side.').waitFor();
      await ctx.screenshot('one-condition');
      await dialog.getByRole('combobox', { name: 'Condition type' }).click();
      await page.getByRole('listbox', { name: 'Condition type' }).waitFor();
      await ctx.screenshot('type-list');
      await page.keyboard.press('Escape');
      await page.getByRole('listbox', { name: 'Condition type' }).waitFor({ state: 'detached' });
    });

    await ctx.step('two groups, of three rules and one', async () => {
      await button('+ Condition').click();
      await button('+ Condition').click();
      await button('+ OR group').click();
      await dialog.getByRole('radiogroup', { name: 'Between groups' }).waitFor();
      await ctx.screenshot('groups');
    });

    await ctx.step('with no conditions there is nothing to scan', async () => {
      while ((await button('Remove condition').count()) > 0) await button('Remove condition').first().click();
      await dialog.getByText('Add a rule to describe the cells to find.').waitFor();
      if (!(await button('Scan').isDisabled())) throw new Error('Scan is enabled without a condition');
      await ctx.screenshot('no-conditions');
    });

    await ctx.step('a scan shows Cancel while it runs, and Cancel ends it', async () => {
      await button('+ Condition').click();
      await pick('Side', 'Buy');
      await holdScan(page);
      await button('Scan').click();
      await button('Scanning...').waitFor();
      await ctx.screenshot('scanning');
      await button('Cancel').click();
      await releaseScan(page);
      await button('Scan').waitFor();
      if ((await results.count()) > 0) throw new Error('a cancelled scan listed results');
    });

    let before = 0;
    await ctx.step('the hits are listed, and ringed on the chart', async () => {
      await button('Scan').click();
      await results.locator('li').first().waitFor();
      before = await scanned();
      await showResults();
      await ctx.screenshot('results');
    });

    await ctx.step('picking a hit centres its bar', async () => {
      await results.locator('li button').first().click();
      await page.waitForTimeout(500);
      // The dialog covers the middle of the pane: it is hidden for the picture only.
      const hide = await page.addStyleTag({ content: '.modal-overlay { visibility: hidden; }' });
      await ctx.screenshot('jumped');
      await hide.evaluate((el) => (el as HTMLElement).remove());
    });

    await ctx.step('Extend scan loads older bars and retries the history: more bars are scanned, then no more are served', async () => {
      await scriptTrades(ctx, { timeframe: TIMEFRAME });
      await button(/^Extend scan/).click();
      await dialog.getByText('The exchange serves no older trades.').waitFor();
      await button('Scan').waitFor();
      const after = await scanned();
      if (!(after > before)) throw new Error(`Extend scan did not add bars: ${before} then ${after}`);
      if (!(await button(/^Extend scan/).isDisabled())) throw new Error('Extend scan is still offered');
      await showResults();
      await ctx.screenshot('extended');
    });

    await ctx.step('a preset is saved and is still there after a reload', async () => {
      await button('Clear').click();
      await results.waitFor({ state: 'detached' });
      await showTop();
      await button(/^Presets/).click();
      const name = dialog.getByRole('textbox', { name: 'Preset name' });
      // A kept name that starts the next one: the picker must still land on the one just saved.
      await name.fill('Buy');
      await button('Save').click();
      await name.fill('Buy stacks');
      await button('Save').click();
      if ((await name.inputValue()) !== 'Buy stacks') throw new Error(`Save picked "${await name.inputValue()}", not the preset just saved`);
      await dialog.getByRole('combobox', { name: 'Preset' }).getByText('Buy stacks').waitFor();
      await ctx.screenshot('presets');
      // Saved a moment after the change.
      await page.waitForTimeout(1500);
      await page.reload();
      await row.locator('.footprint-chip').filter({ hasText: /^Since / }).waitFor();
      await scaleBars(page, ZOOM[viewport]);
      await openScanner();
      await button(/^Presets/).click();
      await pick('Preset', 'Buy stacks');
      await dialog.getByText('Find bars in the loaded range where 3 or more consecutive buy imbalances formed.').waitFor();
      await ctx.screenshot('presets-reloaded');
    });
  },
};
