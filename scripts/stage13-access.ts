import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type Page } from '@playwright/test';
import { build, preview } from 'vite';

const out = process.env.OUT ?? 'docs/evidence/stage-13';
const shots = join(out, 'screenshots');
mkdirSync(shots, { recursive: true });
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chrome';
const axe = process.env.AXE ? readFileSync(process.env.AXE, 'utf8') : null;

const fixture = JSON.parse(readFileSync('tests/fixtures/v4-case.json', 'utf8'));
const misfiled = structuredClone(fixture);
const moved = misfiled.statements.find((s: { id: string }) => s.id === 's7');
delete moved.relation.epoch;
moved.description = moved.description.replace('camera after', 'camera before');
/** Names and wording as long as they may be, with no spaces to break at. */
const long = {
  format: 'whenabouts',
  version: 2,
  events: [
    { id: 'e1', name: 'A'.repeat(80) },
    { id: 'e2', name: 'The second van with the very long name leaves the north loading bay' },
  ],
  clocks: [{ id: 'c1', name: 'Z'.repeat(80) }],
  statements: [
    ['w'.repeat(200), { kind: 'at', event: 'e1', time: 540 }],
    ['It was ten', { kind: 'at', event: 'e1', time: 600 }],
    ['Seen on the camera', { kind: 'reading', event: 'e2', clock: 'c1', shown: 700, early: 0, late: 1 }],
  ].map(([description, relation], i) => ({ id: `s${i + 1}`, description, relation, enabled: true, origin: 'user' })),
};

await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4329, strictPort: true, host: '127.0.0.1' } });
const url = 'http://127.0.0.1:4329';
const browser =
  engine === 'webkit' ? await webkit.launch({ executablePath: process.env.WEBKIT }) : await chromium.launch({ channel: 'chrome' });

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).first();
const load = async (page: Page, network: object) => {
  await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), JSON.stringify(network));
  await page.reload();
};
const openAll = async (page: Page) => {
  // Outer parts first: opening one draws what is inside it.
  for (let pass = 0; pass < 2; pass++) {
    for (const summary of await page.locator('details:not([open]) > summary').all()) {
      if (await summary.isVisible()) await summary.click();
    }
  }
};

const STATES: [string, (page: Page) => Promise<unknown>][] = [
  ['start', async () => {}],
  ['explained-and-editing', async (p) => {
    await button(p, /lantern festival/).click();
    await button(p, 'Explain Fireworks').click();
    await button(p, 'Edit statement s6').click();
  }],
  ['contradiction', (p) => button(p, /missing teapot/).click()],
  ['preview-and-why', async (p) => {
    await button(p, /missing teapot/).click();
    await button(p, 'Explore possible mistakes').click();
    await button(p, 'Preview without s2').click();
    await button(p, 'Why? Alarm raised').click();
    await openAll(p);
  }],
  ['reset-contradiction', (p) => load(p, misfiled)],
  ['reset-preview-and-why', async (p) => {
    await load(p, misfiled);
    await button(p, 'Explore possible mistakes').click();
    await button(p, 'Preview without s7').click();
    await button(p, 'Why? Door opens').click();
    await openAll(p);
  }],
  ['reset-preview-still-contradicted', async (p) => {
    await load(p, misfiled);
    await button(p, 'Explore possible mistakes').click();
    await button(p, 'Preview without s2').click();
    await button(p, 'Why? Camera put right').click();
    await openAll(p);
  }],
  ['reset-clock-inspected', async (p) => {
    await load(p, fixture);
    await button(p, 'Inspect clock Gate camera').click();
    await openAll(p);
  }],
  ['reset-form', async (p) => {
    await load(p, fixture);
    await button(p, 'Inspect clock Gate camera').click();
    await button(p, 'Add another reset').click();
  }],
  ['reset-removal', async (p) => {
    await load(p, fixture);
    await button(p, 'Inspect clock Gate camera').click();
    await button(p, /^Remove the reset/).click();
  }],
  ['fixed-clocks', async (p) => {
    await button(p, /model railway/).click();
    await button(p, 'Explain Express derails').click();
    await button(p, 'Inspect clock Hall camera').click();
    await openAll(p);
  }],
  ['drifting-clock', async (p) => {
    await button(p, /prize marrow/).click();
    await button(p, /^Inspect clock/).click();
    await openAll(p);
  }],
  ['import-refused', async (p) => {
    await p.locator('#import').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
    await p.getByRole('alert').waitFor();
  }],
  ['longest-names', async (p) => {
    await load(p, long);
    await button(p, 'Explore possible mistakes').click();
    await button(p, 'Preview without s2').click();
    await p.getByRole('button', { name: /^Why\? / }).first().click();
    await openAll(p);
  }],
];

/** What sticks out, is cut off, or is too small to touch. */
const layout = (page: Page, touch: boolean) =>
  page.evaluate((touch) => {
    const width = document.documentElement.clientWidth;
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${e.getAttribute('class') ? `.${e.getAttribute('class')}` : ''} "${(e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50)}"`;
    const visible = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.sr-only');
    const scroller = (e: Element) => {
      for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth + 1) return n;
      }
      return null;
    };
    const found: string[] = [];
    if (document.documentElement.scrollWidth > width) found.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${width}`);
    const all = [...document.querySelectorAll('body *')].filter(visible);
    for (const e of all) {
      if (e.closest('svg') && e.tagName !== 'svg') continue;
      const box = e.getBoundingClientRect();
      if ((box.right > width + 1 || box.left < -1) && !scroller(e)) found.push(`outside the window: ${name(e)}`);
      const style = getComputedStyle(e);
      // A field holding more text than it shows scrolls with its own caret.
      if (/hidden|clip/.test(style.overflowX) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 1 && !e.matches('input, textarea, select')) found.push(`cut off: ${name(e)}`);
      if (/auto|scroll/.test(style.overflowX) && e.scrollWidth > e.clientWidth + 1 && !e.matches('input, textarea, select')) {
        found.push(`scrolls sideways inside: ${name(e)} ${e.scrollWidth}>${e.clientWidth} focusable=${(e as HTMLElement).tabIndex >= 0}`);
      }
    }
    for (const text of document.querySelectorAll('svg text')) {
      if (!visible(text) || !text.textContent?.trim()) continue;
      const box = text.getBoundingClientRect();
      const frame = text.closest('svg')!.getBoundingClientRect();
      const clips = getComputedStyle(text.closest('svg')!).overflow !== 'visible';
      if ((clips && (box.left < frame.left - 1 || box.right > frame.right + 1)) || box.left < -1 || box.right > width + 1) {
        found.push(`chart label cut off: "${text.textContent.trim()}" in ${name(text.closest('svg')!)}`);
      }
    }
    if (touch) {
      for (const e of all.filter((e) => e.matches('button, a[href], input, select, summary, [role="slider"], label.file'))) {
        // A link in running text is measured by its line, which WCAG allows.
        if (e.matches('a[href]') && getComputedStyle(e).display === 'inline') continue;
        const target = e.matches('input[type="checkbox"], input[type="radio"]') ? (e.closest('label') ?? e) : e;
        if (e.matches('input[type="file"]')) continue;
        const box = target.getBoundingClientRect();
        if (box.width < 24 || box.height < 24) found.push(`touch target ${Math.round(box.width)}x${Math.round(box.height)}: ${name(e)}`);
      }
    }
    return found;
  }, touch);

/** Tabs through the page; each stop has to show where it is and be named. */
async function keyboard(page: Page) {
  // Tabbing carries on from the last thing clicked unless it is moved to the top.
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
    window.scrollTo(0, 0);
  });
  const seen = new Set<string>();
  const problems: string[] = [];
  for (let i = 0; i < 500; i++) {
    await page.keyboard.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
    // WebKit scrolls a field into view a moment after focus reaches it.
    await page.waitForFunction(() => {
      const box = document.activeElement?.getBoundingClientRect();
      return !box || (box.bottom > 0 && box.top < innerHeight);
    }, undefined, { timeout: 1000 }).catch(() => {});
    const stop = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e || e === document.body) return null;
      if (!e.dataset.stop) e.dataset.stop = String(Math.random());
      const shown = (n: Element) => {
        const s = getComputedStyle(n);
        return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
      };
      // A name on the timeline is ringed by the box drawn behind it.
      const boxed = e.matches('g.row-name') && getComputedStyle(e.querySelector('.hit')!).stroke !== 'none';
      const ring = boxed || shown(e) || (e.matches('input[type="file"]') && shown(e.closest('label')!)) || e.matches('input[type="range"], [role="slider"]');
      const box = e.getBoundingClientRect();
      return { id: e.dataset.stop, what: `${e.tagName} ${e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 40) || e.id}`, ring, offscreen: box.bottom <= 0 || box.top >= innerHeight };
    });
    if (!stop) break;
    if (seen.has(stop.id!)) break;
    seen.add(stop.id!);
    if (!stop.ring) problems.push(`no visible focus: ${stop.what}`);
    if (stop.offscreen) problems.push(`focus off screen: ${stop.what}`);
  }
  return { stops: seen.size, problems };
}

const audit = (page: Page) =>
  page.evaluate(async (source) => {
    // Through the debugger, so the page's security policy stays as it is.
    (0, eval)(source);
    const result = await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: string[] }[] }[]; passes: unknown[] }> } }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return {
      passes: result.passes.length,
      violations: result.violations.map((v) => `${v.impact} ${v.id}: ${v.help} [${v.nodes.length}] e.g. ${v.nodes[0]!.target.join(' ')}`),
    };
  }, axe!);

const report: string[] = [`Engine: ${engine} ${browser.version()}. axe-core: ${axe ? axe.match(/axe v([\d.]+)/)?.[1] ?? 'yes' : 'not run'}.`];
let failures = 0;
for (const width of [320, 375, 430, 1200]) {
  const touch = width < 600;
  for (const [label, arrange] of STATES) {
    const context = await browser.newContext({
      viewport: { width, height: touch ? 740 : 900 },
      hasTouch: touch,
      // Firefox aside, both engines take this; it turns the pointer coarse.
      isMobile: touch,
    });
    // tsx names inner functions with a helper that the page does not have.
    await context.addInitScript({ content: 'globalThis.__name = (fn) => fn;' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
    page.setDefaultTimeout(8000);
    await page.goto(url);
    // A control that cannot be tapped is a finding, not the end of the run.
    const stuck: string[] = [];
    await arrange(page).catch((e: Error) => stuck.push(`could not finish: ${e.message.split('\n').slice(0, 2).join(' ')}`));
    await page.mouse.move(0, 0);
    await page.waitForTimeout(250);
    const found = [...stuck, ...(await layout(page, touch))];
    let extra = '';
    if (axe && (width === 320 || width === 1200)) {
      const result = await audit(page);
      found.push(...result.violations.map((v) => `axe ${v}`));
      extra += ` axe rules passed: ${result.passes}.`;
    }
    if (width === 1200 || width === 320) {
      const tabbed = await keyboard(page);
      found.push(...tabbed.problems);
      extra += ` keyboard stops: ${tabbed.stops}.`;
    }
    found.push(...errors);
    if (engine === 'chrome' && touch) await page.screenshot({ path: join(shots, `${label}-${width}.png`), fullPage: true });
    failures += found.length;
    report.push(`\n## ${label} at ${width}px: ${found.length === 0 ? 'nothing found' : `${found.length} found`}.${extra}`, ...[...new Set(found)].slice(0, 40));
    await context.close();
  }
}
report.push(`\nStates: ${STATES.length}. Findings in all: ${failures}.`);
writeFileSync(join(out, `access-${engine}.txt`), report.join('\n') + '\n');
console.log(report.join('\n'));
await browser.close();
await server.close();
