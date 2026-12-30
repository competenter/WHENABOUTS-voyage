import { chromium } from '@playwright/test';
import { build, preview } from 'vite';

const stage = process.argv[2];
if (stage !== 'before' && stage !== 'after') throw new Error('Say "before" or "after".');
const out = `docs/evidence/stage-7/${stage}`;

await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4323, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

for (const [label, width, height] of [['desktop', 1200, 900], ['phone', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500 });
  await page.goto('http://127.0.0.1:4323');
  await page.getByRole('button', { name: /model railway/ }).click();
  await page.mouse.move(0, 0);
  const timeline = page.getByRole('region', { name: 'Timeline', exact: true });
  await timeline.screenshot({ path: `${out}/timeline-${label}.png` });
  await page.screenshot({ path: `${out}/sample-${label}.png`, fullPage: true });

  await page.getByRole('button', { name: 'Explain Express derails' }).click();
  await timeline.screenshot({ path: `${out}/timeline-explained-${label}.png` });

  // Two clocks read one event and nothing is said about how wrong either is.
  for (const id of ['s1', 's4', 's13']) await page.locator(`#use-${id}`).uncheck();
  await timeline.screenshot({ path: `${out}/unknown-errors-${label}.png` });
  await page.close();
}
await browser.close();
await server.close();
