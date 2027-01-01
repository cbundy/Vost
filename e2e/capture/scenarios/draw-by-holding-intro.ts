import { openSettings, settingsDialog } from '../settings-dialog.ts';
import type { Scenario } from '../scenario.ts';

export const drawByHoldingIntro: Scenario = {
  name: 'draw-by-holding-intro',
  description:
    'The Draw by holding box at start, with its switch on: nine shape cards and four gesture cards (three columns, two at 390 px) in Dark, Gray, Light and Cream and in the Flat look, the cards moving (video) and still under reduced motion; Escape, the close button and a press outside close it; it opens again on reload, also with the gesture switched off; Settings > Charts turns it off for the next start',
  // Desktop last: the run keeps one video, the last viewport's, and the desktop box shows every card.
  viewports: ['narrow', 'desktop'],
  video: true,
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const checks: string[] = [];
    const check = (label: string, ok: boolean, detail = '') => {
      checks.push(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
      if (!ok) throw new Error(`check failed: ${label} ${detail}`);
    };
    const box = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Draw by holding', exact: true }) });
    const saved = async () => (await ctx.settings.get('prefs.v1')) as Record<string, unknown>;
    /** Saves the prefs with these changes and starts Vost again. */
    const restart = async (changes: Record<string, unknown>) => {
      await page.waitForTimeout(700); // the app saves its prefs 400 ms after a change
      await ctx.settings.put('prefs.v1', { ...(await saved()), ...changes });
      await page.reload();
      await ctx.waitForChart();
    };
    /** One moment of the loop for every picture, so a still never catches them between drawings. */
    const pose = (ms: number) =>
      box.evaluate((el, at) => {
        for (const a of el.getAnimations({ subtree: true })) {
          a.pause();
          a.currentTime = at;
        }
      }, ms);
    const fits = async (label: string) => {
      const got = await box.evaluate((el) => {
        const body = el.querySelector<HTMLElement>('.modal-body')!;
        const columns = (sel: string) => getComputedStyle(el.querySelector(sel)!).gridTemplateColumns.split(' ').length;
        const r = el.getBoundingClientRect();
        return {
          shapes: columns('.dbh-shapes'),
          gestures: columns('.dbh-gestures'),
          sideways: body.scrollWidth - body.clientWidth,
          scrolls: body.scrollHeight > body.clientHeight,
          inside: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight,
        };
      });
      const want = narrow ? [2, 2] : [3, 4];
      check(`${label}: ${want[0]} and ${want[1]} columns, inside the window, nothing sideways`, got.shapes === want[0] && got.gestures === want[1] && got.sideways <= 0 && got.inside, JSON.stringify(got));
      if (narrow) check(`${label}: the body scrolls`, got.scrolls);
    };

    await ctx.step('open app with the box switched on', async () => {
      await page.goto('/');
      await ctx.waitForChart();
      check('the harness keeps it closed', (await box.count()) === 0);
      await restart({ drawByHoldingIntro: true, mode: 'light' });
      await box.waitFor();
    });

    await ctx.step('the cards move', async () => {
      const running = await box.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length);
      check('animations are running', running > 13, `${running}`);
      await page.waitForTimeout(6500); // two loops, for the video
    });

    await ctx.step('dark and light', async () => {
      for (const mode of ['dark', 'gray', 'light', 'cream']) {
        await restart({ mode });
        await box.waitFor();
        await fits(mode);
        // The drawn shapes: 2.4 s into the 3 s loop.
        await pose(2400);
        await ctx.screenshot(mode);
      }
      await restart({ mode: 'light' });
      await box.waitFor();
      await pose(1000);
      await ctx.screenshot('stroke');
      if (narrow) {
        await box.locator('.modal-body').evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await pose(1500);
        await ctx.screenshot('scrolled');
      }
    });

    if (!narrow) {
      await ctx.step('the Flat look', async () => {
        for (const mode of ['dark', 'light']) {
          await restart({ look: 'flat', mode });
          await box.waitFor();
          check('the Flat look is on', (await page.evaluate(() => document.documentElement.getAttribute('data-look'))) === 'flat');
          await fits(`flat ${mode}`);
          await pose(2400);
          await ctx.screenshot(`flat-${mode}`);
        }
        await restart({ look: 'openmarket' });
        await box.waitFor();
      });
    }

    await ctx.step('with reduced motion every picture is finished and still', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForTimeout(300);
      const running = await box.evaluate((el) => el.getAnimations({ subtree: true }).length);
      check('no animation', running === 0, `${running}`);
      await ctx.screenshot('reduced-motion');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    });

    const closed = () => box.waitFor({ state: 'detached' });
    await ctx.step('Escape, the close button and a press outside close it, and it opens again', async () => {
      await page.keyboard.press('Escape');
      await closed();
      check('Escape closes it', (await box.count()) === 0);
      await page.reload();
      await ctx.waitForChart();
      await box.getByTitle('Close (Esc)').click();
      await closed();
      check('the close button closes it', (await box.count()) === 0);
      await page.reload();
      await ctx.waitForChart();
      await box.waitFor();
      await page.mouse.click(2, 2);
      await closed();
      check('a press outside closes it', (await box.count()) === 0);
      check('closing keeps the switch on', (await saved()).drawByHoldingIntro === true);
    });

    await ctx.step('it opens with the gesture switched off too', async () => {
      await restart({ drawingHoldStroke: false });
      await box.waitFor();
      check('open with Draw by holding off', (await box.count()) === 1);
      await page.keyboard.press('Escape');
      await closed();
    });

    await ctx.step('Settings > Charts turns it off', async () => {
      await openSettings(page, 'Charts');
      const toggle = settingsDialog(page).getByLabel(/Show Draw by holding at start/);
      check('the switch is on', await toggle.isChecked());
      await toggle.scrollIntoViewIfNeeded();
      await ctx.screenshot('setting');
      await toggle.uncheck();
      await page.keyboard.press('Escape');
      await settingsDialog(page).waitFor({ state: 'detached' });
      await page.waitForTimeout(700);
      check('saved as off', (await saved()).drawByHoldingIntro === false);
      await page.reload();
      await ctx.waitForChart();
      await page.waitForTimeout(500);
      check('no box at the next start', (await box.count()) === 0);
      await ctx.screenshot('off');
    });

    await ctx.writeText('checks', checks.join('\n') + '\n');
  },
};
