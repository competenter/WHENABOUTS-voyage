import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, type Locator } from '@playwright/test';
import { build, preview } from 'vite';

const out = 'docs/evidence/stage-12/screenshots';
mkdirSync(out, { recursive: true });
const wrongSide = JSON.parse(readFileSync('tests/fixtures/v4-case.json', 'utf8'));
const moved = wrongSide.statements.find((s: { id: string }) => s.id === 's7');
delete moved.relation.epoch;
moved.description = moved.description.replace('camera after', 'camera before');
const misfiled = JSON.stringify(wrongSide);

const statements = (...all: [string, object][]) =>
  all.map(([description, relation], i) => ({ id: `s${i + 1}`, description, relation, enabled: true, origin: 'user' }));
const events = (...names: string[]) => names.map((name, i) => ({ id: `e${i + 1}`, name }));
const gap = (reference: string, target: string, min: number, max: number) => ({ kind: 'difference', reference, target, min, max });
const file = (names: string[], clocks: object[], said: [string, object][]) =>
  JSON.stringify({ format: 'whenabouts', version: 4, events: events(...names), clocks, statements: statements(...said) });

const bell = file(['Door', 'Bell', 'Cup'], [], [
  ['The door was at nine sharp', { kind: 'at', event: 'e1', time: 540 }],
  ['The bell was ten minutes after the door', gap('e1', 'e2', 10, 10)],
  ['I heard the bell at noon', { kind: 'at', event: 'e2', time: 720 }],
  ['The cup broke five to twenty minutes after the bell', gap('e2', 'e3', 5, 20)],
]);
const drifting = file(['Door'], [{ id: 'c1', name: 'Hall camera', drift: { seconds: 30, per: 'day' } }], [
  ['Checked at nine', { kind: 'calibration', clock: 'c1', shown: 544, early: 0, late: 1, min: 540, max: 540 }],
  ['The door on the hall camera', { kind: 'reading', event: 'e1', clock: 'c1', shown: 1274, early: 0, late: 1 }],
  ['I saw the door at eight', { kind: 'at', event: 'e1', time: 1200 }],
]);

await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4329, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

for (const [label, width, height] of [['desktop', 1200, 900], ['phone', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500 });
  await page.goto('http://127.0.0.1:4329');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const shot = (target: Locator, name: string) => target.screenshot({ path: `${out}/${name}-${label}.png` });
  const load = async (text: string) => {
    await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), text);
    await page.reload();
    await button('Explore possible mistakes').first().click();
  };
  const why = (event: string) => page.getByRole('group', { name: `Why: ${event}`, exact: true });
  const column = (event: string, side: 'now' | 'then') =>
    why(event).getByRole('region', { name: side === 'now' ? 'Your case now' : /^What-if: without/ });
  const open = (event: string, side: 'now' | 'then', summary: string) =>
    column(event, side).locator('summary', { hasText: summary }).click();

  await load(bell);
  await button('Preview without s3').click();
  await shot(page.getByRole('region', { name: 'What if s3 were wrong' }), '1-preview');
  await button('Why? Cup').click();
  await shot(why('Cup'), '2-why-closed');
  await open('Cup', 'then', 'earliest');
  await shot(why('Cup'), '3-earliest');
  await button('Preview without s1').click();
  await column('Cup', 'then').waitFor();
  await shot(why('Cup'), '4-another-suspect');

  await load(drifting);
  await button('Preview without s3').click();
  await button('Why? Door').click();
  await open('Door', 'then', 'latest');
  await open('Door', 'then', 'Clock assumptions');
  await shot(why('Door'), '5-drift');

  await load(misfiled);
  await button('Preview without s7').click();
  await button('Why? Door opens').click();
  await open('Door opens', 'then', 'earliest');
  await open('Door opens', 'then', 'Resets');
  await open('Door opens', 'now', 'Not used here');
  await shot(why('Door opens'), '6-reset');
  await button('Why? Gate shuts').click();
  await shot(why('Gate shuts'), '7-no-time');
  await page.close();
}
await browser.close();
await server.close();
