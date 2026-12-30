import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { chromium, webkit, type Browser, type Page } from '@playwright/test';
import { build, preview } from 'vite';
import { parseJson, serialise } from '../src/persistence/schema';
import { longChain, whatIfCases } from './what-if-cases';

await build({ logLevel: 'silent' });
const server = await preview({ preview: { port: 4327, strictPort: true, host: '127.0.0.1' } });
const browsers: [string, Browser][] = [['Chrome', await chromium.launch({ channel: 'chrome' })]];
const other = process.env.WEBKIT;
if (other) browsers.push(['WebKit', await webkit.launch(other === '1' ? {} : { executablePath: other })]);

/** Milliseconds from a click to the paint that shows what was waited for. */
const click = (page: Page, selector: string, until: string) =>
  page.evaluate(
    async ({ selector, until }) => {
      // No named functions in here: the loader would wrap them in a helper the page lacks.
      const start = performance.now();
      document.querySelector<HTMLElement>(selector)!.click();
      do {
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        if (performance.now() - start > 60_000) throw new Error(`never shown: ${until}`);
      } while (!document.querySelector(until));
      return performance.now() - start;
    },
    { selector, until },
  );

const median = (samples: number[]) => (samples.length === 0 ? '—' : samples.sort((a, b) => a - b)[samples.length >> 1]!.toFixed(0));
const shown = (id: string) => `[aria-label="What if ${id} were wrong"] [data-testid="outcome"]`;
const COLUMN = '.explanation .column.hyp';

const columns = ['browser', 'case', 'preview', 'open an explanation', 'expand a chain', 'close and reopen', 'another suspect, left open'];
const rows: string[] = [];
const cases = [...whatIfCases().filter((c) => !/at odds/.test(c.label)), longChain()];
for (const [name, browser] of browsers) {
  for (const { label, network } of cases) {
    console.error(`${name}: ${label}`);
    const text = serialise(network);
    const parsed = parseJson(text);
    if (!parsed.ok) throw new Error(parsed.error);
    const samples: number[][] = columns.slice(2).map(() => []);
    for (let run = 0; run < 3; run++) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto('http://127.0.0.1:4327');
      await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), text);
      await page.reload();
      await page.getByRole('button', { name: 'See what is in question, and why' }).first().click();
      const ids = await page.locator('.suspects button').evaluateAll((all) => all.map((b) => b.id.replace('preview-', '')));
      // The statement put in to spoil the case, where it can be picked out, so that there are chains to explain.
      const a = ids.includes('w0') ? 'w0' : ids[0]!;
      const b = ids.find((id) => id !== a)!;
      samples[0]!.push(await click(page, `#preview-${a}`, shown(a)));
      const toggle = page.locator('.events .why-toggle').first();
      const key = (await toggle.getAttribute('id'))!;
      samples[1]!.push(await click(page, `#${key}`, COLUMN));
      const chain = `${COLUMN} details summary`;
      if ((await page.locator(chain, { hasText: 'Why' }).count()) > 0) {
        samples[2]!.push(await click(page, chain, `${COLUMN} details[open] > summary ~ *`));
      }
      await page.locator(`#${key}`).click();
      samples[3]!.push(await click(page, `#${key}`, `${COLUMN} .column-window`));
      samples[4]!.push(await click(page, `#preview-${b}`, shown(b)));
      await page.close();
    }
    rows.push(`| ${name} | ${label} | ${samples.map(median).join(' | ')} |`);
  }
}
for (const [, browser] of browsers) await browser.close();
await server.close();

const header = `Milliseconds from click to paint, median of three page loads. A paint is a frame, so about 16 ms is the least that can be seen here. ${os.cpus()[0]!.model}, load average ${os.loadavg()[0]!.toFixed(1)}. The explanation opened is that of the first changed event; a dash means the what-if gave it no chain to expand.`;
const table = [`| ${columns.join(' | ')} |`, `|${columns.map(() => '---').join('|')}|`, ...rows].join('\n');
console.log(`${header}\n\n${table}`);
if (process.argv.includes('--write')) {
  mkdirSync(new URL('../docs/evidence/stage-12/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../docs/evidence/stage-12/performance-screen.md', import.meta.url), `# Screen timings for explanations\n\n${header}\n\n${table}\n`);
}
