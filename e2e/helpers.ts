import { expect, test, type Locator, type Page } from '@playwright/test';

export * from './pages';

/**
 * A screenshot kept with the test results. Not in WebKit, where Playwright
 * injects a style to take it and the page's security policy rightly refuses.
 */
export async function shot(target: Page | Locator, name: string, options?: { fullPage: boolean }) {
  if (test.info().project.name === 'webkit') return;
  await target.screenshot({ path: test.info().outputPath(name), ...options });
}

/** Drags a timeline handle with the real mouse to a given minute. */
export async function dragTo(page: Page, handle: Locator, value: number, release = true) {
  await handle.scrollIntoViewIfNeeded();
  const lo = Number(await handle.getAttribute('aria-valuemin'));
  const hi = Number(await handle.getAttribute('aria-valuemax'));
  const svg = handle.locator('xpath=ancestor::*[local-name()="svg"]');
  const box = (await svg.boundingBox())!;
  const grip = (await handle.boundingBox())!;
  const y = grip.y + grip.height / 2;
  const left = Number(await svg.getAttribute('data-plot-left'));
  const right = Number(await svg.getAttribute('data-plot-right'));
  const x = box.x + left + ((value - lo) / (hi - lo)) * (box.width - left - right);
  await page.mouse.move(grip.x + grip.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  if (release) await page.mouse.up();
}

export const clock = (h: number, m: number) => h * 60 + m;

/** On a Mac, WebKit reaches buttons with Option+Tab unless full keyboard access is on. */
const tabKey = () => (test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab');

/** Presses Tab until the control has focus, and fails if it cannot be reached. */
export async function tabTo(page: Page, target: Locator, { back = false, limit = 150 } = {}) {
  const reached = () => target.evaluate((element) => element === document.activeElement);
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press(back ? `Shift+${tabKey()}` : tabKey());
    if (await reached()) return;
  }
  throw new Error(`Not reached in ${limit} presses of Tab: ${target}`);
}

/** Chooses from a focused list by its first letter, which steps through the options that share it. */
export async function pick(page: Page, list: Locator, option: string) {
  await expect(list).toBeFocused();
  const chosen = () => list.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]!.label);
  for (let i = 0; i < 12; i++) {
    if ((await chosen()) === option) return;
    await page.keyboard.press(option[0]!);
  }
  throw new Error(`Could not choose ${option} from the keyboard`);
}

/** Fails if any part of the page can only be reached by scrolling sideways. */
export const fits = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** Whether the middle of something, or of the part of it on screen, is really what is seen there. */
export const inView = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const seen = [...document.querySelectorAll(selector)].some((e) => {
      const box = e.getBoundingClientRect();
      const [top, bottom] = [Math.max(0, box.top), Math.min(innerHeight, box.bottom)];
      if (bottom - top < Math.min(16, box.height)) return false;
      const x = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2));
      for (let y = top + 4; y < bottom; y += 8) {
        const there = document.elementFromPoint(x, y);
        if (there && (e.contains(there) || there.contains(e)) && !there.closest('.coach')) return true;
      }
      return false;
    });
    return seen;
  }, selector);
