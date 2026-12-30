import { writeFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { build, preview } from 'vite';

const out = 'docs/evidence/stage-4';
await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4322, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });
const log: string[] = [];

async function walk(width: number, height: number) {
  const touch = width < 500;
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
  await page.goto('http://127.0.0.1:4322');
  const part = (region: string, name: string) =>
    page.getByRole('region', { name: region }).screenshot({ path: `${out}/${name}-${width}.png` });
  const note = async (step: string) => {
    const statements = await page.locator('.statements li .said').allInnerTexts();
    const changes = await page.locator('.changes').innerText();
    log.push(`[${width}px] ${step}`, `  ${changes}`, ...statements.map((s) => `  ${s.replace(/\n+/g, ' | ')}`));
  };

  const addEvent = async (name: string) => {
    await page.getByLabel('New event').fill(name);
    await page.getByLabel('New event').press('Enter');
  };
  const form = page.getByRole('region', { name: 'Add statement' });
  const say = async (type: string, a: string, fill: [string, string][], words = '', b?: string) => {
    await form.getByLabel('Type').selectOption(type);
    await form.getByLabel('Event A').selectOption({ label: a });
    if (b) await form.getByLabel('Event B').selectOption({ label: b });
    for (const [label, value] of fill) await form.getByLabel(label).fill(value);
    await form.getByLabel('In your words').fill(words);
    await form.getByRole('button', { name: 'Add statement' }).click();
  };
  const rename = async (from: string, to: string) => {
    await page.getByRole('button', { name: `Rename event ${from}`, exact: true }).click();
    const box = page.getByRole('form', { name: `Rename ${from}` });
    await box.getByLabel('New name').fill(to);
    await box.getByRole('button', { name: 'Save' }).click();
  };

  for (const name of ['Alarm', 'Door opens', 'Taxi arives']) await addEvent(name);
  await say('at', 'Alarm', [['Time (HH:MM)', '07:00']]);
  await say('after', 'Door opens', [], '', 'Alarm');
  await say('between', 'Door opens', [['X (minutes)', '5'], ['Y (minutes)', '10']], 'The taxi arives just after I open up', 'Taxi arives');
  await note('three events, one misspelt, with one statement in the user’s own words');
  await part('Events', '01-events');

  await page.getByRole('button', { name: 'Rename event Taxi arives' }).click();
  await part('Events', '02-rename-box');
  const box = page.getByRole('form', { name: 'Rename Taxi arives' });
  await box.getByLabel('New name').fill('alarm');
  await box.getByRole('button', { name: 'Save' }).click();
  await part('Events', '03-duplicate-refused');
  await box.getByLabel('New name').fill('Taxi arrives');
  await box.getByRole('button', { name: 'Save' }).click();
  await note('spelling corrected');
  await part('Events', '04-renamed-with-note');

  await rename('Door opens', 'Front door');
  await note('second event renamed; generated wording follows');

  await say('at', 'Taxi arrives', [['Time (HH:MM)', '06:00']]);
  await rename('Alarm', 'Phone alarm');
  await note('renamed while a contradiction is showing');
  await part('Contradictions', '05-contradiction-renamed');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await note('two undos: the rename, then the clashing statement');
  await page.reload();
  await note('after reload');
  await page.screenshot({ path: `${out}/after/case-renamed-${width}.png`, fullPage: true });
  log.push(`  page width ${await page.evaluate(() => document.documentElement.scrollWidth)} of ${width}`, '');
  await page.close();
}

await walk(1280, 900);
await walk(390, 800);
writeFileSync(`${out}/walkthrough.txt`, `${log.join('\n')}\n`);
console.log(log.join('\n'));
await browser.close();
await server.close();
