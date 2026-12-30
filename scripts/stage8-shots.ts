import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { serialise } from '../src/persistence/schema';
import { SCENARIOS } from '../src/samples/scenarios';

const [stage, root = process.cwd()] = process.argv.slice(2);
if (stage !== 'before' && stage !== 'after') throw new Error('Say "before" or "after".');
const out = `docs/evidence/stage-8/${stage}`;
mkdirSync(out, { recursive: true });

const { network } = SCENARIOS.find((s) => s.id === 'marrow')!;
const saved = serialise(stage === 'after' ? network : { ...network, clocks: network.clocks.map(({ id, name }) => ({ id, name })) });

const configFile = `${root}/vite.config.ts`;
await build({ root, configFile, logLevel: 'warn' });
const server = await preview({ root, configFile, preview: { port: 4325, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

for (const [label, width, height] of [['desktop', 1200, 900], ['phone', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500 });
  await page.goto('http://127.0.0.1:4325');
  await page.evaluate((text) => localStorage.setItem('whenabouts.v1', text), saved);
  await page.reload();
  const region = (name: string) => page.getByRole('region', { name, exact: true });
  const shoot = (name: string, what: string) => region(name).screenshot({ path: `${out}/${what}-${label}.png` });

  await page.getByRole('button', { name: 'Inspect clock Gate camera' }).click();
  await page.screenshot({ path: `${out}/page-${label}.png`, fullPage: true });
  await shoot('Clocks', 'clock');
  if (stage === 'before') await shoot('Contradictions', 'contradiction');
  if (stage === 'after') {
    await page.getByRole('combobox', { name: 'Explain event' }).selectOption({ label: 'Shed door opens' });
    await shoot('Timeline', 'timeline-explained');
    await shoot('History of Gate camera', 'history-both-checks');
    await page.locator('#use-s9').uncheck();
    await shoot('History of Gate camera', 'history-one-check');
    await page.locator('#use-s9').check();
    await shoot('Why this window', 'why-it-changed');
    await page.locator('#use-s1').uncheck();
    await page.locator('#use-s6').uncheck();
    await page.locator('#use-s9').uncheck();
    await shoot('History of Gate camera', 'history-no-check');
    for (const id of ['s1', 's6', 's9']) await page.locator(`#use-${id}`).check();

    const form = page.getByRole('form', { name: 'Drift of Gate camera' });
    await form.getByLabel('By at most (seconds)').fill('5');
    await form.getByRole('button', { name: 'Save drift' }).click();
    await shoot('History of Gate camera', 'history-not-quite');
  }
  await page.close();
}
await browser.close();
await server.close();
