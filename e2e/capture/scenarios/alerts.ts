import type { Scenario } from '../scenario.ts';
import { addIndicatorFromBrowser } from '../indicator-browser.ts';
import { pickTimeframe } from '../topbar.ts';
import { showSideSection } from '../side-panel.ts';

export const alerts: Scenario = {
  name: 'alerts',
  description:
    'Price alerts against the real server and the fake feed: the Alerts panel on Demo (needs a server provider), empty on Binance with its suggestion, the add menu, the settings gear, a created, paused, resumed and edited alert (the create and edit view), the popup and the inbox line when the fake feed crosses it, the History row with Telegram sent, a reload that does not announce it again, the suggestion, search and delete all, the chart right-click menu and the prefilled create view, then every option of the view with its menus, validation and keyboard, an alert with them all read back from the server, and its edit',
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

    const field = (name: string) => panel.getByRole('textbox', { name, exact: true });
    const combo = (name: string) => panel.getByRole('combobox', { name, exact: true });
    const list = (name: string) => page.getByRole('listbox', { name, exact: true });
    const option = (name: string, text: string) => list(name).getByRole('option').filter({ hasText: new RegExp(`^${text.replace(/[{}.]/g, '\\$&')}`) });
    const choose = async (name: string, text: string) => {
      await combo(name).click();
      await option(name, text).click();
    };
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '');
    const stored = () =>
      page.evaluate(async () => ((await (await fetch('/api/alerts')).json()) as { alerts: Array<Record<string, unknown>> }).alerts);
    /** Shows an element of the view's scrolling body at its top. */
    const scrollTo = (selector: string) => panel.locator(selector).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));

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
      if ((await panel.getByRole('button', { name: 'Create alert', exact: true }).count()) !== 0) throw new Error('the create form is shown for Demo');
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
      await addIndicatorFromBrowser(page, 'vwap', narrow);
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
      await field('Target price').waitFor();
      check('focus in the create view from the menu', await focused(), 'Target price');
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
      check('focus in the create view', await focused(), 'Target price');
      openPrice = await barOpen();
      // Out of the feed's reach, so pause and resume are not raced by a firing.
      await choose('Condition', 'Crosses above');
      await field('Target price').fill((openPrice * 1.5).toFixed(2));
      await panel.getByRole('button', { name: 'Notes (optional)' }).click();
      await choose('Message', 'Custom message');
      await field('Note').fill('capture run {{symbol}} at {{close}}');
      await panel.getByRole('button', { name: 'Create alert', exact: true }).click();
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
      await field('Target price').fill(level);
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      await rows.waitFor();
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
      const level = await field('Target price').inputValue();
      checks.push(`menu: "${label}", prefilled level ${level}`);
      const plain = (t: string) => Number(t.replace(/,/g, ''));
      if (plain(level) !== plain(price)) throw new Error(`level ${level} is not the menu price ${price}`);
      const market = (await panel.getByTestId('alert-market').innerText()).replace(/\s+/g, ' ');
      checks.push(`symbol card: ${market}`);
      if (!/BTCUSDT Binance - 1m CURRENT [\d,.]+/i.test(market)) throw new Error(`unexpected symbol card: ${market}`);
    });
    await ctx.screenshot('prefilled');

    await ctx.step('Escape closes the view that opened with the drawer, not the drawer', async () => {
      await page.keyboard.press('Escape');
      await panel.getByRole('button', { name: 'Alert me when...' }).waitFor();
      check('focus after Escape', (await focused()).trim(), 'Alert me when...');
    });

    await ctx.step('the create view: the chart market at its current price', async () => {
      await deleteAllAlerts();
      await panel.getByRole('button', { name: 'Alert me when...' }).click();
      await panel.getByTestId('alert-summary').waitFor();
    });
    await ctx.screenshot('create');

    await ctx.step('a second condition with its list open', async () => {
      await panel.getByRole('button', { name: 'Add condition' }).click();
      await scrollTo('.alert-create-and');
      await combo('Condition 2').click();
      await list('Condition 2').waitFor();
      check('kinds listed', String(await list('Condition 2').getByRole('option').count()), '11');
    });
    await ctx.screenshot('condition-list');

    await ctx.step('the keyboard in the list, then Escape closes it alone', async () => {
      await page.keyboard.press('End');
      check('End', (await page.evaluate(() => document.activeElement?.textContent ?? '')).replace('✓', ''), 'Moving downMoving');
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      check('chosen with the keyboard', (await combo('Condition 2').innerText()).split('\n')[0].trim(), 'Crosses below');
      await combo('Condition 2').press('Enter');
      await list('Condition 2').waitFor();
      await page.keyboard.press('Escape');
      await list('Condition 2').waitFor({ state: 'detached' });
      check('focus after closing the list', await focused(), 'Condition 2');
    });

    await ctx.step('a blank number: its message, and Create alert off', async () => {
      await choose('Condition 2', 'Less than');
      check('message above the button', await panel.getByTestId('alert-problem').innerText(), 'Enter a number.');
      if (!(await panel.getByRole('button', { name: 'Create alert', exact: true }).isDisabled())) throw new Error('Create alert is on for a blank number');
    });
    await ctx.screenshot('invalid');

    await ctx.step('Escape closes the view', async () => {
      await page.keyboard.press('Escape');
      await panel.getByRole('button', { name: 'Alert me when...' }).waitFor();
      check('focus after the view', (await focused()).trim(), 'Alert me when...');
      await panel.getByRole('button', { name: 'Alert me when...' }).click();
    });

    let target = 0;
    await ctx.step('the trigger menu', async () => {
      target = Number((await field('Target price').inputValue()).replace(/,/g, ''));
      await scrollTo('.alert-create-segmented');
      await combo('Trigger').click();
      await list('Trigger').waitFor();
    });
    await ctx.screenshot('trigger-menu');

    await ctx.step('the expiration menu', async () => {
      await option('Trigger', 'Once per bar').first().click();
      await combo('Expiration').click();
      await list('Expiration').waitFor();
      check('default expiry', (await list('Expiration').locator('[aria-selected="true"]').innerText()).replace(/[\s✓]+$/g, ''), '60 days');
    });
    await ctx.screenshot('expiration-menu');

    await ctx.step('On candle close with a webhook', async () => {
      await option('Expiration', '7 days').click();
      await panel.getByRole('button', { name: 'On candle close' }).click();
      await panel.getByText('Checks the finished candle only').waitFor();
      if (!(await panel.getByRole('switch', { name: 'Email' }).isDisabled())) throw new Error('Email can be switched on, but email alerts are not available');
      await panel.getByText('Email alerts are not available yet.').waitFor();
      await panel.getByRole('button', { name: 'Webhook' }).click();
      await panel.getByLabel('Webhook URL').fill('not an address');
      await panel.getByText('Enter an http or https address.').first().waitFor();
      await panel.getByLabel('Webhook URL').fill('https://example.com/vost-capture');
      await scrollTo('.alert-create-segmented');
    });
    await ctx.screenshot('webhook');

    await ctx.step('the sound picker on Classic and Anime', async () => {
      await panel.getByRole('button', { name: 'Sound', exact: true }).click();
      await page.getByRole('dialog', { name: 'Sounds' }).getByRole('button', { name: 'Classic' }).click();
    });
    await ctx.screenshot('sounds-classic');
    await ctx.step('choose an Anime sound', async () => {
      const sounds = page.getByRole('dialog', { name: 'Sounds' });
      await sounds.getByRole('button', { name: 'Anime' }).click();
      await sounds.locator('.sound-card').first().click();
    });
    await ctx.screenshot('sounds-anime');

    let soundName = '';
    await ctx.step('the Insert menu', async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Sounds' }).waitFor({ state: 'detached' });
      soundName = (await panel.getByRole('button', { name: 'Sound', exact: true }).innerText()).split('\n')[0].trim();
      await panel.getByRole('button', { name: 'Notes (optional)' }).click();
      await choose('Message', 'Custom message');
      await field('Note').scrollIntoViewIfNeeded();
      await combo('Insert').click();
      await list('Insert').waitFor();
    });
    await ctx.screenshot('insert-menu');

    await ctx.step('insert a variable at the cursor, then create with two conditions', async () => {
      await page.keyboard.press('Escape');
      await field('Note').fill('now  here');
      await field('Note').evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 4));
      await choose('Insert', '{{close}}');
      check('note after Insert', await field('Note').inputValue(), 'now {{close}} here');
      check('caret after Insert', await field('Note').evaluate((el: HTMLTextAreaElement) => String(el.selectionStart)), '13');
      await choose('Condition', 'Greater than');
      // Out of the fake feed's reach, so the alert stays as created.
      await field('Target price').fill((target * 1.5).toFixed(2));
      await panel.getByRole('button', { name: 'Add condition' }).click();
      await choose('Condition 2', 'Inside channel');
      await field('Upper 2').fill((target * 2).toFixed(2));
      await field('Lower 2').fill((target * 1.2).toFixed(2));
    });
    await ctx.screenshot('filled');

    await ctx.step('the server stored exactly what was chosen', async () => {
      const before = Date.now();
      await panel.getByRole('button', { name: 'Create alert', exact: true }).click();
      await rows.waitFor();
      const [a] = await stored();
      const { provider, symbol, conditions, interval, check: checked, trigger, expiresAt, notify, note } = a;
      const sound = (notify as { sound: string }).sound;
      const got = JSON.stringify({ provider, symbol, conditions, interval, check: checked, trigger, notify, note });
      const want = JSON.stringify({
        provider: 'binance',
        symbol: 'BTCUSDT',
        conditions: [
          { kind: 'greater-than', level: Number((target * 1.5).toFixed(2)) },
          { kind: 'inside-channel', upper: Number((target * 2).toFixed(2)), lower: Number((target * 1.2).toFixed(2)) },
        ],
        interval: '1m',
        check: 'close',
        trigger: 'once-per-bar',
        notify: { toast: true, email: false, webhook: 'https://example.com/vost-capture', sound },
        note: 'now {{close}} here',
      });
      check('stored alert', got, want);
      if (sound === 'default' || !soundName) throw new Error(`the chosen sound was not stored: ${sound}`);
      const days = (Number(expiresAt) - before) / 86_400_000;
      if (days < 6.99 || days > 7.01) throw new Error(`expiry is ${days} days away, not 7`);
      checks.push(`sound ${soundName} (${sound}), expires in ${days.toFixed(3)} days`);
    });
    await ctx.screenshot('listed');

    await ctx.step('Edit opens the same view filled', async () => {
      await rows.getByRole('button', { name: 'Edit' }).click();
      await panel.getByRole('heading', { name: 'Edit alert' }).waitFor();
      check('focus in the edit view', await focused(), 'Target price');
      check('filled upper', String(Number((await field('Upper 2').inputValue()).replace(/,/g, ''))), String(Number((target * 2).toFixed(2))));
      check('filled expiry', String((await combo('Expiration').innerText()).startsWith('Keep: ')), 'true');
    });
    await ctx.screenshot('edit');

    await ctx.step('save a change and read it back', async () => {
      const [before] = await stored();
      await choose('Trigger', 'Every time');
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      await rows.waitFor();
      const [after] = await stored();
      const same = (a: Record<string, unknown>) => JSON.stringify([a.id, a.conditions, a.interval, a.check, a.expiresAt, a.notify, a.note]);
      check('trigger after Save', String(after.trigger), 'every-time');
      check('the rest after Save', same(after), same(before));
      await deleteAllAlerts();
    });

    await ctx.step('editing an alert of another market shows that market at its own price', async () => {
      await page.evaluate(async () => {
        await fetch('/api/alerts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'binance', symbol: 'ETHUSDT', conditions: [{ kind: 'moving-up', percent: 900, bars: 3 }], interval: '1h' }),
        });
      });
      await rows.getByRole('button', { name: 'Edit' }).click();
      const card = panel.getByTestId('alert-market');
      await card.getByText(/^[\d,]+(\.\d+)?$/).waitFor();
      const market = (await card.innerText()).replace(/\s+/g, ' ');
      checks.push(`other market card: ${market}`);
      if (!/ETHUSDT Binance - 1h CURRENT [\d,.]+/i.test(market)) throw new Error(`unexpected card: ${market}`);
      check('moving fields', `${await field('Percent').inputValue()} ${await field('Bars').inputValue()}`, '900 3');
    });

    await ctx.step('a server error shows in the view and keeps the form', async () => {
      await page.route('**/api/alerts/*', (route) =>
        route.request().method() === 'PUT' ? route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"refused for the capture"}' }) : route.fallback(),
      );
      await field('Bars').fill('5');
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      check('server error', await panel.getByTestId('alerts-error').innerText(), 'refused for the capture');
      check('form kept', await field('Bars').inputValue(), '5');
      await page.unroute('**/api/alerts/*');
      await panel.getByRole('button', { name: 'Back' }).click();
      await rows.waitFor();
      await deleteAllAlerts();
    });

    await ctx.step('a built interval: the view says which to switch to, and Create alert is off', async () => {
      // The drawer covers the top bar.
      if (narrow) await close();
      await pickTimeframe(page, '2h');
      await legend.filter({ hasText: '2h' }).waitFor();
      if (!(await panel.count())) await open();
      await panel.getByRole('button', { name: 'Alert me when...' }).click();
      await panel.getByTestId('alert-problem').filter({ hasText: "own intervals" }).waitFor();
      checks.push(`built interval: ${await panel.getByTestId('alert-problem').innerText()}`);
      if (!(await panel.getByRole('button', { name: 'Create alert', exact: true }).isDisabled())) throw new Error('Create alert is on for a built interval');
    });
    await ctx.screenshot('built-interval');
    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
