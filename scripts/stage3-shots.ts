import { chromium, type Page } from '@playwright/test';

const [url, out] = process.argv.slice(-2) as [string, string];
const browser = await chromium.launch({ channel: 'chrome' });

async function open(width: number, height = 800) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 });
  await page.goto(url);
  return page;
}
const sample = (page: Page, title: RegExp) => page.getByRole('button', { name: title }).click();

for (const width of [320, 390]) {
  const page = await open(width);
  await sample(page, /lantern festival/);
  await page.getByRole('region', { name: 'Timeline' }).screenshot({ path: `${out}/timeline-${width}.png` });
  await page.close();
}

for (const width of [390, 1280]) {
  const page = await open(width);
  await sample(page, /lantern festival/);
  const form = page.getByRole('region', { name: 'Add statement' });
  await form.getByLabel('Event A').selectOption('e1');
  await form.getByLabel('Event B').selectOption('e4');
  await form.getByLabel('X (minutes)').fill('100');
  await form.getByLabel('Y (minutes)').fill('120');
  await form.getByLabel('Y (minutes)').press('Enter');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/after-adding-clash-${width}.png` });
  await page.close();
}

const page = await open(1280);
await page.getByLabel('Import JSON').setInputFiles({
  name: 'two-anchors.json',
  mimeType: 'application/json',
  buffer: Buffer.from(
    JSON.stringify({
      format: 'whenabouts',
      version: 1,
      events: [{ id: 'e1', name: 'Alpha' }, { id: 'e2', name: 'Lunch' }],
      statements: [600, 660, 720].map((time, i) => ({
        id: `s${i + 1}`,
        description: `${i < 2 ? 'Alpha' : 'Lunch'} at ${time / 60}:00`,
        enabled: true,
        origin: 'user',
        relation: { kind: 'at', event: i < 2 ? 'e1' : 'e2', time },
      })),
    }),
  ),
});
await page.getByRole('button', { name: /^Load/ }).click();
await page.getByRole('region', { name: 'Calculated windows' }).screenshot({ path: `${out}/unrelated-anchors.png` });
await browser.close();
