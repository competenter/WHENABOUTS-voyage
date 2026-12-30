import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';

const out = 'docs/evidence/stage-11/screenshots';
mkdirSync(out, { recursive: true });
const wrongSide = JSON.parse(readFileSync('tests/fixtures/v4-case.json', 'utf8'));
const moved = wrongSide.statements.find((s: { id: string }) => s.id === 's7');
delete moved.relation.epoch;
moved.description = moved.description.replace('camera after', 'camera before');
const misfiled = JSON.stringify(wrongSide);
const gap = (id: string, reference: string, target: string, minutes: number) => ({
  id,
  description: `${id}: ${minutes} minutes apart`,
  relation: { kind: 'difference', reference, target, min: minutes, max: minutes },
  enabled: true,
  origin: 'user',
});
const twice = JSON.stringify({
  format: 'whenabouts',
  version: 2,
  events: ['Door', 'Bell', 'Kettle', 'Cup'].map((name, i) => ({ id: `e${i + 1}`, name })),
  clocks: [],
  statements: [gap('s1', 'e1', 'e2', 5), gap('s2', 'e1', 'e2', 9), gap('s3', 'e3', 'e4', 2), gap('s4', 'e3', 'e4', 7)],
});

await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4329, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

for (const [label, width, height] of [['desktop', 1200, 900], ['phone', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500 });
  await page.goto('http://127.0.0.1:4329');
  const region = (name: string) => page.getByRole('region', { name, exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const panel = region('Possible mistakes');
  const shot = (name: string) => `${out}/${name}-${label}.png`;
  const load = async (text: string) => {
    await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), text);
    await page.reload();
  };

  // 1. The sample with a contradiction, before anything is opened.
  await page.getByRole('button', { name: /missing teapot/ }).click();
  await region('Contradictions').screenshot({ path: shot('1-contradiction') });
  // 2. What is under suspicion.
  await button('Explore possible mistakes').click();
  await panel.screenshot({ path: shot('2-suspects') });
  // 3. One preview, in a case with no clock times.
  await button('Preview without s1').click();
  await region('What if s1 were wrong').getByTestId('outcome').waitFor();
  await region('What if s1 were wrong').screenshot({ path: shot('3-preview-gaps') });
  // 4. Applied, with the way back.
  await button('Switch off s1 in my case').click();
  await panel.screenshot({ path: shot('4-applied') });

  // 5. Two separate mistakes.
  await load(twice);
  await button('Explore possible mistakes').click();
  await button('Preview without s1').click();
  await region('What if s1 were wrong').getByTestId('outcome').waitFor();
  await region('What if s1 were wrong').screenshot({ path: shot('5-still-contradicts') });

  // 6. A reading filed on the wrong side of a reset.
  await load(misfiled);
  await button('Inspect clock Gate camera').click();
  await region('Clocks').screenshot({ path: shot('6-from-the-clock') });
  await region('Clocks').getByRole('button', { name: 'Explore possible mistakes' }).click();
  await panel.screenshot({ path: shot('7-reset-suspects') });
  await button('Preview without s7').click();
  await region('What if s7 were wrong').getByTestId('outcome').waitFor();
  await region('What if s7 were wrong').screenshot({ path: shot('8-reset-preview') });
  await button('Preview without s2').click();
  await region('What if s2 were wrong').getByTestId('outcome').waitFor();
  await region('What if s2 were wrong').screenshot({ path: shot('9-less-precise') });
  await page.close();
}
await browser.close();
await server.close();
