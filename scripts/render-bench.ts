import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { explain, inspect, tab } from '../e2e/pages';

const root = process.argv[2] ?? process.cwd();
await build({ root, logLevel: 'silent', configFile: `${root}/vite.config.ts` });
const server = await preview({
  root,
  configFile: `${root}/vite.config.ts`,
  preview: { port: 4320, strictPort: true, host: '127.0.0.1' },
});
const browser = await chromium.launch({ channel: 'chrome' });

/** A chain with shortcuts, anchored at one end. */
function network(n: number) {
  const events = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: `Event ${i}` }));
  const relations: object[] = [{ kind: 'at', event: 'e0', time: 0 }];
  for (let i = 1; i < n; i++) relations.push({ kind: 'between', reference: `e${i - 1}`, target: `e${i}`, min: 1, max: 30 });
  for (let i = 0; i + 7 < n; i += 2) {
    relations.push({ kind: 'between', reference: `e${i}`, target: `e${i + 7}`, min: 7, max: 180 });
  }
  const statements = relations.map((relation, i) => ({ id: `s${i + 1}`, description: `statement ${i + 1}`, relation, enabled: true, origin: 'user' }));
  // Fill to the statement limit in the largest case, with wide ranges that bind nothing.
  for (let i = 0; n === 200 && statements.length < 2000; i++) {
    const [a, b] = [i % 190, (i % 190) + 1 + (i % 9)];
    statements.push({ id: `s${statements.length + 1}`, description: 'loose', enabled: true, origin: 'user', relation: { kind: 'between', reference: `e${a}`, target: `e${b}`, min: 0, max: 10_000 } });
  }
  return { format: 'whenabouts', version: 1, events, statements };
}

/**
 * The same case with clocks: each has an offset, and every other loose statement
 * becomes a reading. Event i really happens at minute 10i, so it all agrees.
 */
function clockNetwork(n: number, count: number, bad: boolean) {
  const base = network(n);
  const ahead = (k: number) => k - 10;
  const clocks = Array.from({ length: count }, (_, k) => ({ id: `c${k}`, name: `Clock ${k}` }));
  const statement = (id: string, relation: object) => ({ id, description: 'clock', enabled: true, origin: 'user', relation });
  let reading = 0;
  const statements = base.statements.map((s) => {
    if (s.description !== 'loose' || Number(s.id.slice(1)) % 2 !== 0 || Number(s.id.slice(1)) > 2000 - count - 2) return s;
    const k = reading % count;
    const e = reading++ % n;
    return statement(s.id, { kind: 'reading', event: `e${e}`, clock: `c${k}`, shown: e * 10 + ahead(k), early: 0, late: 1 });
  });
  const offsets = clocks.map((c, k) => statement(`o${k}`, { kind: 'offset', clock: c.id, min: ahead(k) - 3, max: ahead(k) + 3 }));
  if (bad) offsets.push(statement('wrong', { kind: 'offset', clock: 'c0', min: 100, max: 101 }));
  return { ...base, version: 2, clocks, statements: [...statements.slice(0, 2000 - offsets.length), ...offsets] };
}

console.log('| events | toggle a statement ms | drag one minute ms | toggle with an explanation open ms |\n|---|---|---|---|');
for (const n of [25, 100, 200]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto('http://127.0.0.1:4320');
  await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), JSON.stringify(network(n)));
  await page.reload();
  await page.locator('#use-s2').waitFor();

  const median = async (selector: string, key: string | null) => {
    const samples: number[] = [];
    for (let i = 0; i < 15; i++) {
      samples.push(
        await page.evaluate(
          async ([selector, key]) => {
            const element = document.querySelector<HTMLElement>(selector!)!;
            element.focus({ preventScroll: true });
            const start = performance.now();
            if (key) element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            else element.click();
            await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
            return performance.now() - start;
          },
          [selector, key] as const,
        ),
      );
    }
    return samples.sort((a, b) => a - b)[7]!.toFixed(1);
  };

  const checkbox = '#use-s2';
  const toggle = await median(checkbox, null);
  const drag = await median(`[aria-label="Time of Event ${n >> 1}"]`, 'ArrowRight');
  // The last event's bound runs through many statements, each with a what-if.
  await explain(page, `Event ${n - 1}`);
  const explaining = await median(checkbox, null);
  console.log(`| ${n} | ${toggle} | ${drag} | ${explaining} |`);
  await page.close();
}

console.log('\n| 200 events, 2000 statements | toggle a statement ms | drag one minute ms | toggle with an explanation open ms | toggle with a clock open instead ms |\n|---|---|---|---|---|');
for (const [label, count, bad] of [['5 clocks', 5, false], ['20 clocks', 20, false], ['20 clocks, one inconsistent', 20, true]] as const) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto('http://127.0.0.1:4320');
  await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), JSON.stringify(clockNetwork(200, count, bad)));
  await page.reload();
  await page.locator('#use-s2').waitFor();

  const median = async (selector: string, key: string | null) => {
    const samples: number[] = [];
    for (let i = 0; i < 15; i++) {
      samples.push(
        await page.evaluate(
          async ([selector, key]) => {
            const element = document.querySelector<HTMLElement>(selector!)!;
            element.focus({ preventScroll: true });
            const start = performance.now();
            if (key) element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            else element.click();
            await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
            return performance.now() - start;
          },
          [selector, key] as const,
        ),
      );
    }
    return samples.sort((a, b) => a - b)[7]!.toFixed(1);
  };

  const checkbox = '#use-s2';
  const toggle = await median(checkbox, null);
  const drag = await median(`[aria-label="Time of Event 100"]`, 'ArrowRight');
  await explain(page, 'Event 199');
  const explaining = await median(checkbox, null);
  await inspect(page, 'Clock 1');
  await tab(page, 'Statements');
  const inspecting = await median(checkbox, null);
  console.log(`| ${label} | ${toggle} | ${drag} | ${explaining} | ${inspecting} |`);
  await page.close();
}

await browser.close();
await server.close();
