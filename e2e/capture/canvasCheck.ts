import type { Page } from 'playwright';

/**
 * How many canvases `selector` matches, and which of them (by their order) are blank: all one colour as painted. Each is
 * shot on its own with everything else hidden, which also reads a WebGL canvas that no longer holds its picture.
 */
export async function blankCanvases(page: Page, selector: string): Promise<{ count: number; blank: number[] }> {
  const canvases = page.locator(selector);
  const count = await canvases.count();
  const blank: number[] = [];
  const style = await page.addStyleTag({ content: 'body * { visibility: hidden !important; } [data-blank-check] { visibility: visible !important; }' });
  try {
    for (let i = 0; i < count; i++) {
      const canvas = canvases.nth(i);
      await canvas.evaluate((c) => c.setAttribute('data-blank-check', ''));
      const png = (await canvas.screenshot()).toString('base64');
      await canvas.evaluate((c) => c.removeAttribute('data-blank-check'));
      const oneColour = await page.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const shot = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        shot.drawImage(image, 0, 0);
        const pixels = new Uint32Array(shot.getImageData(0, 0, image.width, image.height).data.buffer);
        return pixels.every((p) => p === pixels[0]);
      }, png);
      if (oneColour) blank.push(i);
    }
  } finally {
    await style.evaluate((s) => (s as HTMLElement).remove());
  }
  return { count, blank };
}
