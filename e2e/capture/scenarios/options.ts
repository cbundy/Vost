import type { Page } from 'playwright';
import type { OptionsHistory, OptionsHistoryRow, OptionsSnapshot } from '../../../shared/options.ts';
import { MODE_IDS } from '../../../shared/themes.ts';
import { CHART_PALETTES } from '../../../client/src/lib/chartPalettes.ts';
import { VIEWPORTS, type Scenario, type ScenarioContext } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

const PREFS = { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1h' };

/** The study count the toolbar's Indicators button shows; none is shown for a chart without studies. */
async function studyCount(page: Page): Promise<number> {
  const count = page.locator('.tb-opener-indicators').locator('.tb-count, .badge');
  return (await count.count()) === 0 ? 0 : Number(await count.innerText());
}

/** What must hold of the panel at any width: no sideways scroll, and each study's line cut to one line. */
async function fits(page: Page, where: string): Promise<void> {
  const l = await page.locator('.options-panel').evaluate((panel) => ({
    scroll: panel.scrollWidth - panel.clientWidth,
    wide: [...panel.querySelectorAll('.options-cell, .options-tab, .options-study, .options-flow-legend, .options-flow-head, .options-flow-views, .options-flow-row')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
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
    const close = await lastClose(page);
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
    for (const c of snapshot.flow.contracts) c.strike = Math.round(c.strike * scale);
    for (const row of snapshot.flow.strikeMinutes) row[1] = Math.round(row[1] * scale);
    await route.fulfill({ response: answer, json: snapshot });
  });
}

/** The last close the legend shows: the first fetch may come before the candles, so this waits for one. */
async function lastClose(page: Page): Promise<number> {
  const legend = await page.locator('.chart-legend .legend-head', { hasText: /C\s*\d/ }).innerText();
  return Number(/C\s*([\d,.]+)/.exec(legend)![1].replaceAll(',', ''));
}

/**
 * `span` seconds of 5-minute recordings up to `to`, priced like the chart, of which the last of each `step` is answered,
 * as the server does (its recorder is off here). The walls change every four hours and pulse within them, so a column out
 * of line with its candle would show. With `outage`, nothing was recorded for a sixth of the span, so the history's lines
 * break. The oldest quarter lacks the volatility figures, as rows recorded before the server kept them do.
 */
function seededRows(close: number, to: number, step: number, outage: boolean, span: number): OptionsHistoryRow[] {
  const gap = Math.round(close * 0.004);
  const strikes = Array.from({ length: 15 }, (_, i) => Math.round(close) + (i - 7) * gap);
  const rows = new Map<number, OptionsHistoryRow>();
  for (let time = Math.ceil((to - span) / 300) * 300; time <= to; time += 300) {
    if (outage && time > to - (span * 11) / 24 && time <= to - (span * 7) / 24) continue;
    const block = Math.floor(time / 14_400);
    const pulse = 0.7 + 0.3 * Math.sin(time / 2700);
    const call = 9 + (block % 3);
    const put = 3 + (block % 2) * 2;
    const nets = strikes.map((strike, i): [number, number] => {
      const size = (at: number) => Math.exp(-((i - at) ** 2) / 3);
      return [strike, Math.round(1e7 * pulse * (size(call) - 0.8 * size(put) + (i < 7 ? -0.05 : 0.05)))];
    });
    const sum = (of: Array<[number, number]>) => of.reduce((all, [, net]) => all + net, 0);
    const above = sum(nets.filter(([strike]) => strike > close));
    const below = sum(nets.filter(([strike]) => strike <= close));
    const old = time < to - (span * 3) / 4;
    const wave = (periods: number) => Math.sin(((time - to) / span) * 2 * Math.PI * periods);
    const atmIv = old ? null : 0.52 + 0.07 * wave(2) + 0.02 * wave(9);
    const rr25 = old ? null : -0.02 + 0.035 * wave(1.5) + 0.008 * wave(11);
    rows.set(Math.floor(time / step), { time, spot: close, total: above + below, above, below, strikes: nets, atmIv, rr25 });
  }
  return [...rows.values()];
}

/** Answers the options history with the seeded recordings, a day of them unless `span` says, or with nothing recorded. */
async function seededHistory(page: Page, recorded: boolean, outage = false, span = 86_400): Promise<void> {
  await page.unroute('**/api/options/history?*');
  await page.route('**/api/options/history?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const [from, to, step] = ['from', 'to', 'step'].map((name) => Number(query.get(name)));
    const rows = recorded ? seededRows(await lastClose(page), to, step, outage, span) : [];
    const json: OptionsHistory = { currency: 'BTC', interval: 300, from, to, since: rows[0]?.time ?? null, rows };
    await route.fulfill({ json });
  });
}

/** Options Heatmap on BTC 1h over a seeded day, its Style rows, and its note while nothing is recorded. */
async function heatmap(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Options Heatmap' });
  const add = async () => {
    await open(ctx, { sidePanel: 'options' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.getByRole('button', { name: 'Add Options Heatmap' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    await page.locator('.topbar-toolbar, .topbar').getByRole('button', { name: '1h', pressed: true }).first().waitFor();
  };
  const settle = async () => {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
  };

  await ctx.step('the + of Options Heatmap colours the recorded strikes behind the BTC candles', async () => {
    // Leave the page before seeding: what it still has to save would overwrite the seed.
    await page.goto('about:blank');
    // The studies of the steps before are saved with the layout: start from one chart again.
    await ctx.settings.put('layout.v1', {});
    await seededHistory(page, true);
    const answered = page.waitForResponse('**/api/options/history?*');
    await add();
    await answered;
    // Zoom in at the last bar, so the recorded day fills a good part of the pane and stays in view.
    const box = (await page.locator('.chart-container').boundingBox())!;
    await page.mouse.move(box.x + box.width - 110, box.y + box.height / 2);
    for (let i = 0; i < (narrow ? 2 : 8); i++) await page.mouse.wheel(0, -100);
    await settle();
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Options Heatmap has a note over seeded rows');
  });
  await ctx.screenshot('heatmap');

  if (!narrow) {
    await ctx.step('the Style rows of Options Heatmap', async () => {
      await row.hover();
      await page.getByRole('button', { name: 'Options Heatmap - Settings' }).click();
      await page.getByRole('dialog').getByRole('tab', { name: 'Style' }).click();
      await settle();
    });
    await ctx.screenshot('heatmap-settings');
    await page.keyboard.press('Escape');
  }

  await ctx.step('nothing recorded yet is noted on the legend row', async () => {
    await page.goto('about:blank');
    await seededHistory(page, false);
    // The study was saved with the layout: the reload brings it back.
    await open(ctx, { sidePanel: 'options' });
    await row.locator('.legend-row-note', { hasText: 'No options history yet' }).waitFor();
    await settle();
  });
  await ctx.screenshot('heatmap-empty');
  await row.hover();
  await page.getByRole('button', { name: 'Options Heatmap - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options/history?*');
}

/** Exposure History in its own pane under the BTC 1h chart, with Options Heatmap, and its note while nothing is recorded. */
async function exposureHistory(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const legend = page.locator('.pane-legend', { hasText: 'Exposure History' });
  const settle = async () => {
    await page.waitForTimeout(300);
  };

  await ctx.step('the + of Exposure History draws its three lines under the chart, with Options Heatmap', async () => {
    // Leave the page before seeding: what it still has to save would overwrite the seed.
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await seededHistory(page, true, true);
    await open(ctx, { sidePanel: 'options' });
    if (narrow) await showSideSection(page, 'Options', true);
    let requests = 0;
    const count = (request: { url(): string }) => void (requests += request.url().includes('/api/options/history?') ? 1 : 0);
    page.on('request', count);
    const answered = page.waitForResponse('**/api/options/history?*');
    await panel.getByRole('button', { name: 'Add Options Heatmap' }).click();
    await answered;
    await panel.getByRole('button', { name: 'Add Exposure History' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await legend.waitFor();
    const box = (await page.locator('.chart-container').boundingBox())!;
    await page.mouse.move(box.x + box.width - 110, box.y + box.height / 3);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100);
    // The crosshair on a recorded bar: the legend reads the three values there.
    await page.mouse.move(box.x + box.width * (narrow ? 0.65 : 0.66), box.y + box.height / 3);
    await legend.locator('.pane-legend-entry b', { hasText: '$' }).nth(2).waitFor();
    await settle();
    if ((await legend.locator('.pane-legend-note').count()) > 0) throw new Error('Exposure History has a note over seeded rows');
    page.off('request', count);
    if (requests !== 1) throw new Error(`the heatmap and Exposure History made ${requests} history requests`);
    const values = await legend.locator('.pane-legend-entry b').allInnerTexts();
    if (!values.every((v) => /^([+-]?\$[\d.]+[KMBT]?)$/.test(v))) throw new Error(`the legend reads ${values.join(' ')}`);
  });
  await ctx.screenshot('exposure-history');

  if (!narrow) {
    await ctx.step('nothing recorded yet is noted on the pane’s legend', async () => {
      await page.goto('about:blank');
      await seededHistory(page, false);
      // The studies were saved with the layout: the reload brings them back.
      await open(ctx, { sidePanel: 'options' });
      await legend.locator('.pane-legend-note', { hasText: 'No options history yet' }).waitFor();
      await page.mouse.move(0, 0);
      await settle();
    });
    await ctx.screenshot('exposure-history-empty');
  }
  await page.unroute('**/api/options/history?*');
}

/** Implied Volatility and Risk Reversal Skew, added from the Volatility tab to the daily BTC chart over 60 seeded days. */
async function volatilityHistory(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const names = ['Implied Volatility', 'Risk Reversal Skew'];
  const legend = (name: string) => page.locator('.pane-legend', { hasText: name });
  const settle = async () => {
    await page.waitForTimeout(300);
  };
  const chartBox = async () => (await page.locator('.chart-container').boundingBox())!;

  await ctx.step('the + of each volatility study draws it in its own pane, over seeded days with an outage', async () => {
    // Leave the page before seeding: what it still has to save would overwrite the seed.
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await seededHistory(page, true, true, 60 * 86_400);
    await open(ctx, { sidePanel: 'options', timeframe: '1d' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.getByRole('tab', { name: 'Volatility' }).click();
    const answered = page.waitForResponse('**/api/options/history?*');
    for (const name of names) await panel.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await answered;
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    for (const name of names) await legend(name).waitFor();
    const box = await chartBox();
    await page.mouse.move(box.x + box.width - 110, box.y + box.height / 4);
    // Zoomed out on a wide screen, so the recordings before the outage are in view.
    for (let i = 0; i < (narrow ? 0 : 3); i++) await page.mouse.wheel(0, 100);
    // The crosshair on a recorded bar: each legend reads its value there.
    await page.mouse.move(box.x + box.width * (narrow ? 0.62 : 0.75), box.y + box.height / 4);
    for (const name of names) {
      await legend(name).locator('.pane-legend-entry b', { hasText: /^-?\d+\.\d\d$/ }).waitFor();
      if ((await legend(name).locator('.pane-legend-note').count()) > 0) throw new Error(`${name} has a note over seeded rows`);
    }
    await settle();
  });
  await ctx.screenshot('volatility-history');

  if (!narrow) {
    await ctx.step('the Style rows of Risk Reversal Skew, its zero line among them', async () => {
      await legend('Risk Reversal Skew').hover();
      await page.getByRole('button', { name: 'Risk Reversal Skew - Settings' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('tab', { name: 'Style' }).click();
      await dialog.getByRole('checkbox', { name: 'Zero line', exact: true }).waitFor();
      await page.mouse.move(0, 0);
      await settle();
    });
    await ctx.screenshot('volatility-history-settings');
    await page.keyboard.press('Escape');
  }

  await ctx.step('nothing recorded yet is noted on both panes’ legends', async () => {
    await page.goto('about:blank');
    await seededHistory(page, false);
    // The studies were saved with the layout: the reload brings them back.
    await open(ctx, { sidePanel: narrow ? null : 'options', timeframe: '1d' });
    for (const name of names) await legend(name).locator('.pane-legend-note', { hasText: 'No options history yet' }).waitFor();
    await page.mouse.move(0, 0);
    await settle();
  });
  await ctx.screenshot('volatility-history-empty');
  // The steps after start from a chart without them.
  await page.goto('about:blank');
  await ctx.settings.put('layout.v1', {});
  await page.unroute('**/api/options/history?*');
}

const DASHBOARD_LABELS = ['Expected move', 'Dealer regime', 'P/C ratio', '25Δ RR', 'Top node', 'Above / below spot', 'Total GEX', 'Gamma flip', 'Max pain'];

/**
 * The dashboard is painted on the canvas: reads the texts of its next repaint, and throws unless its nine tiles are
 * there, none of them broken or past the pane's edge.
 */
async function dashboardTexts(page: Page, box: { x: number; y: number; width: number; height: number }): Promise<string[]> {
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const real = proto.fillText;
    const painted = new Map<string, { text: string; cut: boolean }>();
    proto.fillText = function (text, x, y, maxWidth) {
      // The table's texts are its own left-aligned ones; a later paint of a line replaces the earlier.
      if (this.textAlign === 'left' && maxWidth !== undefined) {
        const right = x + Math.min(maxWidth, this.measureText(text).width);
        painted.set(`${Math.round(x)},${Math.round(y)}`, { text, cut: x < 0 || right > this.canvas.clientWidth || y > this.canvas.clientHeight });
      }
      real.call(this, text, x, y, maxWidth);
    };
    Object.assign(window, {
      dashboardRead: () => {
        proto.fillText = real;
        return [...painted.values()];
      },
    });
  });
  // The crosshair repaints the pane.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  const lines = await page.evaluate(() => (window as unknown as { dashboardRead(): Array<{ text: string; cut: boolean }> }).dashboardRead());
  const read = lines.map((l) => l.text);
  const missing = DASHBOARD_LABELS.filter((label) => !read.includes(label));
  if (read.length !== 27 || missing.length > 0) throw new Error(`the dashboard reads ${JSON.stringify(read)}`);
  if (lines.some((l) => l.cut || /NaN|Infinity|undefined/.test(l.text))) throw new Error(`the dashboard is cut off or broken: ${JSON.stringify(lines)}`);
  return read;
}

/** Options Dashboard on the BTC chart in its default corner, beside the panel's figures, then in another corner. */
async function dashboard(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Options Dashboard' });
  const box = async () => (await page.locator('.chart-container').boundingBox())!;

  await ctx.step('the + of Options Dashboard puts the nine tiles on the BTC chart', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('button', { name: 'Add Options Dashboard' }).click();
    const header = await panel.locator('.options-move-value, .options-cell .options-value').allInnerTexts();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    const read = await dashboardTexts(page, await box());
    // The panel's six values are on the chart too; the expected move carries its percent with it there.
    const absent = header.filter((value) => !read.some((t) => t === value || t.startsWith(`${value} `)));
    if (header.length !== 6 || absent.length > 0) throw new Error(`the panel reads ${header.join(' | ')}, the chart ${read.join(' | ')}`);
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Options Dashboard has a note');
  });
  await ctx.screenshot('dashboard');

  if (!narrow) {
    await ctx.step('Position: Top right', async () => {
      await row.hover();
      await page.getByRole('button', { name: 'Options Dashboard - Settings' }).click();
      await page.getByRole('dialog').getByRole('combobox', { name: 'Position' }).click();
      await page.getByRole('listbox', { name: 'Position' }).getByRole('option', { name: 'Top right' }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await dashboardTexts(page, await box());
    });
    await ctx.screenshot('dashboard-top-right');
  }
  await row.hover();
  await page.getByRole('button', { name: 'Options Dashboard - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options?*');
}

/** The texts the next repaint of the chart writes. */
async function paintedTexts(page: Page, box: { x: number; y: number; width: number; height: number }): Promise<string[]> {
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const real = proto.fillText;
    const painted = new Set<string>();
    proto.fillText = function (text, x, y, maxWidth) {
      painted.add(text);
      real.call(this, text, x, y, maxWidth);
    };
    Object.assign(window, {
      textsRead: () => {
        proto.fillText = real;
        return [...painted];
      },
    });
  });
  // The crosshair repaints the pane.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  return page.evaluate(() => (window as unknown as { textsRead(): string[] }).textsRead());
}

/** Options Odds Cloud on the daily BTC chart, where the fake chain's 2, 9 and 30 day expiries fit on screen. */
async function oddsCloud(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Options Odds Cloud' });

  await ctx.step('the + of Options Odds Cloud draws the bands widening to each expiry', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1d' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('button', { name: 'Add Options Odds Cloud' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    const box = (await page.locator('.chart-container').boundingBox())!;
    // Zoom out in time and scroll left, so the 30 days past the last bar are on screen.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < (narrow ? 5 : 3); i++) await page.mouse.wheel(0, 100);
    await page.waitForTimeout(300);
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * (narrow ? 0.1 : 0.2), box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();
    // The options' odds reach far past the range of the bars: show more prices.
    for (let i = 0; i < 3; i++) await squeezePriceScale(page);
    const texts = await paintedTexts(page, box);
    const absent = ['50%', '68%', '95%'].filter((band) => !texts.includes(band));
    if (absent.length > 0 || texts.some((t) => t.includes('NaN'))) throw new Error(`the chart reads ${texts.join(' | ')}`);
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Options Odds Cloud has a note');
  });
  await ctx.screenshot('odds-cloud');
  await row.hover();
  await page.getByRole('button', { name: 'Options Odds Cloud - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options?*');
}

/** Strike Breakdown on the daily BTC chart, on the nearest expiry. */
async function strikeBreakdown(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Strike Breakdown' });

  await ctx.step('the + of Strike Breakdown draws each strike’s calls and puts, and max pain', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1d' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('button', { name: 'Add Strike Breakdown' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    // The fake chain's strikes reach 20% either side of spot: show more prices.
    for (let i = 0; i < 2; i++) await squeezePriceScale(page);
    const texts = await paintedTexts(page, (await page.locator('.chart-container').boundingBox())!);
    const pain = texts.filter((t) => t.startsWith('Max pain '));
    const tops = ['C ', 'P '].filter((side) => !texts.some((t) => t.startsWith(side)));
    if (pain.length !== 1 || tops.length > 0 || texts.some((t) => /NaN|undefined/.test(t))) throw new Error(`the chart reads ${texts.join(' | ')}`);
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Strike Breakdown has a note');
  });
  await ctx.screenshot('strike-breakdown');
  await row.hover();
  await page.getByRole('button', { name: 'Strike Breakdown - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options?*');
}

/** Strike Matrix on the daily BTC chart: a column for each of the fake chain's three expiries, then zoomed out in price. */
async function strikeMatrix(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Strike Matrix' });
  const box = async () => (await page.locator('.chart-container').boundingBox())!;
  const reads = async () => {
    const expiries = await page.evaluate(() =>
      fetch('/api/options?currency=BTC')
        .then((r) => r.json())
        .then((s: { expiries: number[]; asOf: number }) =>
          s.expiries.filter((e) => e > s.asOf).slice(0, 4).map((e) => new Date(e).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }))),
    );
    const texts = await paintedTexts(page, await box());
    const absent = expiries.filter((day) => !texts.includes(day));
    const stars = texts.filter((t) => t.startsWith('★')).length;
    if (expiries.length !== 3 || absent.length > 0 || stars !== 1 || texts.some((t) => t.includes('NaN'))) throw new Error(`the chart reads ${texts.join(' | ')}`);
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Strike Matrix has a note');
  };

  await ctx.step('the + of Strike Matrix draws a column per expiry at the right of the BTC chart', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1d' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('button', { name: 'Add Strike Matrix' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    // The fake chain's strikes lie far apart: show more prices, so that several rows are on screen.
    await squeezePriceScale(page);
    await reads();
  });
  await ctx.screenshot('strike-matrix');

  if (!narrow) {
    await ctx.step('zoomed out in price, the rows thin without running into each other', async () => {
      for (let i = 0; i < 2; i++) await squeezePriceScale(page);
      await reads();
    });
    await ctx.screenshot('strike-matrix-zoomed-out');
  }
  await row.hover();
  await page.getByRole('button', { name: 'Strike Matrix - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options?*');
}

/** Moves the crosshair onto the first cell of the Volatility Surface and waits for its readout; answers what was written. */
async function hoverSurfaceCell(page: Page, box: { x: number; y: number }): Promise<string> {
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const real = { fillRect: proto.fillRect, fillText: proto.fillText };
    const seen = { cells: [] as number[][], texts: [] as string[] };
    proto.fillRect = function (x, y, width, height) {
      // A cell of the board is a column less the pixel between two.
      if (width === 43) seen.cells.push([x, y, width, height]);
      real.fillRect.call(this, x, y, width, height);
    };
    proto.fillText = function (text, x, y, maxWidth) {
      seen.texts.push(text);
      real.fillText.call(this, text, x, y, maxWidth);
    };
    Object.assign(window, { surfaceSeen: seen, surfaceRestore: () => Object.assign(proto, real) });
  });
  // The crosshair repaints the pane.
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.move(box.x + 210, box.y + 200);
  await page.waitForFunction(() => (window as unknown as { surfaceSeen: { cells: number[][] } }).surfaceSeen.cells.length > 0);
  const [x, y, width, height] = await page.evaluate(() => (window as unknown as { surfaceSeen: { cells: number[][] } }).surfaceSeen.cells[0]);
  await page.mouse.move(box.x + x + width / 2, box.y + y + height / 2);
  await page.waitForTimeout(300);
  const texts = await page.evaluate(() => {
    const held = window as unknown as { surfaceSeen: { texts: string[] }; surfaceRestore(): void };
    held.surfaceRestore();
    return held.surfaceSeen.texts;
  });
  const readout = texts.filter((t) => /^[A-Z][a-z]{2} \d+ · [\d,]+ · \d+\.\d%$/.test(t));
  if (readout.length === 0) throw new Error(`no readout among ${[...new Set(texts)].join(' | ')}`);
  return readout[readout.length - 1];
}

/** Volatility Surface on the daily BTC chart: a column per expiry of the fake chain, the readout, the settings and the demo symbol. */
async function volatilitySurface(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Volatility Surface' });
  const box = async () => (await page.locator('.chart-container').boundingBox())!;

  await ctx.step('the + of Volatility Surface draws a column per expiry at the right of the BTC chart', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1d' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('tab', { name: 'Volatility' }).click();
    await panel.getByRole('button', { name: 'Add Volatility Surface' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    // The fake chain's strikes lie far apart: show more prices, so that several rows are on screen.
    await squeezePriceScale(page);
    const expiries = await page.evaluate(() =>
      fetch('/api/options?currency=BTC')
        .then((r) => r.json())
        .then((s: { expiries: number[]; asOf: number }) =>
          s.expiries.filter((e) => e > s.asOf).slice(0, 4).map((e) => new Date(e).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }))),
    );
    const texts = await paintedTexts(page, await box());
    const absent = expiries.filter((day) => !texts.includes(day));
    if (expiries.length !== 3 || absent.length > 0 || texts.some((t) => /NaN|undefined/.test(t))) throw new Error(`the chart reads ${texts.join(' | ')}`);
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Volatility Surface has a note');
  });
  await ctx.screenshot('volatility-surface');

  if (!narrow) {
    await ctx.step('the crosshair over a cell reads its expiry, strike and IV', async () => {
      await hoverSurfaceCell(page, await box());
    });
    await ctx.screenshot('volatility-surface-crosshair');

    await ctx.step('its settings have a Low and a High row under Style', async () => {
      await row.hover();
      await page.getByRole('button', { name: 'Volatility Surface - Settings' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('tab', { name: 'Style' }).click();
      for (const name of ['Low', 'High']) await dialog.getByText(name, { exact: true }).waitFor();
      // Off the tabs, and past the underline's slide to Style.
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
    });
    await ctx.screenshot('volatility-surface-style');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    await ctx.step('the demo symbol has no options: the legend row notes it', async () => {
      await page.getByLabel('Provider', { exact: true }).selectOption('demo');
      await ctx.waitForChart();
      await row.locator('.legend-row-note', { hasText: 'No options data for this symbol' }).waitFor();
    });
  }
  await row.hover();
  await page.getByRole('button', { name: 'Volatility Surface - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options?*');
}

/**
 * The heights at which the chart shows runs of a colour near `rgb`: a lane is a translucent band over the chart's
 * ground, so a pixel counts when its hue is that colour's and it is well off the ground.
 */
async function laneLines(page: Page, box: { x: number; y: number; width: number; height: number }, color: string): Promise<number[]> {
  const shot = await page.screenshot({ clip: box });
  return page.evaluate(
    async ({ data, color }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
      const ground = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      // The lane's colour as it is painted: 60% over the ground.
      const under = hex(ground);
      const target = hex(color).map((v, i) => 0.6 * v + 0.4 * under[i]);
      const lines: number[] = [];
      let last = -10;
      // Past the legend at the top and short of the price scale, whose text holds the put colour's grey.
      for (let y = 120; y < image.height - 40; y++) {
        let hits = 0;
        for (let x = 0; x < image.width - 90; x++) {
          const at = (y * image.width + x) * 4;
          if (target.every((v, i) => Math.abs(pixels[at + i] - v) < 12)) hits++;
        }
        if (hits < 3) continue;
        // Rows that touch are one lane.
        if (y - last > 2) lines.push(y);
        last = y;
      }
      return lines;
    },
    { data: shot.toString('base64'), color },
  );
}

/** Strike Lanes on the hourly BTC chart, split and merged. */
async function strikeLanes(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Strike Lanes' });
  // The Calls and Puts colours of the default appearance.
  const { up, down } = CHART_PALETTES.terracotta.dark;
  const box = async () => (await page.locator('.chart-container').boundingBox())!;
  const settle = async () => {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
  };
  const lanesAt = async (color: string, what: string) => {
    const lines = await laneLines(page, await box(), color);
    if (lines.length < 3) throw new Error(`${what} lanes are seen at ${lines.join(', ') || 'no height'}`);
  };

  await ctx.step('the + of Strike Lanes draws lanes on the hourly BTC chart', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1h' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('button', { name: 'Add Strike Lanes' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.locator('.legend-row-note', { hasText: /^Lanes from \d/ }).waitFor();
    // Zoom in beside the last bar, which keeps the day of the trade window in view and widens it; then show more strikes.
    const at = await box();
    await page.mouse.move(at.x + at.width - 100, at.y + at.height / 2);
    for (let i = 0; i < (narrow ? 1 : 4); i++) await page.mouse.wheel(0, -100);
    await page.waitForTimeout(300);
    await squeezePriceScale(page);
    await settle();
    await lanesAt(up, 'call');
    await lanesAt(down, 'put');
  });
  await ctx.screenshot('strike-lanes');

  if (!narrow) {
    await ctx.step('Merge calls and puts draws one band of their sum on each strike', async () => {
      await row.hover();
      await page.getByRole('button', { name: 'Strike Lanes - Settings' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('switch', { name: 'Merge calls and puts' }).click();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await settle();
      await lanesAt('#3b82f6', 'merged');
    });
    await ctx.screenshot('strike-lanes-merged');
  }
  await row.hover();
  await page.getByRole('button', { name: 'Strike Lanes - Remove' }).click();
  await row.waitFor({ state: 'detached' });
}

/**
 * How many pixels of the price pane, clear of the legend and the price scale, hold a wash of each colour over the
 * ground: a faint cell of Spot Exposures, which no candle or label is.
 */
async function washes(page: Page, box: { x: number; y: number; width: number; height: number }, colors: string[]): Promise<number[]> {
  const shot = await page.screenshot({ clip: box });
  return page.evaluate(
    async ({ data, colors }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
      const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const style = getComputedStyle(document.documentElement);
      const ground = hex(style.getPropertyValue('--bg').trim());
      return colors.map((name) => {
        const full = hex(style.getPropertyValue(name).trim());
        const mix = full.map((v, i) => v - ground[i]);
        const size = mix.reduce((sum, v) => sum + v * v, 0);
        let hits = 0;
        for (let y = 120; y < image.height - 40; y++) {
          for (let x = 0; x < image.width - 90; x++) {
            const at = (y * image.width + x) * 4;
            const off = ground.map((v, i) => pixels[at + i] - v);
            // The share of the colour that explains the pixel best, and what it leaves unexplained.
            const share = off.reduce((sum, v, i) => sum + v * mix[i], 0) / size;
            if (share > 0.08 && share < 0.75 && off.every((v, i) => Math.abs(v - share * mix[i]) < 4)) hits++;
          }
        }
        return hits;
      });
    },
    { data: shot.toString('base64'), colors },
  );
}

/** Spot Exposures behind the candles of the hourly BTC chart. */
async function spotExposures(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = page.locator('.legend-row', { hasText: 'Spot Exposures' });

  await ctx.step('the + of Spot Exposures draws its heat map behind the hourly BTC candles', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1h' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await panel.getByRole('button', { name: 'Add Spot Exposures' }).click();
    if (narrow) {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    }
    await row.waitFor();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Spot Exposures has a note');
    const [positive, negative] = await washes(page, (await page.locator('.chart-container').boundingBox())!, ['--green', '--red']);
    if (positive < 1000 || negative < 1000) throw new Error(`the pane holds ${positive} positive and ${negative} negative pixels`);
  });
  await ctx.screenshot('spot-exposures');
  await row.hover();
  await page.getByRole('button', { name: 'Spot Exposures - Remove' }).click();
  await row.waitFor({ state: 'detached' });
  await page.unroute('**/api/options?*');
}

/** IV Term Structure and IV Smile, each added from the Volatility tab to the daily BTC chart, and the smile's 2nd expiry. */
async function volatilityStudies(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const row = (name: string) => page.locator('.legend-row', { hasText: name });
  const closeSheet = async () => {
    if (!narrow) return;
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
  };
  const add = async (name: string) => {
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.getByRole('tab', { name: 'Volatility' }).click();
    await panel.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await closeSheet();
    await row(name).waitFor();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    if ((await row(name).locator('.legend-row-note').count()) > 0) throw new Error(`${name} has a note`);
  };
  const remove = async (name: string) => {
    await row(name).hover();
    await page.getByRole('button', { name: new RegExp(`^${name}( .*)? - Remove$`) }).click();
    await row(name).waitFor({ state: 'detached' });
  };
  const reads = async () => {
    const texts = await paintedTexts(page, (await page.locator('.chart-container').boundingBox())!);
    if (texts.some((t) => /NaN|undefined/.test(t))) throw new Error(`the chart reads ${texts.join(' | ')}`);
    return texts;
  };
  /** The dates of the expiries ahead, as the chart writes them. */
  const expiryDays = () =>
    page.evaluate(() =>
      fetch('/api/options?currency=BTC')
        .then((r) => r.json())
        .then((s: { expiries: number[]; asOf: number }) => s.expiries.filter((e) => e > s.asOf).map((e) => new Date(e).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }))),
    );

  await ctx.step('the + of IV Term Structure draws the three expiries in a corner of the BTC chart', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await pricedLikeTheChart(page);
    await open(ctx, { sidePanel: 'options', timeframe: '1d' });
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.locator('.options-move-value', { hasText: '±' }).waitFor();
    await add('IV Term Structure');
    const texts = await reads();
    const days = await expiryDays();
    const absent = ['IV Term Structure', ...days].filter((text) => !texts.includes(text));
    if (days.length !== 3 || absent.length > 0) throw new Error(`the chart reads ${texts.join(' | ')}`);
  });
  await ctx.screenshot('iv-term-structure');
  await remove('IV Term Structure');

  const forward = async (day: string) => {
    const labels = (await reads()).filter((t) => t.startsWith('Fwd '));
    if (labels.length !== 1 || !labels[0].endsWith(` · ${day}`)) throw new Error(`the forward reads ${labels.join(' | ')}, not of ${day}`);
  };
  await ctx.step('the + of IV Smile draws the nearest expiry’s curve and forward against the price axis', async () => {
    await add('IV Smile');
    // The fake chain's strikes reach 20% either side of spot: show more prices.
    for (let i = 0; i < 2; i++) await squeezePriceScale(page);
    await forward((await expiryDays())[0]);
  });
  await ctx.screenshot('iv-smile');

  await ctx.step('its Expiry setting picks the 2nd expiry', async () => {
    await row('IV Smile').hover();
    await page.getByRole('button', { name: 'IV Smile - Settings' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Expiry' }).click();
    await page.getByRole('listbox', { name: 'Expiry' }).getByRole('option', { name: '2nd expiry' }).click();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    await forward((await expiryDays())[1]);
  });
  await ctx.screenshot('iv-smile-second-expiry');

  await ctx.step('on a symbol without options both rows note it', async () => {
    await add('IV Term Structure');
    // Back to the automatic price scale, or the demo's candles would lie below the range squeezed for BTC.
    const box = (await page.locator('.chart-container').boundingBox())!;
    await page.mouse.dblclick(box.x + box.width - 30, box.y + box.height / 2);
    if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
    const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.getByLabel('Provider', { exact: true });
    await select.selectOption('demo');
    if (narrow) await page.keyboard.press('Escape');
    await ctx.waitForChart();
    for (const name of ['IV Term Structure', 'IV Smile']) await row(name).locator('.legend-row-note', { hasText: 'No options data for this symbol' }).waitFor();
  });
  await ctx.screenshot('iv-studies-unavailable');
  // The steps after start from a chart without them.
  await page.goto('about:blank');
  await ctx.settings.put('layout.v1', {});
  await page.unroute('**/api/options?*');
}

/** DVOL and IV Rank, each added from the Volatility tab to the hourly BTC chart, and their note on a symbol without options. */
async function dvolStudies(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const rank = page.locator('.legend-row', { hasText: 'IV Rank' });
  const dvol = page.locator('.pane-legend', { hasText: 'DVOL' });
  const add = async (name: string) => {
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.getByRole('tab', { name: 'Volatility' }).click();
    await panel.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    if (!narrow) return;
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
  };
  const settle = async () => {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
  };

  await ctx.step('the + of DVOL and IV Rank draw the index in its pane and the gauge in the corner', async () => {
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await open(ctx, { sidePanel: 'options' });
    await add('DVOL');
    await dvol.waitFor();
    await add('IV Rank');
    await rank.waitFor();
    await settle();
    const box = (await page.locator('.chart-container').boundingBox())!;
    const texts = await paintedTexts(page, box);
    const absent = ['IV Rank', '1Y low', '1Y high'].filter((text) => !texts.includes(text));
    if (absent.length > 0 || !texts.some((t) => /^\d{1,3}%$/.test(t))) throw new Error(`the chart reads ${texts.join(' | ')}`);
    // The crosshair on a bar: the pane's legend reads its value.
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.82);
    await dvol.locator('.pane-legend-entry b', { hasText: /^\d+\.\d+$/ }).waitFor();
    await page.waitForTimeout(400);
    if ((await dvol.locator('.pane-legend-note').count()) + (await rank.locator('.legend-row-note').count()) > 0) throw new Error('DVOL or IV Rank has a note');
  });
  await ctx.screenshot('dvol-iv-rank');

  await ctx.step('on a symbol without options both note it', async () => {
    await settle();
    if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
    const select = narrow ? page.getByRole('dialog', { name: 'More' }).locator('select').first() : page.getByLabel('Provider', { exact: true });
    await select.selectOption('demo');
    if (narrow) await page.keyboard.press('Escape');
    await ctx.waitForChart();
    await rank.locator('.legend-row-note', { hasText: 'No options data for this symbol' }).waitFor();
    await dvol.locator('.pane-legend-note', { hasText: 'No options data for this symbol' }).waitFor();
    await settle();
  });
  await ctx.screenshot('dvol-iv-rank-unavailable');
  // The steps after start from a chart without them.
  await page.goto('about:blank');
  await ctx.settings.put('layout.v1', {});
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

/** The Flow tab's views, Single leg, a row's jump to the chain and the tab still to come, the panel already open. */
async function flowTab(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const flow = panel.locator('.options-flow');
  const rows = flow.locator('.options-flow-row');
  const shot = async (name: string, where: string) => {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    await fits(page, where);
    // The list is below the figures: show it whole where the window allows.
    await rows.last().scrollIntoViewIfNeeded();
    await ctx.screenshot(name);
  };
  const view = async (name: string) => {
    await flow.getByRole('tab', { name }).click();
    await flow.getByRole('tab', { name, selected: true }).waitFor();
    await rows.first().waitFor();
  };

  await ctx.step('the Flow tab, on Volume', async () => {
    await panel.getByRole('tab', { name: 'Flow', exact: true }).click();
    await rows.first().waitFor();
    await flow.locator('.options-flow-legend').waitFor();
    if ((await rows.count()) !== 5) throw new Error(`Volume has ${await rows.count()} rows`);
  });
  await shot(narrow ? 'flow-sheet' : 'flow-still', 'Flow, Volume');
  for (const name of ['Premium', 'OI', 'Unusual', 'Sweeps']) {
    await ctx.step(`Top contracts by ${name}`, () => view(name));
    await shot(`flow-${name.toLowerCase()}`, `Flow, ${name}`);
  }
  await ctx.step('Single leg on', async () => {
    await view('Volume');
    await flow.getByRole('button', { name: 'Single leg', pressed: false }).click();
    await flow.getByRole('button', { name: 'Single leg', pressed: true }).waitFor();
  });
  await shot('flow-single-leg', 'Flow, Single leg');

  await ctx.step('a row opens its expiry in the Chain tab, and Flow keeps the choice', async () => {
    // A row of an expiry other than the nearest, which the chain shows by itself.
    const dates = await flow.locator('.options-flow-expiry').allTextContents();
    const nearest = await page.evaluate(() => fetch('/api/options?currency=BTC').then((r) => r.json()).then((s: { expiries: number[] }) => new Date(s.expiries.find((e) => e > Date.now())!).getUTCDate()));
    const day = (date: string) => Number(/\w+ (\d+)/.exec(date)![1]);
    const i = Math.max(0, dates.findIndex((d) => day(d) !== nearest));
    await rows.nth(i).click();
    await panel.getByRole('tab', { name: 'Chain', selected: true }).waitFor();
    const focused = await page.evaluate(() => document.activeElement?.id);
    if (focused !== 'options-tab-Chain') throw new Error(`focus is on "${focused}"`);
    const picked = await panel.locator('.options-chain-expiry[aria-pressed="true"] strong').innerText();
    if (Number(picked.split(' ').at(-1)) !== day(dates[i])) throw new Error(`the chain shows ${picked}, the row was ${dates[i]}`);
  });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await ctx.screenshot('flow-chain');

  await ctx.step('back on Flow, then the Volatility tab lists its studies and the show button', async () => {
    await panel.getByRole('tab', { name: 'Flow', exact: true }).click();
    await flow.getByRole('button', { name: 'Single leg', pressed: true }).waitFor();
    await panel.getByRole('tab', { name: 'Volatility' }).click();
    await panel.getByText('Is volatility cheap or expensive?').waitFor();
  });
  await volatility(ctx);
}

/** The Volatility tab's list, from its top and from its end, then "Show volatility on chart". */
async function volatility(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const panel = page.locator('.options-panel');
  const studies = panel.locator('.options-study');
  if ((await studies.count()) !== 7) throw new Error(`the Volatility tab lists ${await studies.count()} studies`);
  const addable = await panel.locator('.options-add:enabled').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('title')));
  if (addable.join() !== 'Add IV Term Structure to the chart,Add Risk Reversal Skew to the chart,Add Implied Volatility to the chart,Add DVOL to the chart,Add IV Smile to the chart,Add Volatility Surface to the chart,Add IV Rank to the chart') throw new Error(`the Volatility tab can add ${addable.join()}`);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await fits(page, 'Volatility tab');
  await panel.getByRole('tab', { name: 'Volatility' }).scrollIntoViewIfNeeded();
  await ctx.screenshot('volatility');
  await studies.last().scrollIntoViewIfNeeded();
  await ctx.screenshot('volatility-end');
  await volatilityOnChart(ctx);
}

/** "Show volatility on chart" adds Implied Volatility, over a seeded fortnight, and IV Rank; both are removed again. */
async function volatilityOnChart(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const iv = page.locator('.pane-legend', { hasText: 'Implied Volatility' });
  const rank = page.locator('.legend-row', { hasText: 'IV Rank' });

  await ctx.step('“Show volatility on chart” puts Implied Volatility and IV Rank on the BTC chart', async () => {
    await seededHistory(page, true, false, 14 * 86_400);
    await panel.locator('.options-show').scrollIntoViewIfNeeded();
    const before = await studyCount(page);
    await panel.getByRole('button', { name: 'Show volatility on chart', pressed: false }).click();
    await panel.getByRole('button', { name: 'Volatility on chart', pressed: true }).waitFor();
    await iv.waitFor();
    await rank.waitFor();
    const after = await studyCount(page);
    if (after !== before + 2) throw new Error(`Indicators counts ${after} studies after ${before}`);
    await page.mouse.move(0, 0);
    // The pane reads its last value once the recordings have arrived.
    await iv.locator('.pane-legend-entry b', { hasText: /^\d+\.\d\d$/ }).waitFor();
    await page.waitForTimeout(600);
    if ((await iv.locator('.pane-legend-note').count()) + (await rank.locator('.legend-row-note').count()) > 0) throw new Error('Implied Volatility or IV Rank has a note');
  });
  await ctx.screenshot('volatility-shown');

  // The steps after start from the chart as it was.
  if (narrow) {
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
  }
  for (const [legend, name] of [[iv, 'Implied Volatility'], [rank, 'IV Rank']] as const) {
    await legend.hover();
    await page.getByRole('button', { name: new RegExp(`^${name}.* - Remove$`) }).click();
    await legend.waitFor({ state: 'detached' });
  }
  await page.unroute('**/api/options/history?*');
  if (narrow) await showSideSection(page, 'Options', true);
}

/**
 * "Show flow on chart" on the Flow tab: the one-time hint, Flow by Strike beside the price scale and Net Flow in its pane,
 * the Move to menu, the profile on the left, no second hint, and the note while no trades have arrived.
 */
async function flowOnChart(ctx: ScenarioContext): Promise<void> {
  const { page } = ctx;
  const narrow = ctx.viewport === 'narrow';
  const panel = page.locator('.options-panel');
  const hint = page.locator('.flow-hint');
  const row = page.locator('.legend-row', { hasText: 'Flow by Strike' });
  const pane = page.locator('.pane-legend', { hasText: 'Net Flow' });
  const settle = async () => {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
  };
  const flowPanel = async () => {
    if (narrow) await showSideSection(page, 'Options', true);
    await panel.getByRole('tab', { name: 'Flow', exact: true }).click();
    await panel.locator('.options-flow-row').first().waitFor();
  };
  const closeSheet = async () => {
    if (!narrow) return;
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
  };
  // The same palette and width as the 14:54 still; a fresh chart with the hint never closed.
  const start = async () => {
    // Leave the page before seeding: what it still has to save would overwrite the seed.
    await page.goto('about:blank');
    await ctx.settings.put('layout.v1', {});
    await ctx.settings.put('hints.flowBySide.v1', false);
    await open(ctx, narrow ? { sidePanel: 'options' } : { sidePanel: 'options', sidebarWidth: 478, palette: 'volt' });
  };

  await ctx.step('the Flow tab offers to show the flow on the chart', async () => {
    await start();
    await flowPanel();
    const caption = await panel.locator('.options-flow-show .options-caption').innerText();
    if (caption !== 'Flow by Strike and Net Flow · 2 studies') throw new Error(`the caption reads ${caption}`);
    await settle();
    await fits(page, 'Flow tab');
  });
  await ctx.screenshot('flow-show');

  await ctx.step('“Show flow on chart” adds both studies, and the chart shows the hint', async () => {
    await panel.getByRole('button', { name: 'Show flow on chart', pressed: false }).click();
    await panel.getByRole('button', { name: 'Flow on chart', pressed: true }).waitFor();
    await closeSheet();
    await row.waitFor();
    await pane.waitFor();
    await hint.waitFor();
    // Off the chart: a tap leaves the crosshair on a bar before the window, which has no Net Flow.
    await page.mouse.move(0, 0);
    await pane.locator('.pane-legend-entry b', { hasText: '$' }).waitFor();
    if ((await row.locator('.legend-row-note').count()) > 0) throw new Error('Flow by Strike has a note over traded contracts');
    await settle();
    if (!(await hint.isVisible())) throw new Error('the hint is gone');
  });
  await ctx.screenshot('flow-hint');

  await ctx.step('“Got it” closes the hint for good: both studies drawn', async () => {
    await hint.getByRole('button', { name: 'Got it' }).click();
    await hint.waitFor({ state: 'detached' });
    // The strikes reach past the bars' range: show more prices.
    await squeezePriceScale(page);
    await settle();
  });
  await ctx.screenshot('flow-studies');

  await ctx.step('the row’s menu offers Move to, the current side checked', async () => {
    await row.hover();
    await page.getByRole('button', { name: 'Flow by Strike - More' }).click();
    await page.getByRole('menuitemradio', { name: 'Move to right', checked: true }).waitFor();
    await page.getByRole('menuitemradio', { name: 'Move to left', checked: false }).waitFor();
  });
  await ctx.screenshot('flow-move-menu');

  await ctx.step('Move to left puts the profile on the left edge', async () => {
    await page.getByRole('menuitemradio', { name: 'Move to left' }).click();
    await settle();
  });
  await ctx.screenshot('flow-left');

  await ctx.step('the button reads Flow on chart; adding Flow by Strike again, after a reload, shows no hint', async () => {
    await row.hover();
    // The removal has to be saved before the reload, or the layout brings the study back.
    const saved = page.waitForResponse((r) => r.url().includes('/api/settings/layout') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Flow by Strike - Remove' }).click();
    await row.waitFor({ state: 'detached' });
    await saved;
    await open(ctx, narrow ? { sidePanel: 'options' } : { sidePanel: 'options', sidebarWidth: 478, palette: 'volt' });
    await flowPanel();
    await panel.getByRole('button', { name: 'Show flow on chart' }).click();
    await panel.getByRole('button', { name: 'Flow on chart', pressed: true }).waitFor();
    await settle();
  });
  await ctx.screenshot('flow-on-chart');
  await closeSheet();
  await row.waitFor();
  await page.waitForTimeout(300);
  if ((await hint.count()) > 0) throw new Error('the hint is shown a second time');

  await ctx.step('with no trades yet both studies say what they await', async () => {
    await page.goto('about:blank');
    await page.route('**/api/options?*', async (route) => {
      const answer = await route.fetch();
      const snapshot = (await answer.json()) as OptionsSnapshot;
      snapshot.flow = { ...snapshot.flow, contracts: [], minutes: [], strikeMinutes: [] };
      await route.fulfill({ response: answer, json: snapshot });
    });
    await open(ctx, narrow ? {} : { palette: 'volt' });
    await row.locator('.legend-row-note', { hasText: 'Options flow: awaiting Deribit trade data' }).waitFor();
    await pane.locator('.pane-legend-note', { hasText: 'Options flow: awaiting Deribit trade data' }).waitFor();
    await settle();
  });
  await ctx.screenshot('flow-awaiting');

  // The steps after start from a chart without them.
  await page.goto('about:blank');
  await ctx.settings.put('layout.v1', {});
}

export const options: Scenario = {
  name: 'options',
  description:
    'The Options side panel on a BTC chart, fed by the fake Deribit: the toolbar opener, the header figures and Levels tab at the default width and at the width of the 14:20 still, each of the four modes, the Flow tab (arrow keys, a repaint on a new color theme, every Top contracts view, Single leg, a row’s jump to the Chain tab, the Volatility tab’s list of studies and its end, Show volatility on chart, and at the width of the 14:57 still), Show flow on chart (the one-time hint, Flow by Strike and Net Flow, the Move to menu, the profile on the left, the awaiting-trades note), the Chain tab at the width of the 17:50 still with puts alone, its settings menu, Full chain and Flow Tape, the end of the Levels list, GEX Curve on the chart, Greek Exposure with each of its four greeks, Options Dashboard with its nine tiles beside the panel and in the top right corner, Options Odds Cloud on the daily chart, Strike Matrix on the daily chart and zoomed out in price, Strike Lanes on the hourly chart, split and merged, IV Term Structure and IV Smile added from the Volatility tab with the smile’s 2nd expiry and their note on a symbol without options, DVOL in its pane and IV Rank’s gauge on the hourly chart with their note on a symbol without options, Options Heatmap over a seeded history with its Style rows and empty note, Exposure History in its own pane with the heatmap and with nothing recorded, Implied Volatility and Risk Reversal Skew added from the Volatility tab to the daily chart over seeded days, with their Style rows and empty notes, GEX Profile and Expected Move on the chart with their settings and legend note, the empty state on the demo symbol, a server error with Retry, and the narrow-screen sheet',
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
      const caption = await panel.locator('.options-caption').innerText();
      if (caption !== 'GEX Profile and Expected Move · 2 studies') throw new Error(`the caption reads ${caption}`);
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
      await pricedLikeTheChart(page);
      await open(ctx, { sidePanel: 'options' });
      await show();
      await flowTab(ctx);
      await flowOnChart(ctx);
      await page.unroute('**/api/options?*');
      await dashboard(ctx);
      await oddsCloud(ctx);
      await spotExposures(ctx);
      await strikeBreakdown(ctx);
      await strikeMatrix(ctx);
      await volatilitySurface(ctx);
      await strikeLanes(ctx);
      await volatilityStudies(ctx);
      await dvolStudies(ctx);
      await heatmap(ctx);
      await exposureHistory(ctx);
      await volatilityHistory(ctx);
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

    await ctx.step('the Volatility tab at the width of the 14:57 still', async () => {
      await open(ctx, { sidePanel: 'options', sidebarWidth: 478, palette: 'volt' });
      await figures.waitFor();
      await panel.getByRole('tab', { name: 'Volatility' }).click();
      await panel.getByText('Is volatility cheap or expensive?').waitFor();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      await fits(page, 'Volatility tab, 478px');
    });
    await ctx.screenshot('volatility-still');
    await open(ctx, { sidePanel: 'options', sidebarWidth: 478 });
    await figures.waitFor();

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

    await pricedLikeTheChart(page);
    const legend = panel.locator('.options-flow-bar > span').first();
    await ctx.step('the arrow keys move to the next tab', async () => {
      await open(ctx, { sidePanel: 'options' });
      await panel.getByRole('tab', { name: 'Levels' }).focus();
      await page.keyboard.press('ArrowRight');
      await legend.waitFor();
      await settle();
      await fits(page, 'Flow tab');
    });
    await ctx.screenshot('flow');

    await ctx.step('a new color theme repaints the bar', async () => {
      const colour = () => legend.evaluate((e) => getComputedStyle(e).backgroundColor);
      const before = await colour();
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const menu = page.getByRole('dialog', { name: 'Menu' });
      await menu.getByRole('button', { name: /^Color Theme/ }).click();
      await page.locator('.profile-submenu').getByRole('menuitemradio', { name: 'Seoul', exact: true }).click();
      await menu.waitFor({ state: 'detached' });
      const after = await colour();
      if (after === before) throw new Error(`the bar is still ${before}`);
    });

    await ctx.step('the Flow tab at the width of the 14:48 still', async () => {
      await page.setViewportSize({ width: 1600, height: 900 });
      // The still's palette, in which a down value stands apart from the text.
      await open(ctx, { sidePanel: 'options', sidebarWidth: 478, palette: 'volt' });
      await figures.waitFor();
    });
    await flowTab(ctx);
    await flowOnChart(ctx);
    await page.unroute('**/api/options?*');
    await page.setViewportSize(VIEWPORTS.desktop);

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
      const before = await studyCount(page);
      await panel.getByRole('button', { name: 'Show levels on chart' }).click();
      await panel.getByRole('button', { name: 'Levels on chart', pressed: true }).waitFor();
      for (const name of ['GEX Profile', 'Expected Move']) await page.locator('.legend-row', { hasText: name }).waitFor();
      const after = await studyCount(page);
      if (after !== before + 2) throw new Error(`Indicators counts ${after} studies after ${before}`);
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

    await page.setViewportSize(VIEWPORTS.desktop);
    await dashboard(ctx);
    await oddsCloud(ctx);
    await spotExposures(ctx);
    await strikeBreakdown(ctx);
    await strikeMatrix(ctx);
    await volatilitySurface(ctx);
    await strikeLanes(ctx);
    await volatilityStudies(ctx);
    await dvolStudies(ctx);
    await heatmap(ctx);
    await exposureHistory(ctx);
    await volatilityHistory(ctx);
  },
};
