import { chromium, type Page } from '@playwright/test';
import { build, preview } from 'vite';

const out = 'docs/evidence/stage-4/after';
await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4319, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

const sample = async (page: Page, title: RegExp) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: title }).click();
};
const explainEvent = (page: Page, name: string) => page.getByRole('button', { name: `Explain ${name}` }).click();

for (const [suffix, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
  const page = await browser.newPage({ viewport });
  const shot = (name: string) => page.screenshot({ path: `${out}/${name}-${suffix}.png`, fullPage: true });
  const part = (region: string, name: string) =>
    page.getByRole('region', { name: region }).screenshot({ path: `${out}/${name}-${suffix}.png` });

  await page.goto('http://127.0.0.1:4319');
  await shot('01-empty');
  await sample(page, /lantern festival/);
  await shot('02-lantern');
  await explainEvent(page, 'Fireworks');
  await shot('03-why-fireworks');
  await part('Timeline', '04-timeline-chain');
  await part('Why this window', '05-explanation-panel');

  await page.getByRole('button', { name: 'Edit statement s6' }).click();
  await page.getByLabel('Y (minutes)').first().fill('40');
  await part('Statements', '06-editing-preview');
  // Enter, not a click: an element screenshot leaves a pending scroll that moves the page mid-click.
  await page.getByLabel('Y (minutes)').first().press('Enter');
  await shot('07-contradiction-from-edit');

  await sample(page, /greenhouse/);
  await explainEvent(page, 'Sprinklers on');
  await shot('08-greenhouse-unanchored');
  await sample(page, /missing teapot/);
  await shot('09-teapot');

  console.log(suffix, await page.evaluate(() => ({ width: document.documentElement.scrollWidth })));
  await page.close();
}

await browser.close();
await server.close();
