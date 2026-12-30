import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
await build({ logLevel: 'silent' });
const server = await preview({ preview: { port: 4321, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });
for (const width of [1200, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.goto('http://127.0.0.1:4321');
  await page.getByRole('button', { name: /lantern festival/ }).click();
  await page.getByRole('checkbox', { name: /Use statement s6/ }).uncheck();
  const handle = page.getByRole('slider', { name: 'Time of Fireworks' });
  const read = async (label) => {
    const [now, min, max] = await Promise.all(['aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((a) => handle.getAttribute(a)));
    console.log(width, label.padEnd(44), 'value', now, 'axis', min, max);
  };
  const centre = async () => {
    await handle.scrollIntoViewIfNeeded();
    const b = await handle.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const dragBy = async (toX) => {
    const [x, y] = await centre();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(toX ?? x + 1, y, { steps: 5 });
    await page.mouse.up();
  };
  await read('start');
  await dragBy(width - 1);
  await read('dragged to the window edge');
  await dragBy(width - 1);
  await read('dragged there a second time');
  await page.getByRole('button', { name: 'Commit' }).click();
  await read('after Commit');
  await dragBy(width - 1);
  await read('dragged again after Commit');
  await page.getByRole('button', { name: 'Cancel' }).click();
  for (let i = 0; i < 30; i++) await handle.press('Shift+ArrowRight');
  await read('30 Shift+Right from the keyboard');
  await dragBy();
  await read('then grabbed and moved 1px by pointer');
  await page.close();
}
await browser.close();
await server.close();
