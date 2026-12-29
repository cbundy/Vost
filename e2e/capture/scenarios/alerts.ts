import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

export const alerts: Scenario = {
  name: 'alerts',
  description:
    'Price alerts against the real server and the fake feed: the Alerts panel on Demo (needs a server provider), empty on Binance with its suggestion, the add menu, the settings gear, a created, paused, resumed and edited alert, the popup and the inbox line when the fake feed crosses it, the History row with Telegram sent, a reload that does not announce it again, the suggestion, search and delete all, the chart right-click menu and the prefilled create view',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page } = ctx;
    const narrow = ctx.viewport === 'narrow';
    const checks: string[] = [];
    const panel = page.locator('#sidebar .alerts-panel');
    // The drawer and the panel's header have a section button of the same name.
    const alertsButton = page.locator('.topbar-pinned button[aria-label="Alerts"]');
    const rows = panel.getByTestId('alert-row');
    const legend = page.locator('.chart-legend .legend-title', { hasText: 'Binance · BINANCE:BTCUSDT' });
    const drawer = page.getByRole('dialog', { name: 'Sidebar' });

    const telegramCalls = () => ctx.upstream.requests.filter((r) => r.host === 'api.telegram.org' && r.path.endsWith('/sendMessage'));
    let telegramBefore = 0;

    const check = (name: string, got: string, want: string) => {
      checks.push(`${name}: ${got}`);
      if (got !== want) throw new Error(`${name}: expected ${want}, got ${got}`);
    };
    const footer = async (name: string, want: string) => {
      const counts = panel.getByTestId('alerts-footer');
      // innerText puts the spans of a flex row on lines of their own.
      await page.waitForFunction((w) => document.querySelector<HTMLElement>('.alerts-footer')?.innerText.replace(/\s+/g, ' ') === w, want).catch(() => undefined);
      check(name, (await counts.innerText()).replace(/\s+/g, ' '), want);
    };
    const open = async () => {
      await alertsButton.click();
      await panel.waitFor();
    };
    /** Closes the drawer on a narrow screen and the panel on desktop. */
    const close = async () => {
      if (narrow) await page.keyboard.press('Escape');
      else await page.getByRole('button', { name: 'Close sidebar' }).click();
      await panel.waitFor({ state: 'detached' });
    };
    const barOpen = async () => {
      const text = await page.locator('.chart-legend .legend-ohlc').innerText();
      const value = Number(/O\s*([\d,]+\.?\d*)/.exec(text)?.[1]?.replace(/,/g, ''));
      if (!Number.isFinite(value)) throw new Error(`no open price in the legend: ${text}`);
      return value;
    };
    const deleteAllAlerts = () =>
      page.evaluate(async () => {
        const list = (await (await fetch('/api/alerts')).json()) as { alerts: Array<{ id: string }> };
        for (const a of list.alerts) await fetch(`/api/alerts/${encodeURIComponent(a.id)}`, { method: 'DELETE', headers: { 'content-type': 'application/json' } });
      });

    await ctx.step('Demo provider: the panel needs a server provider', async () => {
      await page.goto('/');
      await ctx.waitForChart();
      // The server keeps its alerts between viewports: start from none.
      await deleteAllAlerts();
      telegramBefore = telegramCalls().length;
      // The last viewport's alert was announced as the page loaded, and its popup covers the buttons.
      await page.reload();
      await ctx.waitForChart();
      // The last viewport may have left the desktop panel open on this section.
      if (!(await panel.count())) await open();
      await panel.getByTestId('alerts-client-only').waitFor();
      if ((await panel.getByTestId('alert-suggestion').count()) !== 0) throw new Error('a suggestion is shown for Demo');
      await panel.getByRole('button', { name: 'Alert me when...' }).click();
      await panel.getByTestId('alerts-client-only').waitFor();
      if ((await panel.getByRole('button', { name: 'Add alert', exact: true }).count()) !== 0) throw new Error('the create form is shown for Demo');
    });
    await ctx.screenshot('demo');

    await ctx.step('open Binance BTCUSDT and the empty panel', async () => {
      await ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1m', sidePanelCollapsed: true });
      await page.goto('/');
      await legend.waitFor();
      await page.waitForTimeout(500);
      await open();
      await panel.getByText('No active alerts.').waitFor();
      await panel.getByTestId('alert-suggestion').waitFor();
      checks.push(`suggestion: ${(await panel.getByTestId('alert-suggestion').innerText()).replace(/\s+/g, ' ')}`);
      await footer('empty footer', 'Active 0 Paused 0 Total 0');
    });
    await ctx.screenshot('empty');

    await ctx.step('the add menu: Price for the chart, its indicators greyed', async () => {
      await showSideSection(page, 'Indicators', narrow);
      await page.locator('#add-indicator-select').selectOption('vwap');
      await showSideSection(page, 'Alerts', narrow);
      await panel.getByRole('button', { name: 'Add alert on' }).click();
      const menu = page.getByRole('dialog', { name: 'Add alert on' });
      await menu.getByRole('button', { name: /^Price/ }).waitFor();
      const vwap = menu.getByRole('button', { name: /VWAP/ }).first();
      if (!(await vwap.isDisabled())) throw new Error('the indicator is not greyed');
      await vwap.getByText('There is no alert for that yet').waitFor();
    });
    await ctx.screenshot('add-menu');

    await ctx.step('Escape closes the menu alone, then Price opens the create view', async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Add alert on' }).waitFor({ state: 'detached' });
      await panel.getByRole('button', { name: 'Add alert on' }).click();
      await page.getByRole('dialog', { name: 'Add alert on' }).getByRole('button', { name: /^Price/ }).click();
      await panel.getByLabel('Level').waitFor();
      check('focus in the create view from the menu', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), 'Level');
      await panel.getByRole('button', { name: 'Back' }).click();
    });

    await ctx.step('the settings gear: Telegram and the Sound switch', async () => {
      await panel.getByRole('button', { name: 'Alert settings' }).click();
      const gear = page.getByRole('dialog', { name: 'Alert settings' });
      await gear.getByText('Telegram is on').waitFor();
      await gear.getByRole('button', { name: 'Send test message' }).click();
      await gear.getByText('Test message sent').waitFor();
      if (!(await gear.getByRole('checkbox', { name: 'Sound' }).isChecked())) throw new Error('Sound is off by default');
    });
    await ctx.screenshot('gear');

    let openPrice = 0;
    await ctx.step('create an alert through "Alert me when..."', async () => {
      await page.keyboard.press('Escape');
      await panel.getByRole('button', { name: 'Alert me when...' }).click();
      check('focus in the create view', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), 'Level');
      openPrice = await barOpen();
      // Out of the feed's reach, so pause and resume are not raced by a firing.
      await panel.getByLabel('Level').fill((openPrice * 1.5).toFixed(2));
      await panel.getByLabel('Note').fill('capture run {{symbol}} at {{close}}');
      await panel.getByRole('button', { name: 'Add alert', exact: true }).click();
      await rows.waitFor();
      await page.getByTestId('alerts-badge').waitFor();
      await footer('footer after create', 'Active 1 Paused 0 Total 1');
    });
    await ctx.screenshot('created');

    await ctx.step('pause, then resume', async () => {
      await rows.getByRole('button', { name: 'Pause' }).click();
      await rows.getByText('Paused', { exact: true }).waitFor();
      await footer('footer paused', 'Active 0 Paused 1 Total 1');
      await ctx.screenshot('paused');
      await rows.getByRole('button', { name: 'Resume' }).click();
      await rows.getByText('Active', { exact: true }).waitFor();
      await footer('footer resumed', 'Active 1 Paused 0 Total 1');
    });

    await ctx.step('edit its level to just above the open of the forming 1m bar', async () => {
      // The server watches the 1m price; the fake close swings about 0.4% around that bar's open: 0.1% above it is crossed within a few seconds.
      const level = ((await barOpen()) * 1.001).toFixed(2);
      checks.push(`bar open ${openPrice}, alert level ${level}`);
      await rows.getByRole('button', { name: 'Edit' }).click();
      await rows.getByLabel('Level').fill(level);
      await rows.getByRole('button', { name: 'Save' }).click();
      await rows.getByLabel('Level').waitFor({ state: 'detached' });
      await close();
    });

    await ctx.step('wait for the fake feed to cross it: popup and inbox line', async () => {
      await page.locator('.alert-popup[role="alert"]').first().waitFor({ timeout: 30_000 });
      const popup = await page.locator('.alert-popup-text').first().innerText();
      checks.push(`popup text: ${popup}`);
      if (!/capture run BTCUSDT at [\d.]+/.test(popup)) throw new Error(`the note's placeholders are not filled: ${popup}`);
      if ((await page.locator('.alert-popup').count()) !== 1) throw new Error('more than one popup for one firing');
    });
    await ctx.screenshot('popup');

    await ctx.step('the inbox line', async () => {
      await page.getByRole('button', { name: 'Inbox', exact: true }).click();
      const line = page.locator('.inbox-item.warning', { hasText: 'BTCUSDT crossed up' });
      await line.waitFor();
      if ((await page.locator('.inbox-item').count()) !== 1) throw new Error('more than one inbox line for one firing');
      checks.push(`inbox: ${await line.innerText().then((t) => t.replace(/\s+/g, ' '))}`);
    });
    await ctx.screenshot('inbox');

    await ctx.step('Open alerts from the popup: the History row with Telegram sent', async () => {
      await page.keyboard.press('Escape');
      await page.locator('.alert-popup').getByRole('button', { name: 'Open alerts' }).click();
      await panel.getByText('Telegram: sent').waitFor();
      await rows.getByText('Fired 1 time').waitFor();
      check('tab after Open alerts', await panel.locator('.alerts-tabs [aria-pressed="true"]').innerText(), 'History');
      if ((await page.locator('.alert-popup').count()) !== 0) throw new Error('the popup stayed after Open alerts');
      await footer('footer after firing', 'Active 0 Paused 0 Total 1');
    });
    await ctx.screenshot('history');

    if (narrow) {
      await ctx.step('closing the drawer gives the focus back to the Alerts button', async () => {
        await page.keyboard.press('Escape');
        await drawer.waitFor({ state: 'detached' });
        check('focus after the drawer', await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.getAttribute('aria-label')}`), 'BUTTON Alerts');
      });
    }

    await ctx.step('record the Telegram messages the fake service received', async () => {
      const sent = telegramCalls().slice(telegramBefore);
      if (sent.length < 2) throw new Error(`expected a firing message and a test message, saw ${sent.length}`);
      await ctx.writeText('telegram', sent.map((r) => `${r.method} ${r.path.replace(/\/bot[^/]+\//, '/bot<token>/')}\n${r.body ?? ''}`).join('\n\n') + '\n');
    });

    await ctx.step('reload with the alert already fired: not announced again', async () => {
      await page.reload();
      await legend.waitFor();
      if (!(await panel.count())) await open();
      await panel.getByRole('button', { name: 'History' }).click();
      await panel.getByText('Telegram: sent').waitFor();
      await close();
      await page.waitForTimeout(1500);
      const popups = await page.locator('.alert-popup').count();
      await page.getByRole('button', { name: 'Inbox', exact: true }).click();
      const lines = await page.locator('.inbox-item').count();
      checks.push(`after reload: popups=${popups} inbox lines=${lines}`);
      if (popups !== 0 || lines !== 0) throw new Error(`announced again after reload (popups ${popups}, inbox lines ${lines})`);
      await page.keyboard.press('Escape');
    });

    await ctx.step('add the suggested alert', async () => {
      await open();
      await panel.getByRole('button', { name: 'Active', exact: true }).click();
      await panel.getByRole('button', { name: /^Add alert: Price crosses/ }).click();
      await footer('footer after the suggestion', 'Active 1 Paused 0 Total 2');
      const summary = await rows.locator('.alerts-summary').innerText();
      const title = await panel.locator('.alerts-suggestion-text b').innerText();
      check('suggested row', summary, title);
    });
    await ctx.screenshot('suggested');

    await ctx.step('search filters the rows', async () => {
      await page.evaluate(async () => {
        await fetch('/api/alerts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'binance', symbol: 'ETHUSDT', condition: 'crossing', level: 1_000_000, note: 'far away' }),
        });
      });
      await footer('footer with a second active alert', 'Active 2 Paused 0 Total 3');
      await panel.getByLabel('Search alerts').fill('eth');
      check('rows matching "eth"', String(await rows.count()), '1');
      await footer('footer while searching', 'Active 2 Paused 0 Total 3');
    });
    await ctx.screenshot('search');

    await ctx.step('delete all of the Active tab, after a confirm', async () => {
      await panel.getByLabel('Search alerts').fill('');
      await panel.getByRole('button', { name: 'Delete all alerts' }).click();
      const confirm = page.getByRole('dialog', { name: 'Delete all alerts' });
      await confirm.getByText('Delete all 2 alerts on the Active tab?').waitFor();
      await page.keyboard.press('Escape');
      await confirm.waitFor({ state: 'detached' });
      check('rows after Escape', String(await rows.count()), '2');
      await panel.getByRole('button', { name: 'Delete all alerts' }).click();
      await confirm.waitFor();
      await ctx.screenshot('delete-all');
      await confirm.getByRole('button', { name: 'Delete all' }).click();
      await panel.getByText('No active alerts.').waitFor();
      await footer('footer after delete all', 'Active 0 Paused 0 Total 1');
      await close();
    });

    await ctx.step('right-click the chart: Add alert at <price>', async () => {
      const box = await page.locator('.chart-container canvas').first().boundingBox();
      if (!box) throw new Error('no chart canvas');
      await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4, { button: 'right' });
      await page.getByRole('menuitem', { name: /^Add alert at / }).waitFor();
    });
    await ctx.screenshot('menu');

    await ctx.step('choose it: the create view opens with the level filled', async () => {
      const label = await page.getByRole('menuitem', { name: /^Add alert at / }).innerText();
      const price = label.replace('Add alert at ', '');
      await page.getByRole('menuitem', { name: /^Add alert at / }).click();
      await panel.waitFor();
      const level = await panel.getByLabel('Level').inputValue();
      checks.push(`menu: "${label}", prefilled level ${level}`);
      if (Number(level) !== Number(price)) throw new Error(`level ${level} is not the menu price ${price}`);
      check('prefilled symbol', await panel.getByLabel('Symbol').inputValue(), 'BTCUSDT');
      check('prefilled provider', await panel.getByLabel('Provider').inputValue(), 'binance');
    });
    await ctx.screenshot('prefilled');
    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
