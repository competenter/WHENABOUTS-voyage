import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';

const out = 'docs/evidence/stage-10/screenshots';
mkdirSync(out, { recursive: true });
const saved = readFileSync('tests/fixtures/v4-case.json', 'utf8');
const wrongSide = JSON.parse(saved);
const moved = wrongSide.statements.find((s: { id: string }) => s.id === 's7');
delete moved.relation.epoch;
// As the application would reword it when the side is changed.
moved.description = moved.description.replace('camera after', 'camera before');
const misfiled = JSON.stringify(wrongSide);

await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4325, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

for (const [label, width, height] of [['desktop', 1200, 900], ['phone', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500 });
  await page.goto('http://127.0.0.1:4325');
  await page.evaluate((text) => localStorage.setItem('whenabouts.v1', text), saved);
  await page.reload();
  const region = (name: string) => page.getByRole('region', { name, exact: true });
  const about = page.getByRole('group', { name: 'About Gate camera' });
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  await button('Inspect clock Gate camera').click();
  await page.screenshot({ path: `${out}/page-${label}.png`, fullPage: true });
  await about.screenshot({ path: `${out}/history-${label}.png` });
  await region('Timeline').screenshot({ path: `${out}/timeline-${label}.png` });

  await button('Change the reset at Camera put right').click();
  await page.getByRole('form', { name: /^Change the reset/ }).screenshot({ path: `${out}/change-reset-${label}.png` });
  await page.keyboard.press('Escape');

  await button('Remove the reset at Camera put right').click();
  await region('Reset at Camera put right').screenshot({ path: `${out}/remove-preview-${label}.png` });
  await button('Keep it').click();

  await button('Add another reset').click();
  await page.getByRole('form', { name: /^Reset or put right/ }).screenshot({ path: `${out}/add-reset-${label}.png` });

  // The same case with a later reading filed on the wrong side of the reset.
  await page.evaluate((text) => localStorage.setItem('whenabouts.v1', text), misfiled);
  await page.reload();
  await page.getByRole('group', { name: 'A reset does not fit' }).screenshot({ path: `${out}/does-not-fit-${label}.png` });
  await page.close();
}
await browser.close();
await server.close();
