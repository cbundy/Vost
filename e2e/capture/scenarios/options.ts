import type { Page } from 'playwright';
import type { OptionsSnapshot } from '../../../shared/options.ts';
import { MODE_IDS } from '../../../shared/themes.ts';
import type { Scenario, ScenarioContext } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };

/** What must hold of the panel at any width: no sideways scroll, and each study's line cut to one line. */
async function fits(page: Page, where: string): Promise<void> {
  const l = await page.locator('.options-panel').evaluate((panel) => ({
    scroll: panel.scrollWidth - panel.clientWidth,
    wide: [...panel.querySelectorAll('.options-cell, .options-tab, .options-study')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
    lines: [...panel.querySelectorAll('.options-study-desc')].filter((e) => e.getBoundingClientRect().height > 20).length,
  }));
  if (l.scroll > 0 || l.wide.length > 0 || l.lines > 0) throw new Error(`${where}: ${JSON.stringify(l)}`);
}

/**
 * The fake Deribit's spot is fixed and the fake candles are not, so the two disagree as real ones never do: answer the
 * options with every price moved to the chart's last close, or the studies would lie off the price scale.
 *
 * The fake chain also holds more calls than puts at every strike, so its net gamma never turns negative and the GEX
 * Curve would have no flip: the instruments get the put interest below spot that a real chain has.
 */
async function pricedLikeTheChart(page: Page): Promise<void> {
  await page.route('**/api/options?*', async (route) => {
    // The first fetch may come before the candles: wait for the legend to show a close.
    const legend = await page.locator('.chart-legend .legend-head', { hasText: /C\s*\d/ }).innerText();
    const close = Number(/C\s*([\d,.]+)/.exec(legend)![1].replaceAll(',', ''));
    const answer = await route.fetch();
    const snapshot = (await answer.json()) as OptionsSnapshot;
    const scale = close / snapshot.spot;
    const { summary } = snapshot;
    snapshot.spot *= scale;
    for (const o of snapshot.instruments) {
      o.strike = Math.round(o.strike * scale);
      o.forward *= scale;
      if (o.gamma !== null) o.gamma /= scale;
      if (o.type === 'put' && o.strike < snapshot.spot) o.openInterest *= 1.6;
    }
    for (const row of [...summary.gexByStrike, ...summary.gexNearest]) row.strike = Math.round(row.strike * scale);
    for (const m of [summary.expectedMove, ...summary.expectedMoves]) if (m) m.move *= scale;
    if (summary.topNode) summary.topNode.strike = Math.round(summary.topNode.strike * scale);
    await route.fulfill({ response: answer, json: snapshot });
  });
}

/** Drags the price scale down, so more prices fit the pane. Returns the chart's box. */
async function squeezePriceScale(page: Page) {
  const box = (await page.locator('.chart-container').boundingBox())!;
  await page.mouse.move(box.x + box.width - 30, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 30, box.y + box.height * 0.85, { steps: 20 });
  await page.mouse.up();
  return box;
}

async function open(ctx: ScenarioContext, prefs: object): Promise<void> {
  const { page } = ctx;
  await ctx.settings.put('prefs.v1', { ...PREFS, ...prefs });
  await page.goto('/');
  await page.locator('.chart-container canvas').first().waitFor({ state: 'visible' });
  await page.locator('.chart-legend .legend-title', { hasText: 'BTC' }).waitFor();
  await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

export const options: Scenario = {
  name: 'options',
  description:
    'The Options side panel on a BTC chart, fed by the fake Deribit: the toolbar opener, the header figures and Levels tab at the default width and at the width of the 14:20 still, each of the four modes, another tab, the Chain tab at the width of the 17:50 still with puts alone, its settings menu, Full chain and Flow Tape, the end of the Levels list, GEX Curve on the chart, Greek Exposure with each of its four greeks, GEX Profile and Expected Move on the chart with their settings and legend note, the empty state on the demo symbol, a server error with Retry, and the narrow-screen sheet',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const panel = page.locator('.options-panel');
    const figures = panel.locator('.options-move-value', { hasText: '±' });
    const show = async () => {
      await showSideSection(page, 'Options', narrow);
      await figures.waitFor();
    };

    await ctx.step('open the panel on a BTC chart', async () => {
      await open(ctx, {});
      if (narrow) await show();
      else await page.locator('.topbar-toolbar').getByRole('button', { name: 'Options', exact: true }).click();
      await figures.waitFor();
      await fits(page, 'default width');
      // Seven section buttons still sit beside the title: the header stays one 44px row.
      if (!narrow) {
        const height = await page.locator('#sidebar .drawer-head').evaluate((e) => e.getBoundingClientRect().height);
        if (Math.abs(height - 44) > 1) throw new Error(`the panel header is ${height}px tall`);
      }
    });
    await ctx.screenshot('levels');

    // Off the buttons, and past their colour transition, so no screenshot catches a half-switched one.
    const settle = async () => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
    };
    const chain = panel.locator('.options-chain');
    const openChain = async () => {
      await panel.getByRole('tab', { name: 'Chain' }).click();
      await chain.locator('.options-chain-spot').waitFor();
      await settle();
      await fits(page, 'Chain tab');
      const wide = await chain.evaluate((el) => Array.from(el.querySelectorAll('.options-chain-price, .options-chain-table')).filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map((e) => e.textContent));
      if (wide.length > 0) throw new Error(`Chain tab overflows: ${JSON.stringify(wide)}`);
    };
    const dialog = page.locator('.options-chain-dialog');
    const chainViews = async () => {
      await ctx.step('Full chain lists every strike', async () => {
        await chain.getByRole('button', { name: 'Full chain' }).click();
        const rows = dialog.locator('.options-chain-row');
        await rows.first().waitFor();
        if ((await rows.count()) !== 7) throw new Error(`Full chain has ${await rows.count()} strikes`);
      });
      await ctx.screenshot('chain-full');
      await ctx.step('Esc closes Full chain alone; Flow Tape opens and its close button closes it', async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        // The panel (a drawer on a narrow screen) stays.
        await chain.waitFor();
        await chain.getByRole('button', { name: 'Flow Tape' }).click();
        await dialog.locator('.options-tape tbody tr').first().waitFor();
        const over = await dialog.locator('.options-chain-scroll').evaluate((el) => el.scrollWidth - el.clientWidth);
        if (over > 0) throw new Error(`Flow Tape scrolls sideways by ${over}px`);
      });
      await ctx.screenshot('chain-flow-tape');
      await dialog.getByTitle('Close (Esc)').click();
      await dialog.waitFor({ state: 'detached' });
    };

    if (narrow) {
      await ctx.step('the Chain tab in the sheet', openChain);
      await chain.scrollIntoViewIfNeeded();
      await ctx.screenshot('chain');
      await chainViews();
      return;
    }

    await ctx.step('the opener is pressed', async () => {
      const pressed = await page.locator('.tb-opener-options').getAttribute('aria-pressed');
      if (pressed !== 'true') throw new Error(`aria-pressed is ${pressed}`);
    });

    await ctx.step('the still’s width', async () => {
      await page.setViewportSize({ width: 1600, height: 900 });
      await open(ctx, { sidePanel: 'options', sidebarWidth: 478 });
      await figures.waitFor();
      await fits(page, '478px');
    });
    await ctx.screenshot('still');

    await ctx.step('the end of the Levels list, as in the 14:27 still', async () => {
      await panel.locator('.options-study').last().scrollIntoViewIfNeeded();
    });
    await ctx.screenshot('still-list');

    await ctx.step('the Chain tab at the width of the 17:50 still', openChain);
    await ctx.screenshot('chain');

    await ctx.step('puts alone', async () => {
      await chain.getByRole('button', { name: 'Puts', exact: true }).click();
      await chain.locator('.options-chain-quote.call').first().waitFor({ state: 'detached' });
      await settle();
    });
    await ctx.screenshot('chain-puts');

    await ctx.step('the settings menu', async () => {
      await chain.getByRole('button', { name: 'Calls and puts' }).click();
      await chain.getByRole('button', { name: 'Chain settings' }).click();
      await chain.locator('.options-chain-menu').waitFor();
      await settle();
    });
    await ctx.screenshot('chain-settings');
    await page.keyboard.press('Escape');
    await chain.locator('.options-chain-menu').waitFor({ state: 'detached' });
    await chainViews();

    for (const mode of MODE_IDS) {
      await ctx.step(`${mode} mode`, async () => {
        await open(ctx, { sidePanel: 'options', mode });
        await page.waitForFunction((m) => document.documentElement.getAttribute('data-mode') === m, mode);
        await figures.waitFor();
      });
      await ctx.screenshot(`mode-${mode}`);
    }

    await ctx.step('the arrow keys move to the next tab', async () => {
      await open(ctx, { sidePanel: 'options' });
      await panel.getByRole('tab', { name: 'Levels' }).focus();
      await page.keyboard.press('ArrowRight');
      await panel.getByText('Flow is coming soon.').waitFor();
    });
    await ctx.screenshot('flow');

    await ctx.step('a failed fetch offers Retry, which loads the figures', async () => {
      await page.route('**/api/options?*', (route) => route.fulfill({ status: 502, json: { error: 'Deribit answered 503' } }));
      await open(ctx, { sidePanel: 'options' });
      await panel.getByText('Deribit answered 503').waitFor();
      await ctx.screenshot('error');
      await page.unroute('**/api/options?*');
      await panel.getByRole('button', { name: 'Retry' }).click();
      await figures.waitFor();
    });

    await ctx.step('a symbol without options', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1d', sidePanel: 'options' });
      await page.goto('/');
      await ctx.waitForChart();
      await panel.getByText('Options data is not available for DEMO.').waitFor();
    });
    await ctx.screenshot('unavailable');

    await ctx.step('the + of GEX Curve draws the curve and its flip on the BTC chart', async () => {
      // Leave the page before seeding: what it still has to save would overwrite the seed.
      await page.goto('about:blank');
      await pricedLikeTheChart(page);
      await open(ctx, { sidePanel: 'options', timeframe: '1d' });
      await figures.waitFor();
      await panel.getByRole('button', { name: 'Add GEX Curve' }).click();
      await page.locator('.legend-row', { hasText: 'GEX Curve' }).waitFor();
      // The curve reaches past the bars' range: show more prices.
      await squeezePriceScale(page);
      await settle();
      if ((await page.locator('.legend-row-note').count()) > 0) throw new Error('GEX Curve has a note: it found no flip');
    });
    await ctx.screenshot('studies-gex-curve');
    await page.locator('.legend-row', { hasText: 'GEX Curve' }).hover();
    await page.getByRole('button', { name: 'GEX Curve - Remove' }).click();
    await page.locator('.legend-row', { hasText: 'GEX Curve' }).waitFor({ state: 'detached' });

    await ctx.step('the + of Greek Exposure draws its delta bars on the BTC chart', async () => {
      await panel.getByRole('button', { name: 'Add Greek Exposure' }).click();
      await page.locator('.legend-row', { hasText: 'Greek Exposure' }).waitFor();
      await settle();
    });
    await ctx.screenshot('studies-greek-delta');
    for (const greek of ['Gamma', 'Vanna', 'Charm']) {
      await ctx.step(`Greek Exposure switched to ${greek}`, async () => {
        await page.locator('.legend-row', { hasText: 'Greek Exposure' }).hover();
        await page.getByRole('button', { name: /^Greek Exposure .* - Settings$/ }).click();
        await page.getByRole('dialog').getByRole('combobox', { name: 'Greek' }).click();
        await page.getByRole('listbox', { name: 'Greek' }).getByRole('option', { name: greek }).click();
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'detached' });
        await page.locator('.legend-row', { hasText: greek }).waitFor();
        await settle();
      });
      await ctx.screenshot(`studies-greek-${greek.toLowerCase()}`);
    }
    await page.locator('.legend-row', { hasText: 'Greek Exposure' }).hover();
    await page.getByRole('button', { name: /^Greek Exposure .* - Remove$/ }).click();
    await page.locator('.legend-row', { hasText: 'Greek Exposure' }).waitFor({ state: 'detached' });

    await ctx.step('“Show levels on chart” puts both studies on the BTC chart', async () => {
      await panel.getByRole('button', { name: 'Show levels on chart' }).click();
      await panel.getByRole('button', { name: 'Levels on chart', pressed: true }).waitFor();
      for (const name of ['GEX Profile', 'Expected Move']) await page.locator('.legend-row', { hasText: name }).waitFor();
      // The band lies ahead of the last bar and is wider than the bars' range: squeeze the price scale and scroll on.
      const box = await squeezePriceScale(page);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(600, 0);
      await page.mouse.move(box.x + box.width / 2, box.y - 20);
    });
    await ctx.screenshot('studies');

    await ctx.step('the Expected Move settings, on all expiries', async () => {
      await page.locator('.legend-row', { hasText: 'Expected Move' }).hover();
      await page.getByRole('button', { name: 'Expected Move - Settings' }).click();
      await page.getByRole('dialog').getByRole('combobox', { name: 'Expiry' }).click();
      await page.getByRole('listbox', { name: 'Expiry' }).getByRole('option', { name: 'All expiries' }).click();
    });
    await ctx.screenshot('studies-settings');

    await ctx.step('every expiry is a step of the cone', async () => {
      await page.keyboard.press('Escape');
      await page.mouse.move(0, 0);
    });
    await ctx.screenshot('studies-cone');

    await ctx.step('a symbol without options notes it on the legend rows', async () => {
      await page.getByLabel('Provider', { exact: true }).selectOption('demo');
      await ctx.waitForChart();
      await page.locator('.legend-row-note', { hasText: 'No options data for this symbol' }).nth(1).waitFor();
    });
    await ctx.screenshot('studies-unavailable');
    await page.unroute('**/api/options?*');
  },
};
