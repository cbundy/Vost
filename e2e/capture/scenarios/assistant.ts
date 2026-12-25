import type { Page } from 'playwright';
import type { Scenario } from '../scenario.ts';
import { showSideSection } from '../side-panel.ts';

const QUESTION = 'What is the trend here? Give me a Pine indicator for it.';
const ALERT = 'Set an alert if it breaks above 65000';

/** Fails when the panel, its message list or anything in it is wider than it is. */
async function noSideScroll(page: Page): Promise<void> {
  const wide = await page.evaluate(() =>
    ['#sidebar', '.assistant', '.as-messages', 'html'].filter((sel) => {
      const el = document.querySelector(sel);
      return el != null && el.scrollWidth > el.clientWidth + 1;
    }),
  );
  if (wide.length) throw new Error(`scrolls sideways: ${wide.join(', ')}`);
}

export const assistant: Scenario = {
  name: 'assistant',
  description: 'The side panel Assistant against a fake model: the setup note, a streamed answer with a tool chip and a drafted Pine block, Open in Pine editor, an alert confirmed and declined, New chat, both themes, same-origin only',
  video: true,
  viewports: ['desktop', 'narrow'],
  async run(ctx) {
    const { page, viewport } = ctx;
    const narrow = viewport === 'narrow';
    const panel = page.locator('.assistant');
    const input = panel.getByRole('textbox', { name: 'Message' });
    const send = panel.getByRole('button', { name: 'Send' });
    const replies = panel.locator('.as-reply');
    const card = panel.getByRole('group', { name: 'Confirm create_alert' });
    const open = () => showSideSection(page, 'Assistant', narrow);
    /** The turn is over when Send is back. */
    const ask = async (text: string) => {
      await input.fill(text);
      await input.press('Enter');
      await send.waitFor();
    };
    const theme = (id: 'openmarket' | 'classic') => ctx.settings.put('prefs.v1', { providerId: 'binance', symbol: 'BTCUSDT', timeframe: '1d', theme: id });
    const waitForMarket = async () => {
      await page.locator('.chart-legend .legend-title', { hasText: 'BTCUSDT' }).waitFor();
      await page.locator('.chart-container canvas').first().waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
    };

    await ctx.step('the setup note when no model server is set', async () => {
      await page.route('**/api/assistant', (route) => route.fulfill({ json: { configured: false, models: [], defaultModel: null } }));
      await theme('openmarket');
      await page.goto('/');
      await waitForMarket();
      await open();
      await panel.getByText('VOST_LLM_URL').waitFor();
      await panel.getByText('http://localhost:11434/v1').waitFor();
      const href = await panel.getByRole('link', { name: 'How to set up the assistant' }).getAttribute('href');
      const guide = await page.request.get(href!);
      // The server answers unknown paths with the app, so the page itself is checked.
      if (!guide.ok() || !(await guide.text()).includes('Set up a model')) throw new Error(`the guide link ${href} does not serve the assistant guide`);
      if (await input.count()) throw new Error('a message box is shown with no model server');
      await noSideScroll(page);
    });
    await ctx.screenshot('setup');

    for (const id of ['openmarket', 'classic'] as const) {
      const suffix = id === 'classic' ? 'classic-' : '';
      await ctx.step(`${id}: open the assistant`, async () => {
        await page.unroute('**/api/assistant');
        await theme(id);
        await page.reload();
        await waitForMarket();
        await open();
        await input.waitFor();
        const models = await panel.getByRole('combobox', { name: 'Model' }).locator('option').allInnerTexts();
        if (models.length !== 2) throw new Error(`the picker lists ${models.join(', ')}`);
      });
      await ctx.screenshot(`${suffix}empty`);

      await ctx.step(`${id}: a streamed answer with a tool chip and a Pine block`, async () => {
        const before = ctx.upstream.requests.length;
        await ask(QUESTION);
        await panel.locator('.as-chip', { hasText: 'get_history' }).getByText('ok', { exact: true }).waitFor();
        await panel.locator('.as-code pre', { hasText: 'Trend ribbon' }).waitFor();
        const sent = ctx.upstream.requests.slice(before).find((r) => r.method === 'POST' && r.path === '/v1/chat/completions');
        const system = (JSON.parse(sent!.body!) as { messages: Array<{ content: string }> }).messages[0].content;
        for (const line of ['Data provider: binance', 'Symbol: BTCUSDT', 'Timeframe: 1d', 'Visible range (unix seconds, UTC): ', 'Indicators on the chart: ']) {
          if (!system.includes(line)) throw new Error(`the model was not told "${line}"`);
        }
        await noSideScroll(page);
      });
      await ctx.screenshot(`${suffix}answer`);

      await ctx.step(`${id}: an alert waits for confirmation`, async () => {
        await ask(ALERT);
        await card.getByRole('button', { name: 'Approve' }).waitFor();
        await noSideScroll(page);
      });
      await ctx.screenshot(`${suffix}confirm`);
      await ctx.step(`${id}: Approve continues the reply`, async () => {
        await card.getByRole('button', { name: 'Approve' }).click();
        await replies.last().getByText('The alert is set').waitFor();
        await card.getByText('Approved', { exact: true }).waitFor();
        await replies.last().locator('.as-chip', { hasText: 'create_alert' }).getByText('ok', { exact: true }).waitFor();
        const { alerts } = (await (await page.request.get('/api/alerts')).json()) as { alerts: Array<{ symbol: string; level: number }> };
        if (!alerts.some((a) => a.symbol === 'BTCUSDT' && a.level === 65000)) throw new Error('the approved alert does not exist');
        if (await card.getByRole('button').count()) throw new Error('an answered card still has buttons');
      });
      await ctx.screenshot(`${suffix}approved`);
      await ctx.step(`${id}: Decline on a second one`, async () => {
        await ask(ALERT);
        const second = card.last();
        await second.getByRole('button', { name: 'Decline' }).click();
        await replies.last().getByText('I will not create the alert').waitFor();
        await second.getByText('Declined', { exact: true }).waitFor();
      });
      await ctx.screenshot(`${suffix}declined`);

      await ctx.step(`${id}: the conversation survives another section`, async () => {
        const count = await replies.count();
        await showSideSection(page, 'Watchlist', narrow);
        await open();
        if ((await replies.count()) !== count) throw new Error('the conversation was lost');
      });

      await ctx.step(`${id}: Open in Pine editor shows the code as a draft`, async () => {
        await panel.getByRole('button', { name: 'Open in Pine editor' }).click();
        const pane = page.getByRole(narrow ? 'dialog' : 'region', { name: 'Pine editor' });
        await pane.locator('.cm-content', { hasText: 'Trend ribbon' }).waitFor();
        const add = pane.getByRole('button', { name: 'Add to chart' });
        if (!(await add.isEnabled())) throw new Error('the draft is already applied');
        if (narrow) await page.getByRole('dialog', { name: 'Sidebar' }).waitFor({ state: 'detached' });
      });
      await ctx.screenshot(`${suffix}pine-draft`);

      await ctx.step(`${id}: New chat clears the conversation`, async () => {
        await page.getByRole('button', { name: 'Close Pine editor' }).click();
        await open();
        await panel.getByRole('button', { name: 'New chat' }).click();
        await panel.getByText('Ask about the chart you are on').waitFor();
        if (await replies.count()) throw new Error('New chat left replies behind');
      });
    }

    await ctx.step('every browser request was same-origin', async () => {
      const origin = new URL(page.url()).host;
      const foreign = ctx.requests.filter((u) => new URL(u).host !== origin);
      if (foreign.length) throw new Error(`requests left the page: ${foreign.join(', ')}`);
      if (!ctx.requests.some((u) => new URL(u).pathname === '/api/assistant/chat')) throw new Error('no chat request was seen');
    });
  },
};
