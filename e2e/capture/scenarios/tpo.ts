import type { Scenario } from '../scenario.ts';
import { pickTimeframe } from '../topbar.ts';

export const tpo: Scenario = {
  name: 'tpo',
  touch: ['narrow'],
  description:
    'Time Price Opportunity on the demo 1h chart: chosen from the chart type menu (checked there), its daily letter profiles with the POC and value area, zoomed in to read the letters, zoomed out to filled blocks, kept after a reload, on an exchange market whose 30m bars come from the server, and its settings dialog: the General tab, custom sessions, 1h blocks, the Color tab with its scheme list, another scheme with blocks only, solid lines and highlights, the Profile tab with a value area out of range refused, lines extended to the right edge with the midpoint, a thick coloured POC, the initial balance and single prints, the Volume tab with a negative threshold refused, the Style tab, the chart with the volume profile, the name label and the price line, the Visibility tab with its interval list and the plain candles on an interval left out, and the settings kept after a reload',
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const button = page.getByRole('button', { name: 'Chart type', exact: true });
    const menu = page.getByRole('menu', { name: 'Chart types' });
    const item = menu.getByRole('menuitemradio', { name: 'Time Price Opportunity', exact: true });
    // On a phone the button lives in the More menu.
    const open = async () => {
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await button.click();
      await menu.waitFor();
    };
    const row = page.locator('.legend-row[data-ind-id="tpo"]');
    const settle = async () => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(800);
    };
    /** Drags the time scale: the bar spacing is scaled by about `factor`. */
    const scaleBars = async (factor: number) => {
      const pane = (await page.locator('.chart-container table tr:first-child td:nth-child(2)').first().boundingBox())!;
      const axis = (await page.locator('.chart-container table tr:last-child td:nth-child(2)').first().boundingBox())!;
      const right = pane.x + pane.width;
      const from = Math.min(pane.width - 2, (pane.width - 2) / factor);
      await page.mouse.move(right - from, axis.y + axis.height / 2);
      await page.mouse.down();
      await page.mouse.move(right - from * factor, axis.y + axis.height / 2, { steps: 20 });
      await page.mouse.up();
      await settle();
    };

    await ctx.settings.put('prefs.v1', { providerId: 'demo', symbol: 'DEMO', timeframe: '1h', sidePanelCollapsed: true });
    await ctx.step('open app', () => page.goto('/'));
    await ctx.waitForChart();

    await ctx.step('choose Time Price Opportunity', async () => {
      await open();
      await item.click();
      await menu.waitFor({ state: 'detached' });
      await row.filter({ hasText: 'Time Price Opportunity' }).waitFor();
      await settle();
      await ctx.screenshot('profiles');
      await open();
      check('TPO checked in the menu', (await item.getAttribute('aria-checked')) === 'true');
      check('Hide bars stays disabled', (await menu.getByRole('menuitemcheckbox', { name: /Hide bars/ }).getAttribute('aria-disabled')) === 'true');
      await ctx.screenshot('menu');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
    });

    await ctx.step('zoomed in, the letters read', async () => {
      await scaleBars(narrow ? 6 : 2.2);
      await ctx.screenshot('letters');
    });

    await ctx.step('zoomed out, the cells are filled blocks', async () => {
      await scaleBars(0.12);
      await ctx.screenshot('blocks');
    });

    await ctx.step('the type is kept after a reload', async () => {
      await page.waitForTimeout(1000);
      check('saved', ((await ctx.settings.get('prefs.v1')) as { chartType?: string }).chartType === 'tpo');
      await page.reload();
      await ctx.waitForChart();
      await row.waitFor();
      await settle();
      await ctx.screenshot('reloaded');
    });

    await ctx.step('an exchange market asks the server for its 30m bars', async () => {
      const asked = page.waitForResponse((r) => r.url().includes('/api/history?') && r.url().includes('timeframe=30m'));
      // On a phone the provider picker lives in the More menu.
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByLabel('Provider', { exact: true }).selectOption('binance');
      if (narrow) await page.keyboard.press('Escape');
      check('30m history answered', (await asked).ok());
      await row.waitFor();
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await settle();
      check('no note once loaded', (await row.locator('.legend-row-note').count()) === 0);
      await ctx.screenshot('exchange');
    });
    const dialog = page.locator('.modal.tpo-settings');
    const field = (name: string) => dialog.getByLabel(name, { exact: true });
    const choose = async (name: string, option: string) => {
      await dialog.getByRole('combobox', { name, exact: true }).click();
      await page.getByRole('option', { name: option, exact: true }).click();
    };
    const gear = row.getByRole('button', { name: 'Settings', exact: false });
    const openSettings = async () => {
      await row.hover();
      await gear.click();
      await dialog.waitFor();
    };
    const close = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    };
    /** The painted pixels of the chart, to tell that an edit redrew it. */
    const painted = () => page.locator('.chart-container').first().screenshot();

    await ctx.step('the gear opens the General tab', async () => {
      // Back on the demo, whose blocks need no server.
      if (narrow) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByLabel('Provider', { exact: true }).selectOption('demo');
      if (narrow) await page.keyboard.press('Escape');
      await pickTimeframe(page, '1h');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await row.waitFor();
      await settle();
      await scaleBars(narrow ? 6 : 2.2);
      await openSettings();
      const tabs = await dialog.getByRole('tab').allTextContents();
      check('six tabs in order', tabs.join() === 'General,Color,Profile,Volume,Style,Visibility', tabs.join());
      check('no tab is disabled', (await dialog.getByRole('tab', { disabled: true }).count()) === 0);
      check('day / evening waits for custom sessions', await dialog.getByRole('switch', { name: /Day \/ evening/ }).isDisabled());
      check('times wait for custom hours', (await field('Start time').isDisabled()) && (await field('End time').isDisabled()));
      const size = dialog.getByRole('combobox', { name: 'Row size', exact: true });
      await size.filter({ hasText: /Auto \(\d+ ticks?\)/ }).waitFor();
      check('Auto says its ticks', true, (await size.textContent()) ?? '');
      await ctx.screenshot('settings-general');
    });

    await ctx.step('custom sessions from 09:30 to 16:00', async () => {
      const before = await painted();
      await dialog.getByRole('switch', { name: 'Custom sessions' }).click();
      await choose('Trading hour', 'Custom');
      await field('Start time').fill('9:7');
      check('a wrong time is refused', (await dialog.getByRole('alert').count()) === 1);
      await field('Start time').fill('09:30');
      await field('End time').fill('16:00');
      check('the right times are taken', (await dialog.getByRole('alert').count()) === 0);
      await close();
      await settle();
      check('the chart redrew', !before.equals(await painted()));
      await ctx.screenshot('custom-sessions');
    });

    await ctx.step('one-hour blocks', async () => {
      const before = await painted();
      await openSettings();
      await choose('Block size', '1h');
      await close();
      await settle();
      check('the chart redrew with 1h blocks', !before.equals(await painted()));
      await ctx.screenshot('block-1h');
    });

    const toggle = (name: string) => dialog.getByRole('switch', { name, exact: true }).click();
    const colorTab = () => dialog.getByRole('tab', { name: 'Color', exact: true }).click();

    await ctx.step('the Color tab', async () => {
      await openSettings();
      await colorTab();
      for (const name of ['Color scheme', 'Block display', 'Font', 'Font weight', 'Color mode', 'Line style']) await dialog.getByRole('combobox', { name, exact: true }).waitFor();
      check('the grey is the outside colour', /^#[0-9a-f]{6}$/.test(await field('Outside VA color').inputValue()));
      await ctx.screenshot('settings-color');
    });

    await ctx.step('the scheme list', async () => {
      await dialog.getByRole('combobox', { name: 'Color scheme', exact: true }).click();
      const list = page.getByRole('listbox', { name: 'Color scheme' });
      await list.waitFor();
      check('24 schemes', (await list.getByRole('option').count()) === 24);
      check('the default is chosen', (await list.getByRole('option', { name: 'Scheme 2', exact: true }).getAttribute('aria-selected')) === 'true');
      await ctx.screenshot('settings-schemes');
      await page.keyboard.press('Escape');
      await list.waitFor({ state: 'detached' });
    });

    await ctx.step('custom colours start as the scheme', async () => {
      await toggle('Custom colors');
      check('seeded', (await field('Custom color 1').inputValue()) === '#c65d10');
      await ctx.screenshot('settings-custom-colors');
      await toggle('Custom colors');
    });

    await ctx.step('highlights and level lines', async () => {
      await dialog.getByRole('combobox', { name: 'Line style', exact: true }).scrollIntoViewIfNeeded();
      await ctx.screenshot('settings-level-lines');
    });

    await ctx.step('another scheme, blocks only, solid lines and highlights', async () => {
      await close();
      await settle();
      const before = await painted();
      await openSettings();
      await colorTab();
      await choose('Color scheme', 'Scheme 3');
      await choose('Block display', 'Blocks');
      for (const name of ['Highlight start/end', 'Highlight open', 'Highlight close']) await toggle(name);
      await choose('Line style', 'Solid');
      await close();
      await settle();
      check('the chart redrew in the new colours', !before.equals(await painted()));
      await ctx.screenshot('colors-blocks');
    });

    await ctx.step('the Profile tab', async () => {
      await openSettings();
      await dialog.getByRole('tab', { name: 'Profile', exact: true }).click();
      check('the value area is 70%', (await field('Value Area').inputValue()) === '70');
      await field('Value Area').fill('101');
      check('101% is refused', (await dialog.getByRole('alert').count()) === 1);
      await field('Value Area').fill('70');
      check('70% is taken', (await dialog.getByRole('alert').count()) === 0);
      await ctx.screenshot('settings-profile');
      await field('Show VAL label').scrollIntoViewIfNeeded();
      await ctx.screenshot('settings-profile-levels');
    });

    await ctx.step('right-edge lines, the midpoint, a thick coloured POC and the initial balance', async () => {
      await close();
      await settle();
      const before = await painted();
      await openSettings();
      await dialog.getByRole('tab', { name: 'Profile', exact: true }).click();
      await choose('Extend lines', 'To right edge');
      for (const name of ['Midpoint', 'Initial balance', 'Single prints']) await toggle(name);
      await field('POC color').fill('#e0409a');
      await field('POC thickness').fill('3');
      await close();
      await settle();
      check('the chart redrew with its levels', !before.equals(await painted()));
      await ctx.screenshot('profile-levels');
    });

    await ctx.step('the Volume tab', async () => {
      await openSettings();
      await dialog.getByRole('tab', { name: 'Volume', exact: true }).click();
      check('the volume profile is off', (await dialog.getByRole('switch', { name: 'Volume profile', exact: true }).getAttribute('aria-checked')) === 'false');
      check('the threshold is 0', (await field('Volume threshold').inputValue()) === '0');
      check('the threshold waits for the profile', await field('Volume threshold').isDisabled());
      await ctx.screenshot('settings-volume');
      await toggle('Volume profile');
      await field('Volume threshold').fill('-1');
      check('a negative threshold is refused', (await dialog.getByRole('alert').count()) === 1);
      await field('Volume threshold').fill('0');
      check('0 is taken', (await dialog.getByRole('alert').count()) === 0);
      await toggle('Volume profile');
    });

    await ctx.step('the Style tab', async () => {
      await dialog.getByRole('tab', { name: 'Style', exact: true }).click();
      const state = async (name: string) => dialog.getByRole('switch', { name, exact: true }).getAttribute('aria-checked');
      check('axis label on, the others off', (await state('Axis label')) === 'true' && (await state('Name label')) === 'false' && (await state('Price line')) === 'false');
      await ctx.screenshot('settings-style');
      await toggle('Axis label');
      check('the name label needs the axis label', await dialog.getByRole('switch', { name: 'Name label', exact: true }).isDisabled());
      await toggle('Axis label');
    });

    await ctx.step('the volume profile, the name label and the price line', async () => {
      await close();
      await settle();
      const before = await painted();
      await openSettings();
      await dialog.getByRole('tab', { name: 'Volume', exact: true }).click();
      await toggle('Volume profile');
      await close();
      await settle();
      const bars = await painted();
      check('the chart redrew with volume bars', !before.equals(bars));
      await openSettings();
      await dialog.getByRole('tab', { name: 'Style', exact: true }).click();
      for (const name of ['Name label', 'Price line']) await toggle(name);
      await close();
      await settle();
      check('the chart redrew with the price marker', !bars.equals(await painted()));
      // The lines of the step before would cross the whole shot: set them aside for it.
      const levelLines = async (extend: string) => {
        await openSettings();
        await dialog.getByRole('tab', { name: 'Profile', exact: true }).click();
        await choose('Extend lines', extend);
        await toggle('Midpoint');
        await close();
        await settle();
      };
      await levelLines('Profile');
      await ctx.screenshot('volume-marker');
      await levelLines('To right edge');
    });

    await ctx.step('hidden on an interval left out', async () => {
      const all = dialog.getByRole('switch', { name: 'All intervals', exact: true });
      const openVisibility = async () => {
        await openSettings();
        await dialog.getByRole('tab', { name: 'Visibility', exact: true }).click();
      };
      await openVisibility();
      check('all intervals by default', (await all.getAttribute('aria-checked')) === 'true');
      check('no interval list while on', (await dialog.getByRole('button', { name: /^Intervals:/ }).count()) === 0);
      await ctx.screenshot('settings-visibility');
      await all.click();
      await dialog.getByRole('button', { name: 'Intervals: 1 selected' }).click();
      const list = page.getByRole('dialog', { name: 'Intervals' });
      await list.waitFor();
      const ticked = await list.locator('label:has(input:checked)').allTextContents();
      check('only the chart interval is ticked', ticked.length === 1 && ticked[0] === '1h', ticked.join());
      await ctx.screenshot('settings-visibility-list');
      await page.keyboard.press('Escape');
      await list.waitFor({ state: 'detached' });
      await close();
      await pickTimeframe(page, '15m');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await row.filter({ hasText: 'Hidden on this interval' }).waitFor();
      await settle();
      await ctx.screenshot('visibility-hidden');
      await open();
      check('the chart type stays TPO', (await item.getAttribute('aria-checked')) === 'true');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      await pickTimeframe(page, '1h');
      await page.locator('.chart-container[data-switching]').waitFor({ state: 'detached' });
      await settle();
      check('back on the ticked interval', (await row.locator('.legend-row-note').count()) === 0);
      await openVisibility();
      await all.click();
      await close();
    });

    await ctx.step('the settings are kept after a reload', async () => {
      await page.waitForTimeout(1000);
      const saved = ((await ctx.settings.get('prefs.v1')) as { tpoSettings?: Record<string, unknown> }).tpoSettings;
      check('saved', saved?.blockMinutes === 60 && saved.customSessions === true && saved.startMinutes === 570 && saved.endMinutes === 960, JSON.stringify(saved));
      check('colours saved', saved?.colorScheme === 'scheme-3' && saved.blockDisplay === 'blocks' && saved.levelLineStyle === 'solid' && saved.highlightOpen === true && saved.customColorsOn === false, JSON.stringify(saved));
      check('volume and marker saved', saved?.volumeProfile === true && saved.volumeThreshold === 0 && saved.pocAxisLabel === true && saved.pocNameLabel === true && saved.pocPriceLine === true, JSON.stringify(saved));
      check('all intervals saved', saved?.showOn === null, JSON.stringify(saved));
      check('levels saved', saved?.extendLines === 'right' && saved.midpoint === true && saved.pocColor === '#e0409a' && saved.pocThickness === 3 && saved.initialBalance === true && saved.singlePrints === true, JSON.stringify(saved));
      await page.reload();
      await ctx.waitForChart();
      await row.waitFor();
      await settle();
      await openSettings();
      check('block size restored', (await dialog.getByRole('combobox', { name: 'Block size', exact: true }).textContent())?.includes('1h') === true);
      check('start and end restored', (await field('Start time').inputValue()) === '09:30' && (await field('End time').inputValue()) === '16:00');
      await ctx.screenshot('settings-reloaded');
      await close();
    });
    await ctx.writeText('checks', [...checks, ''].join('\n'));
  },
};
