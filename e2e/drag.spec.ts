import { expect, test, type Locator, type Page } from '@playwright/test';
import { failOnPageErrors, grip, sample, tab, use, pane } from './helpers';

failOnPageErrors();

const value = async (handle: Locator, name = 'aria-valuenow') => Number(await handle.getAttribute(name));

async function openEnd(page: Page) {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await use(page, 's6').uncheck();
  await pane(page, 'timeline');
  return grip(page, 'Fireworks');
}

/** Drags the handle by this many pixels, or as far right as the window allows. */
async function pull(page: Page, handle: Locator, by?: number) {
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(by === undefined ? page.viewportSize()!.width - 1 : x + by, y, { steps: 5 });
  await page.mouse.up();
}

test('goes further with each drag where there is no latest limit', async ({ page }) => {
  const handle = await openEnd(page);
  const end = await value(handle, 'aria-valuemax');
  await pull(page, handle);
  expect(await value(handle)).toBe(end);
  expect(await value(handle, 'aria-valuemax')).toBeGreaterThan(end);
  await pull(page, handle);
  expect(await value(handle)).toBeGreaterThan(end);
});

test('does not move a far keyboard time when the handle is grabbed', async ({ page }) => {
  const handle = await openEnd(page);
  for (let i = 0; i < 30; i++) await handle.press('Shift+ArrowRight');
  const far = await value(handle);
  await pull(page, handle, -2);
  expect(far - (await value(handle))).toBeLessThan(15);
});

test('leaves the axis alone where there is a limit', async ({ page }) => {
  await sample(page, /lantern festival/);
  const handle = grip(page, 'Fireworks');
  const axis = [await value(handle, 'aria-valuemin'), await value(handle, 'aria-valuemax')];
  await pull(page, handle);
  await expect(handle).toHaveAttribute('aria-valuetext', /not possible/);
  expect([await value(handle, 'aria-valuemin'), await value(handle, 'aria-valuemax')]).toEqual(axis);
});
