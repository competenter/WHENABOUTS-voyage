import { chromium, type Page } from '@playwright/test';
import { build, preview } from 'vite';
import { explain, tab } from '../e2e/pages';

await build({ logLevel: 'silent' });
const server = await preview({ preview: { port: 4324, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

function network(count: number, drifts: boolean, checked: boolean) {
  const n = 200;
  const ahead = (k: number) => (k % 21) - 10;
  const relations: object[] = [{ kind: 'at', event: 'e0', time: 0 }];
  for (let i = 1; i < n; i++) relations.push({ kind: 'between', reference: `e${i - 1}`, target: `e${i}`, min: 30, max: 60 });
  for (let k = 0; checked && k < count; k++) {
    relations.push({ kind: 'calibration', clock: `c${k}`, shown: 100 + ahead(k), early: 0, late: 1, min: 100, max: 100 });
  }
  for (let i = 0; relations.length < 2000; i++) {
    const a = (i * 37) % n;
    if (i % 5 < 2) relations.push({ kind: 'reading', event: `e${a}`, clock: `c${i % count}`, shown: a * 43 + ahead(i % count), early: 0, late: 1 });
    else if (a < 190) relations.push({ kind: 'between', reference: `e${a}`, target: `e${a + 1 + (i % 9)}`, min: 0, max: 1000 });
  }
  return {
    format: 'whenabouts',
    version: drifts ? 3 : 2,
    events: Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: `Event ${i}` })),
    clocks: Array.from({ length: count }, (_, k) => ({ id: `c${k}`, name: `Clock ${k}`, ...(drifts && { drift: { seconds: 30, per: 'day' } }) })),
    statements: relations.map((relation, i) => ({ id: `s${i + 1}`, description: `statement ${i + 1}`, relation, enabled: true, origin: 'user' })),
  };
}

async function median(page: Page, selector: string, key: string | null = null, runs = 9) {
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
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
  return samples.sort((a, b) => a - b)[runs >> 1]!.toFixed(0);
}

const columns = ['clocks', 'toggle a statement', 'drag one minute', 'toggle, explanation open', 'open or close a clock', 'toggle, clock open', 'show every row'];
console.log(`Milliseconds.\n\n| ${columns.join(' | ')} |\n|${columns.map(() => '---').join('|')}|`);
for (const checked of [true, false]) {
  for (const count of checked ? [1, 5, 20] : [1, 20]) {
    for (const drifts of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto('http://127.0.0.1:4324');
      await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), JSON.stringify(network(count, drifts, checked)));
      await page.reload();
      const checkbox = '#use-s2';
      await page.locator(checkbox).waitFor();
      const cells = [await median(page, checkbox), await median(page, '[aria-label="Time of Event 100"]', 'ArrowRight')];
      await explain(page, 'Event 199');
      cells.push(await median(page, checkbox));
      await tab(page, 'Clocks');
      cells.push(await median(page, '#open-clock-c0'));
      if (!(await page.getByRole('group', { name: 'About Clock 0' }).isVisible())) throw new Error('expected the clock to be open');
      await tab(page, 'Statements');
      cells.push(await median(page, checkbox));
      const more = page.getByRole('button', { name: /^Show all \d+/ });
      if (await more.count()) await more.evaluate((e) => e.setAttribute('id', 'more'));
      cells.push((await more.count()) ? await median(page, '#more', null, 1) : '–');
      console.log(`| ${count} ${drifts ? 'drifting' : 'fixed'}${checked ? '' : ', no checks'} | ${cells.join(' | ')} |`);
      await page.close();
    }
  }
}
await browser.close();
await server.close();
