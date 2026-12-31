import { readFileSync } from 'node:fs';
import type { Scenario } from '../scenario.ts';
import { addIndicatorFromBrowser } from '../indicator-browser.ts';
import { showSideSection } from '../side-panel.ts';
import { addToChart, setPineSource } from '../pine-editor.ts';

const inputsScript = readFileSync(new URL('../../../client/src/lib/pine/fixtures/inputs.pine', import.meta.url), 'utf8');

export const pinePane: Scenario = {
  name: 'pine-pane',
  description: 'Pine editor pane beside the chart (a dialog when narrow): add through the side panel, edit as an unapplied draft, Add to chart, error, close then Edit, top bar toggle, keyboard resize, empty state',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const pane = page.getByRole(narrow ? 'dialog' : 'region', { name: 'Pine editor' });
    const toggle = page.getByRole('button', { name: 'Pine Editor', exact: true });
    const openSidebar = async () => {
      await showSideSection(page, 'Indicators', narrow);
    };

    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();
    await ctx.step('add a Pine indicator', async () => {
      await addIndicatorFromBrowser(page, 'pine', narrow);
      await pane.waitFor();
      await page.locator('.pine-pane .pine-editor .cm-content').waitFor();
      if (narrow) await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    });
    await ctx.screenshot('editor');
    await ctx.step('the status line shows the cursor and the version', async () => {
      await page.locator('.pine-status').getByText(/^Ln \d+, Col \d+$/).waitFor();
      await page.locator('.pine-status').getByText(/^Pine v\d+$|^no version$/).waitFor();
      if ((await toggle.getAttribute('aria-pressed')) !== 'true') throw new Error('the Pine Editor button is not pressed');
    });
    const add = pane.getByRole('button', { name: 'Add to chart' });
    await ctx.step('typing leaves the chart alone: Add to chart is enabled and nothing runs', async () => {
      if (await add.isEnabled()) throw new Error('Add to chart is enabled before any edit');
      await page.locator('.pine-editor .cm-content').click();
      await page.keyboard.press('Control+End');
      await page.keyboard.insertText('// a draft\n');
      await page.waitForTimeout(600);
      if (!(await add.isEnabled())) throw new Error('Add to chart is disabled after an edit');
      if ((await pane.getByText('Running…').count()) > 0) throw new Error('typing started a run');
    });
    await ctx.screenshot('unapplied');
    await ctx.step('Add to chart applies the draft and disables the button', async () => {
      await addToChart(page);
      await add.waitFor();
      await page.waitForFunction(() => document.querySelector('.pine-entry-actions button')?.hasAttribute('disabled'));
    });
    await ctx.step('pasting is an edit like typing: the draft takes it and Add to chart applies it', async () => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.evaluate(() => navigator.clipboard.writeText('// pasted\n'));
      await page.locator('.pine-editor .cm-content').click();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Control+V');
      await page.locator('.pine-editor .cm-line', { hasText: '// pasted' }).waitFor();
      await page.waitForFunction(() => !document.querySelector('.pine-entry-actions button')?.hasAttribute('disabled'));
      await addToChart(page);
      await page.waitForFunction(() => document.querySelector('.pine-entry-actions button')?.hasAttribute('disabled'));
    });
    await ctx.step('type a syntax error', async () => {
      await page.locator('.pine-editor .cm-content').click();
      await page.keyboard.press('Control+End');
      await page.keyboard.type('\nplot(1 +');
      await addToChart(page);
      await page.locator('.pine-error').waitFor();
    });
    await ctx.screenshot('error');
    await ctx.step('close, then Edit reopens it', async () => {
      await page.getByRole('button', { name: 'Close Pine editor' }).click();
      await pane.waitFor({ state: 'detached' });
      await openSidebar();
      await page.getByRole('button', { name: /^Edit .* source$/ }).click();
      await pane.waitFor();
      if (narrow) await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
    });
    await ctx.screenshot('reopened');
    if (narrow) {
      await ctx.step('Escape closes the dialog and focus returns to the top bar button', async () => {
        await page.keyboard.press('Escape');
        await pane.waitFor({ state: 'detached' });
        const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
        if (focused !== 'Pine Editor') throw new Error(`focus is on "${focused}", not the Pine Editor button`);
      });
      await ctx.step('the top bar button opens it again', async () => {
        await toggle.click();
        await pane.waitFor();
      });
    } else {
      await ctx.step('the top bar button closes and opens it', async () => {
        await toggle.click();
        await pane.waitFor({ state: 'detached' });
        await toggle.click();
        await pane.waitFor();
      });
      await ctx.step('resize by keyboard', async () => {
        const width = async () => (await pane.boundingBox())!.width;
        const before = await width();
        await page.getByRole('separator', { name: 'Resize Pine editor' }).focus();
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        const grown = await width();
        if (grown <= before) throw new Error(`pane did not grow: ${before} then ${grown}`);
        await page.keyboard.press('Home');
        if ((await width()) >= grown) throw new Error('Home did not shrink the pane');
        await page.keyboard.press('End');
        const chart = (await page.locator('.chart-area').boundingBox())!.width;
        if (chart < 360 - 1) throw new Error(`chart is ${chart}px wide at the pane's maximum`);
      });
      await ctx.screenshot('resized');
    }
    await ctx.step('a script with alerts and logs lists its messages', async () => {
      const script = [
        '//@version=6',
        'indicator("Messages", overlay=true)',
        'fast = ta.sma(close, 3)',
        'slow = ta.sma(close, 8)',
        'up = ta.crossover(fast, slow)',
        'if up',
        '    alert("fast crossed above slow", alert.freq_once_per_bar_close)',
        '    log.info("cross at bar {0}", bar_index)',
        'if ta.crossunder(fast, slow)',
        '    log.warning("fast fell below slow")',
        'if bar_index == 30',
        '    log.error("bar 30 reached")',
        'alertcondition(up, "Cross up", "fast crossed slow")',
        'plot(fast)',
      ].join('\n');
      await setPineSource(page, script);
      await page.locator('.pine-messages').waitFor();
      await page.locator('.pine-messages').getByText('Alerts (').waitFor();
      await page.locator('.pine-messages').getByText('Alert conditions (').waitFor();
      await page.locator('.pine-messages').getByText('Logs (').waitFor();
    });
    await ctx.screenshot('messages');
    await ctx.step('a script with every input type shows a control for each, in its groups and rows', async () => {
      await setPineSource(page, inputsScript);
      const inputs = pane.locator('.pine-inputs');
      await inputs.waitFor();
      for (const heading of ['Bands', 'Style', 'Higher timeframe', 'Filters']) await inputs.getByRole('heading', { name: heading }).waitFor();
      await inputs.locator('input[type=color]').first().waitFor();
      await inputs.locator('input[type=range]').first().waitFor();
      await inputs.locator('input[type=datetime-local]').waitFor();
      await inputs.locator('textarea').waitFor();
      const help = inputs.getByRole('button', { name: 'Help: Length', exact: true });
      await help.click();
      await page.getByRole('dialog', { name: 'Length', exact: true }).getByText('Bars in the average').waitFor();
      await help.click();
      await inputs.getByLabel('Timeframe', { exact: true }).selectOption({ label: '1h' });
      await inputs.getByLabel('Source', { exact: true }).selectOption('hl2');
      const inline = await inputs.locator('.pine-input-row').filter({ hasText: 'Multiplier' }).locator('.pine-input').count();
      if (inline !== 2) throw new Error(`the inline row holds ${inline} inputs, not 2`);
      const chartSymbol = () => page.getByPlaceholder('Symbol…').first().inputValue();
      const before = await chartSymbol();
      await inputs.getByLabel('Symbol', { exact: true }).fill('ETHUSDT');
      if ((await chartSymbol()) !== before) throw new Error('the symbol input changed the chart symbol');
      await pane.getByText('Running…').waitFor({ state: 'detached' });
      await inputs.evaluate((el) => { el.scrollTop = 0; });
    });
    await ctx.screenshot('inputs');
    await ctx.step('scroll to the last inputs', async () => {
      await pane.locator('.pine-inputs').evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await pane.locator('.pine-inputs').locator('textarea').scrollIntoViewIfNeeded();
    });
    await ctx.screenshot('inputs-more');
    await ctx.step('remove the indicator', async () => {
      if (narrow) await page.keyboard.press('Escape');
      await openSidebar();
      await page.locator('#sidebar').getByTitle('Remove', { exact: true }).last().click();
      if (narrow) {
        await page.keyboard.press('Escape');
        await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
        await toggle.click();
      }
      await pane.locator('.pine-empty').waitFor();
    });
    await ctx.screenshot('empty');
  },
};
