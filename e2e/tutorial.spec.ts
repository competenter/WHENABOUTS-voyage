import { expect, test, type Page } from '@playwright/test';
import { button, dialog, failOnPageErrors, fits, inView, openFile, sample, shot, tab, tabTo, undo } from './helpers';

failOnPageErrors();

const coach = (page: Page) => page.getByRole('region', { name: 'Tutorial', exact: true });
const step = (page: Page) => coach(page).getByText(/^Tutorial, step/);
const next = (page: Page) => button(coach(page), 'Next').click();
const fromHelp = async (page: Page) => {
  await page.locator('#help').click();
  await button(page, 'Tutorial').click();
};
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('whenabouts.v1'));

const TITLES = [
  'What this is for',
  'What people said',
  'Every time that fits',
  'Add a statement',
  'Ask why',
  'Clocks can be wrong',
  'When people disagree',
  'Suppose someone is wrong',
  'That’s all of it',
];

test('is offered on the first screen and not forced', async ({ page }) => {
  await expect(coach(page)).toHaveCount(0);
  await expect(button(page, 'Take the tutorial')).toBeVisible();
  await page.locator('#new-event').fill('Bell');
  await page.locator('#new-event').press('Enter');
  await expect(button(page, 'Delete event Bell')).toBeVisible();
  await expect(coach(page)).toHaveCount(0);
});

test('is worked through by doing what it asks, in the real interface', async ({ page }) => {
  await button(page, 'Take the tutorial').click();
  await expect(page.locator('#coach')).toBeFocused();
  await expect(page.getByRole('banner')).toContainText('Practice case. Your own case is untouched');
  for (const title of TITLES.slice(0, 3)) {
    await expect(coach(page).getByRole('heading')).toHaveText(title);
    await next(page);
  }

  await expect(coach(page)).toContainText('Put in 30 and 45');
  await page.getByLabel('At least, minutes').fill('30');
  await page.getByLabel('At most, minutes').fill('45');
  await button(page, 'Add statement').click();
  await expect(coach(page)).toContainText('The fireworks now have times: 18:40 to 19:05.');
  await next(page);
  await expect(page.getByTestId('window-e3')).toHaveText('Day 1 18:40 to Day 1 19:05');

  await button(page, 'Explain Fireworks').click();
  await expect(coach(page)).toContainText('Its routes are under the timeline.');
  await expect(page.getByTestId('verdict')).toHaveText('Day 1 18:40 to Day 1 19:05');
  await next(page);

  await expect(page.getByTestId('window-e2')).toHaveText('Day 1 18:10 to Day 1 18:19');
  await expect(page.getByTestId('window-e3')).toHaveText('Day 1 18:46 to Day 1 18:49');
  await next(page);

  await expect(page.getByRole('region', { name: 'Contradictions' })).toContainText('They miss by 16 minutes');
  await next(page);

  await button(page, 'What if s5?').click();
  await expect(page.getByTestId('outcome')).toContainText('A contradiction remains without s5');
  await expect(coach(page)).toContainText('Then try the neighbour, s6.');
  await button(page, 'What if s6?').click();
  await expect(page.getByTestId('outcome')).toContainText('no contradiction is left');
  await expect(coach(page)).toContainText('That still doesn’t prove the neighbour wrong.');
  await next(page);

  await expect(step(page)).toHaveText('Tutorial, step 9 of 9');
  await button(coach(page), 'Start your own case').click();
  await expect(coach(page)).toHaveCount(0);
  await expect(page.locator('#new-event')).toBeFocused();
  expect(await saved(page)).toBeNull();
});

test('reaches the end by Next alone, and Back shows each step as it was', async ({ page }) => {
  await button(page, 'Take the tutorial').click();
  const state = () =>
    page.evaluate(() => ({
      words: document.querySelector('.coach')!.textContent,
      times: [...document.querySelectorAll('.range')].map((e) => e.textContent),
      dock: document.getElementById('dock')?.textContent,
      statements: [...document.querySelectorAll('.statements > li')].map((e) => e.id),
    }));
  const forwards = [];
  for (const [i, title] of TITLES.entries()) {
    await expect(coach(page).getByRole('heading')).toHaveText(title);
    await expect(step(page)).toHaveText(`Tutorial, step ${i + 1} of ${TITLES.length}`);
    forwards.push(await state());
    if (i < TITLES.length - 1) await next(page);
  }
  for (let i = TITLES.length - 2; i >= 0; i--) {
    await button(coach(page), 'Back').click();
    await expect(coach(page).getByRole('heading')).toHaveText(TITLES[i]!);
    await expect.poll(state).toEqual(forwards[i]);
  }
  await expect(button(coach(page), 'Back')).toHaveCount(0);
});

test('can do each task itself', async ({ page }) => {
  await button(page, 'Take the tutorial').click();
  for (let i = 0; i < TITLES.length - 1; i++) {
    const act = button(coach(page), 'Do it for me');
    for (let tries = 0; tries < 3 && (await act.isVisible()); tries++) await act.click();
    await expect(act).toHaveCount(0);
    await next(page);
  }
  await expect(button(coach(page), 'Start your own case')).toBeVisible();
});

test('leaves at any step, with the case, undo history and view as they were', async ({ page }) => {
  await sample(page, /missing teapot/);
  await tab(page, 'Events');
  const before = await saved(page);
  const last = await undo(page).getAttribute('title');
  for (let steps = 0; steps < TITLES.length; steps++) {
    await fromHelp(page);
    for (let i = 0; i < steps; i++) await next(page);
    await button(coach(page), steps === TITLES.length - 1 ? 'Close' : 'Skip the rest').click();
    await expect(coach(page)).toHaveCount(0);
    await expect(page.locator('#help')).toBeFocused();
    expect(await saved(page)).toBe(before);
    await expect(undo(page)).toHaveAttribute('title', last!);
    await expect(page.getByRole('tab', { name: /^Events/ })).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('banner')).toContainText('The missing teapot');
});

test('keeps a half-written statement while it runs', async ({ page }) => {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await page.locator('#write').click();
  await page.locator('#told').fill('Half a thought');
  await fromHelp(page);
  await next(page);
  await page.locator('#help').click();
  await button(page, 'Leave the tutorial').click();
  await expect(page.locator('#told')).toHaveValue('Half a thought');
});

test('ends with a reload, and never saves the practice case', async ({ page }) => {
  await sample(page, /lantern festival/);
  const before = await saved(page);
  await fromHelp(page);
  for (let i = 0; i < 6; i++) await next(page);
  expect(await saved(page)).toBe(before);
  await page.reload();
  await expect(coach(page)).toHaveCount(0);
  await expect(button(page, 'Explain First lantern')).toBeVisible();
  expect(await saved(page)).toBe(before);
});

test('can be finished from the keyboard', async ({ page }) => {
  await tabTo(page, button(page, 'Take the tutorial'));
  await page.keyboard.press('Enter');
  for (const title of TITLES.slice(0, -1)) {
    await expect(page.locator('#coach')).toHaveText(title);
    await expect(page.locator('#coach')).toBeFocused();
    await tabTo(page, button(coach(page), 'Next'), { limit: 3 });
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('#coach')).toBeFocused();
  await tabTo(page, button(coach(page), 'Start your own case'), { limit: 3 });
  await page.keyboard.press('Enter');
  await expect(page.locator('#new-event')).toBeFocused();
});

test('does not cover what it points at, or make the page scroll sideways', async ({ page }) => {
  await button(page, 'Take the tutorial').click();
  for (let i = 0; i < TITLES.length; i++) {
    const spots = page.locator('[data-spot]');
    await expect(spots.first()).toBeVisible();
    await expect.poll(() => inView(page, '[data-spot]')).toBe(true);
    await fits(page);
    await shot(page, `tutorial-${i + 1}.png`);
    if (i < TITLES.length - 1) await next(page);
  }
});

test('opens a file afterwards as if nothing had happened', async ({ page }) => {
  await fromHelp(page);
  await button(coach(page), 'Skip the rest').click();
  await openFile(page, JSON.stringify({ format: 'whenabouts', version: 1, events: [{ id: 'e1', name: 'Bell' }], statements: [] }));
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, 'Explain Bell')).toBeVisible();
});
