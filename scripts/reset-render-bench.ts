import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { chromium, type Page } from '@playwright/test';
import { build, preview } from 'vite';
import { parseJson, serialise } from '../src/persistence/schema';
import { tab } from '../e2e/pages';
import { AT_LIMITS, generate, shape } from './reset-cases';

await build({ logLevel: 'silent' });
const server = await preview({ preview: { port: 4326, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome' });

async function median(page: Page, selector: string, runs = 9) {
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    samples.push(
      await page.evaluate(async (selector) => {
        const element = document.querySelector<HTMLElement>(selector)!;
        element.focus({ preventScroll: true });
        const start = performance.now();
        element.click();
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        return performance.now() - start;
      }, selector),
    );
  }
  return samples.sort((a, b) => a - b)[runs >> 1]!.toFixed(0);
}

const columns = ['clocks', 'resets each', 'error', 'toggle a statement', 'open or close the clock', 'toggle, clock open', 'remove preview', 'open the reset form'];
const rows: string[] = [];
// The first two have no resets, to show what a case of this size costs without them.
for (const size of [shape(200, 2000, 5, 0), shape(200, 2000, 1, 0), ...AT_LIMITS]) {
  for (const drift of [false, true]) {
    const text = serialise(generate({ ...size, drift }).network);
    const parsed = parseJson(text);
    if (!parsed.ok) throw new Error(parsed.error);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto('http://127.0.0.1:4326');
    await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), text);
    await page.reload();
    const checkbox = '#use-s2';
    await page.locator(checkbox).waitFor();
    const cells = [await median(page, checkbox)];
    await tab(page, 'Clocks');
    cells.push(await median(page, '#open-clock-c0'));
    if (!(await page.getByRole('group', { name: 'About c0' }).isVisible())) throw new Error('expected the clock to be open');
    await tab(page, 'Statements');
    cells.push(await median(page, checkbox));
    // One run each: a second click on either finds it already open.
    if (size.resets === 0) cells.push('–', '–');
    else {
      await page.getByRole('button', { name: /^Remove the reset at/ }).first().evaluate((e) => e.setAttribute('id', 'remove'));
      cells.push(await median(page, '#remove', 1));
      await page.getByRole('button', { name: 'Add another reset' }).evaluate((e) => e.setAttribute('id', 'add'));
      cells.push(await median(page, '#add', 1));
    }
    rows.push(`| ${size.clocks} | ${size.resets} | ${drift ? 'drifts' : 'constant'} | ${cells.join(' | ')} |`);
    await page.close();
  }
}
await browser.close();
await server.close();

const header = `Milliseconds from click to the next paint in Chrome, median of nine (one for the last two columns). 200 events and 2,000 statements, without resets and with 100 resets and about 100 checks. ${os.cpus()[0]!.model}, load average ${os.loadavg()[0]!.toFixed(1)}.`;
const table = [`| ${columns.join(' | ')} |`, `|${columns.map(() => '---').join('|')}|`, ...rows].join('\n');
console.log(`${header}\n\n${table}`);
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../docs/evidence/stage-10/performance-screen.md', import.meta.url), `# Screen timings at the reset limits\n\n${header}\n\n${table}\n`);
}
