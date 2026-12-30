import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { chromium, webkit, type Browser, type Page } from '@playwright/test';
import { build, preview } from 'vite';
import { parseJson, serialise } from '../src/persistence/schema';
import { whatIfCases } from './what-if-cases';

await build({ logLevel: 'silent' });
const server = await preview({ preview: { port: 4327, strictPort: true, host: '127.0.0.1' } });
const browsers: [string, Browser][] = [['Chrome', await chromium.launch({ channel: 'chrome' })]];
const other = process.env.WEBKIT;
if (other) browsers.push(['WebKit', await webkit.launch(other === '1' ? {} : { executablePath: other })]);

/** Milliseconds to the first paint after a click, and to the paint that shows what was waited for. */
const click = (page: Page, selector: string, until: string) =>
  page.evaluate(
    async ({ selector, until }) => {
      // No named functions in here: the loader would wrap them in a helper the page lacks.
      const start = performance.now();
      document.querySelector<HTMLElement>(selector)!.click();
      let first = 0;
      do {
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        first ||= performance.now() - start;
      } while (!document.querySelector(until));
      return [first, performance.now() - start] as const;
    },
    { selector, until },
  );

const median = (samples: number[]) => samples.sort((a, b) => a - b)[samples.length >> 1]!.toFixed(0);
const shown = (id: string) => `[aria-label="What if ${id} were wrong"] [data-testid="outcome"]`;

const columns = ['browser', 'case', 'open the list', 'preview: first paint', 'preview: result', 'another preview', 'back to the first', 'switch off'];
const rows: string[] = [];
const cases = whatIfCases().filter((c) => !/at odds/.test(c.label));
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
      const explore = page.getByRole('button', { name: 'See what is in question, and why' }).first();
      await explore.evaluate((e) => e.setAttribute('id', 'explore'));
      samples[0]!.push((await click(page, '#explore', '#what-if'))[1]);
      const ids = await page.locator('.suspects button').evaluateAll((all) => all.map((b) => b.id.replace('preview-', '')));
      const [a, b] = [ids[0]!, ids[1]!];
      const [first, result] = await click(page, `#preview-${a}`, shown(a));
      samples[1]!.push(first);
      samples[2]!.push(result);
      samples[3]!.push((await click(page, `#preview-${b}`, shown(b)))[1]);
      samples[4]!.push((await click(page, `#preview-${a}`, shown(a)))[1]);
      samples[5]!.push((await click(page, '.supposing button.suppose', '#what-if-applied'))[1]);
      await page.close();
    }
    rows.push(`| ${name} | ${label} | ${samples.map(median).join(' | ')} |`);
  }
}
for (const [, browser] of browsers) await browser.close();
await server.close();

const header = `Milliseconds from click to paint, median of three page loads. A paint is a frame, so about 16 ms is the least that can be seen here. ${os.cpus()[0]!.model}, load average ${os.loadavg()[0]!.toFixed(1)}.`;
const table = [`| ${columns.join(' | ')} |`, `|${columns.map(() => '---').join('|')}|`, ...rows].join('\n');
console.log(`${header}\n\n${table}`);
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../docs/evidence/stage-11/performance-screen.md', import.meta.url), `# Screen timings for what-if previews\n\n${header}\n\n${table}\n`);
}
