import { expect, test, type Page } from '@playwright/test';
import {
  addClock,
  button,
  choose,
  compose,
  edit,
  explain,
  failOnPageErrors,
  grip,
  inspect,
  most,
  pane,
  sample,
  tab,
  timeline,
} from './helpers';

failOnPageErrors();

const STATES: [string, (page: Page) => Promise<void>][] = [
  ['the start screen', async () => {}],
  [
    'an explained event with an open editor',
    async (page) => {
      await sample(page, /lantern festival/);
      await explain(page, 'Fireworks');
      await most(await edit(page, 's6')).fill('40');
    },
  ],
  [
    'a refused rename',
    async (page) => {
      await sample(page, /lantern festival/);
      await tab(page, 'Events');
      await page.getByRole('button', { name: 'Rename event Fireworks' }).click();
      await page.getByRole('form', { name: 'Rename Fireworks' }).getByLabel('New name').fill('Gates open');
      await page.getByRole('form', { name: 'Rename Fireworks' }).getByRole('button', { name: 'Save' }).click();
    },
  ],
  ['unanchored groups', (page) => sample(page, /greenhouse/)],
  ['a contradiction', (page) => sample(page, /missing teapot/)],
  [
    'clocks, one of them open',
    async (page) => {
      await sample(page, /model railway/);
      await explain(page, 'Express derails');
      await inspect(page, 'Toy stall till');
    },
  ],
  [
    'a bad clock statement',
    async (page) => {
      await sample(page, /model railway/);
      const add = await compose(page);
      await choose(add, 'calibration');
      await add.getByRole('button', { name: 'Add statement' }).click();
    },
  ],
  [
    'a refused clock name',
    async (page) => {
      await sample(page, /model railway/);
      await addClock(page, 'Hall camera');
    },
  ],
  [
    'a what-if with one event explained',
    async (page) => {
      await sample(page, /model railway/);
      await button(page, 'Next').click();
      await button(page, 'What if s11?').click();
      await button(page, 'Why? Raffle drawn').click();
    },
  ],
  [
    'the table of times',
    async (page) => {
      await sample(page, /model railway/);
      await button(timeline(page), 'Table').click();
    },
  ],
  [
    'a help page',
    async (page) => {
      await sample(page, /greenhouse/);
      await button(timeline(page), 'How to read this').click();
    },
  ],
  ['the tutorial', async (page) => page.locator('#take-tutorial').click()],
];

/** Visible text whose colour is under 4.5:1 against what is behind it. */
const lowContrast = (page: Page) =>
  page.evaluate(() => {
    const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number);
    const luminance = ([r, g, b]: number[]) => {
      const channel = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
    };
    const behind = (element: Element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        const [r, g, b, a = 1] = rgb(getComputedStyle(node).backgroundColor);
        if (a > 0) return [r!, g!, b!];
      }
      return [255, 255, 255];
    };
    return [...document.querySelectorAll('body *')].flatMap((element) => {
      const text = [...element.childNodes].find((n) => n.nodeType === 3 && n.textContent!.trim())?.textContent?.trim();
      if (!text || element.closest('option, title, :disabled, .sr-only, .skip') || element.getClientRects().length === 0) return [];
      const style = getComputedStyle(element);
      const colour = rgb(element instanceof SVGElement ? style.fill : style.color);
      const [hi, lo] = [luminance(colour), luminance(behind(element))].sort((a, b) => b - a);
      const ratio = (hi! + 0.05) / (lo! + 0.05);
      return ratio < 4.5 ? [`${text} (${ratio.toFixed(2)})`] : [];
    });
  });

const unnamed = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, input, select, textarea, [role="button"], [role="slider"]')]
      .filter((element) => {
        const labels = (element as HTMLInputElement).labels;
        const name =
          element.getAttribute('aria-label') || element.textContent?.trim() || labels?.[0]?.textContent?.trim();
        return !name;
      })
      .map((element) => element.outerHTML.slice(0, 120)),
  );

for (const [label, arrange] of STATES) {
  test(`has named controls and readable text: ${label}`, async ({ page }) => {
    await arrange(page);
    await page.mouse.move(0, 0);
    expect(await unnamed(page)).toEqual([]);
    expect(await lowContrast(page)).toEqual([]);
  });

  for (const width of [320, 390, 768, 1100, 1200]) {
    test(`fits ${width}px without sideways scrolling: ${label}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await arrange(page);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
}

test('draws timeline text at its real size on a phone-width screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await sample(page, /lantern festival/);
  const scale = await page
    .locator('.event-row svg')
    .first()
    .evaluate((svg: SVGSVGElement) => svg.getBoundingClientRect().width / svg.width.baseVal.value);
  expect(scale).toBeCloseTo(1, 1);
});

test('edits a statement using only the keyboard', async ({ page }) => {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await page.getByRole('button', { name: 'Edit statement s2' }).focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('form', { name: 'Edit s2' });
  await expect(form.locator('[data-kind]')).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(most(form)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('15');
  await page.keyboard.press('Enter');
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId('window-e2')).toHaveText('Day 1 18:10 to Day 1 18:15');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });

  test('gives controls and timeline handles larger targets', async ({ page }) => {
    await sample(page, /lantern festival/);
    const height = async (name: string) =>
      (await page.getByRole('button', { name, exact: true }).first().boundingBox())!.height;
    expect(await height('Undo')).toBeGreaterThanOrEqual(44);
    await tab(page, 'Statements');
    expect(await height('Edit statement s1')).toBeGreaterThanOrEqual(44);
    await pane(page, 'timeline');
    const handle = (await grip(page, 'Drums start').boundingBox())!;
    expect(handle.width).toBeGreaterThanOrEqual(24);
  });
});

for (const width of [320, 375, 430]) {
  test(`fits ${width}px with long names and no known clock time`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const [first, second] = ['A'.repeat(80), 'B'.repeat(80)];
    const between = { kind: 'between', reference: 'e1', target: 'e2', min: 5, max: 9 };
    await page.evaluate((data) => localStorage.setItem('whenabouts.v1', data), JSON.stringify({
      format: 'whenabouts',
      version: 1,
      events: [{ id: 'e1', name: first }, { id: 'e2', name: second }],
      statements: [{ id: 's1', description: 'Apart', relation: between, enabled: true, origin: 'user' }],
    }));
    await page.reload();
    const list = timeline(page).getByLabel('Measured from');
    const fits = () => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await fits();
    await list.selectOption({ label: second });
    await expect(list).toHaveValue('e2');
    await fits();
    const box = (await list.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  });
}
