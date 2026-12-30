import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  a,
  button,
  dialog,
  expectTimes,
  failOnPageErrors,
  grip,
  inspect,
  list,
  pick,
  region,
  sample,
  stored,
  tab,
  tabTo,
  timeline,
  undo,
  type Tab,
} from './helpers';

failOnPageErrors();

const form = (page: Page) => region(page, 'Add statement');
const kind = (scope: Locator) => scope.locator('[data-kind]');
const news = (page: Page) => page.locator('.changes');

async function typeInto(page: Page, field: Locator, text: string) {
  await tabTo(page, field);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
}

/** Opens the form for a statement and says what sort it is, without a mouse. */
async function write(page: Page, about: string, how: string | null) {
  await tabTo(page, page.locator('#write'));
  await page.keyboard.press('Enter');
  const add = form(page);
  await expect(page.locator('#told')).toBeFocused();
  await tabTo(page, button(add, about), { limit: 4 });
  await page.keyboard.press('Enter');
  if (how) {
    await tabTo(page, kind(add), { limit: 3 });
    await pick(page, kind(add), how);
  }
  return add;
}

/** Moves to another of the three lists with the arrow keys. */
async function toList(page: Page, from: Tab, to: Tab) {
  await tabTo(page, page.getByRole('tab', { name: new RegExp(`^${from}`) }), { back: true });
  const wanted = page.getByRole('tab', { name: new RegExp(`^${to}`) });
  for (let i = 0; i < 2 && (await wanted.getAttribute('aria-selected')) !== 'true'; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[role=tab][aria-selected=true]')).toBeFocused();
  }
  await expect(wanted).toBeFocused();
}

test('builds a case with a clock, breaks it and repairs it from the keyboard alone', async ({ page }) => {
  await typeInto(page, page.locator('#new-event'), 'Door');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Delete event Door')).toBeVisible();
  await expect(page.locator('#new-event')).toBeFocused();
  await toList(page, 'Events', 'Clocks');
  await typeInto(page, page.locator('#new-clock'), 'Camera');
  await page.keyboard.press('Enter');
  await expect(page.locator('#new-clock')).toBeFocused();

  await toList(page, 'Clocks', 'Statements');
  let add = await write(page, 'A clock', null);
  await tabTo(page, list(add, 'Clock'), { limit: 3 });
  await pick(page, list(add, 'Clock'), 'Camera');
  await typeInto(page, add.getByLabel('Shown time'), '21:14');
  await tabTo(page, a(add), { limit: 3 });
  await pick(page, a(add), 'Door');
  await tabTo(page, add.getByRole('button', { name: 'Add statement' }), { limit: 4 });
  await page.keyboard.press('Enter');
  await expect(page.locator('#use-s1')).toBeChecked();
  await expect(page.locator('#write')).toBeFocused();

  const offset = async (from: string, to: string) => {
    await page.keyboard.press('Enter');
    add = form(page);
    await expect(page.locator('#told')).toBeFocused();
    await tabTo(page, button(add, 'A clock'), { limit: 4 });
    await page.keyboard.press('Enter');
    await tabTo(page, kind(add), { limit: 1 });
    await pick(page, kind(add), 'was fast or slow');
    await tabTo(page, list(add, 'Clock'), { limit: 1 });
    await pick(page, list(add, 'Clock'), 'Camera');
    await typeInto(page, add.getByLabel('Minutes', { exact: true }), from);
    await typeInto(page, add.getByLabel('And minutes'), to);
    await page.keyboard.press('Enter');
    await expect(page.locator('#write')).toBeFocused();
  };
  await offset('8', '12');
  await expectTimes(page, 'Door', 'Day 1 21:02 to Day 1 21:07');
  await expect(page.getByTestId('reading-s1')).toHaveAccessibleName(/By that clock alone: Day 1 21:02 to Day 1 21:07/);
  await offset('20', '25');
  await expect(news(page)).toContainText('The statements about Camera now disagree, so none of them is in use.');

  // From the notice under the list to the contradiction, and out again.
  await tabTo(page, button(page, 'See the contradiction'), { limit: 25 });
  await page.keyboard.press('Enter');
  await expect(region(page, 'Contradictions')).toBeFocused();
  const quick = region(page, 'Contradictions').locator('summary', { hasText: 'Switch one off without looking first' });
  await tabTo(page, quick, { limit: 10 });
  await page.keyboard.press('Enter');
  await tabTo(page, button(region(page, 'Contradictions'), 'Switch off s3'), { limit: 4 });
  await page.keyboard.press('Space');
  await expect(news(page)).toContainText('Done: disable s3. No contradictions are left.');
  await expect(page.locator('#dock')).toBeFocused();
  await expectTimes(page, 'Door', 'Day 1 21:02 to Day 1 21:07');
});

for (const name of ['Statements', 'Events', 'Clocks'] as const) {
  test(`reaches every control once, in reading order, with a visible outline: ${name}`, async ({ page }) => {
    await sample(page, /model railway/);
    await inspect(page, 'Hall camera');
    await tab(page, name);
    await page.locator('h1').evaluate((h1: HTMLElement) => {
      h1.tabIndex = -1;
      h1.focus();
    });
    const key = test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab';
    const seen: { region: string; name: string; id: string; marked: boolean; again: boolean }[] = [];
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press(key);
      const at = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement & { labels?: NodeListOf<HTMLElement> };
        if (!element || element === document.body) return null;
        const again = element.dataset.seen === 'yes';
        element.dataset.seen = 'yes';
        const outlined = (e: Element | null) =>
          e !== null && getComputedStyle(e).outlineStyle !== 'none' && parseFloat(getComputedStyle(e).outlineWidth) >= 2;
        const strokes = (e: Element | null) =>
          e !== null && getComputedStyle(e).opacity === '1' && getComputedStyle(e).stroke !== 'none' && parseFloat(getComputedStyle(e).strokeWidth) >= 2;
        const next = element.nextElementSibling;
        return {
          region: element.closest('header') ? 'header' : (element.closest('.evidence, .timeline, .dock')?.className ?? 'elsewhere'),
          name: element.getAttribute('aria-label') ?? element.labels?.[0]?.textContent ?? element.textContent ?? '',
          id: element.id,
          marked: outlined(element) || (next?.classList.contains('ring') ? strokes(next) : outlined(next)),
          again,
        };
      });
      if (!at || at.again) break;
      seen.push(at);
    }
    // Everything on the page that can take focus was reached.
    const missed = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, summary, [tabindex="0"]')]
        .filter((e) => e.dataset.seen !== 'yes' && e.getClientRects().length > 0 && e.tabIndex >= 0)
        .map((e) => e.outerHTML.slice(0, 100)),
    );
    expect(missed).toEqual([]);
    expect(seen.filter((s) => !s.marked).map((s) => s.name)).toEqual([]);
    expect(seen.filter((s) => !s.name.trim())).toEqual([]);
    // One block for each part of the page: focus never leaves one and comes back.
    const blocks = seen.filter((s, i) => s.region !== seen[i - 1]?.region).map((s) => s.region);
    expect(blocks).toEqual(['header', 'evidence', 'timeline', 'dock']);
  });
}

test('ties a refused clock name to its box', async ({ page }) => {
  await sample(page, /model railway/);
  await tab(page, 'Clocks');
  const box = page.locator('#new-clock');
  await box.focus();
  await page.keyboard.type('hall camera');
  await tabTo(page, button(page, 'Add clock'), { limit: 1 });
  await page.keyboard.press('Enter');
  await expect(box).toBeFocused();
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  await expect(box).toHaveAccessibleDescription(/There is already a clock called “hall camera”/);
  await expect(region(page, 'Clocks').getByRole('alert')).toContainText('There is already a clock');
  await page.keyboard.type(' two');
  await expect(box).not.toHaveAttribute('aria-invalid');
  await expect(region(page, 'Clocks').getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(button(page, 'hall camera two')).toBeVisible();
});

test('moves to the first bad field of a clock statement and says what is wrong', async ({ page }) => {
  await sample(page, /model railway/);
  await tab(page, 'Statements');
  const add = await write(page, 'A clock', 'was checked against the true time');
  await typeInto(page, add.getByLabel('Shown time'), '25:00');
  await typeInto(page, add.getByLabel('From time'), 'noon');
  await typeInto(page, add.getByLabel('To time'), '7');
  await tabTo(page, add.getByRole('button', { name: 'Add statement' }));
  await page.keyboard.press('Enter');
  await expect(list(add, 'Clock')).toBeFocused();
  await expect(list(add, 'Clock')).toHaveAccessibleDescription('Choose the clock.');
  for (const name of ['Clock', 'Shown time', 'From time', 'To time']) {
    await expect(add.getByRole('alert')).toContainText(name);
  }
  for (const name of ['Shown time', 'From time', 'To time']) {
    await expect(add.getByLabel(name)).toHaveAccessibleDescription(/HH:MM/);
  }
});

test('leads from a clock statement to the clocks list when there is no clock yet', async ({ page }) => {
  await typeInto(page, page.locator('#new-event'), 'Door');
  await page.keyboard.press('Enter');
  await toList(page, 'Events', 'Statements');
  await write(page, 'A clock', null);
  await tabTo(page, button(page, 'go to the Clocks list'));
  await page.keyboard.press('Enter');
  await expect(page.locator('#new-clock')).toBeFocused();
});

test('opens, follows and closes a clock, renames it and deletes it without losing focus', async ({ page }) => {
  await sample(page, /model railway/);
  const original = await stored(page);
  await tab(page, 'Clocks');
  const open = button(page, 'Signal box');
  await open.focus();
  await expect(open).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Space');
  await expect(open).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#dock')).toBeFocused();
  await tabTo(page, page.getByRole('group', { name: 'About Signal box' }).getByRole('button', { name: 'Go to s5' }), { limit: 12 });
  await page.keyboard.press('Enter');
  await expect(button(page, 'Edit statement s5')).toBeFocused();

  await tab(page, 'Clocks');
  await button(page, 'Rename clock Signal box').focus();
  await page.keyboard.press('Enter');
  const box = page.getByRole('form', { name: 'Rename Signal box' }).getByLabel('New name');
  await expect(box).toBeFocused();
  await page.keyboard.type('Lost');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Rename clock Signal box')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Signal cabin');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Rename clock Signal cabin')).toBeFocused();

  await tabTo(page, button(page, 'Delete clock Signal cabin'), { limit: 1 });
  await page.keyboard.press('Enter');
  await expect(button(page, 'Delete clock Ticket machine')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => stored(page)).toEqual(original);
});

test('edits a clock statement, announces what that does, and undoes and redoes it', async ({ page }) => {
  await sample(page, /model railway/);
  await expect(news(page)).toHaveAttribute('aria-live', 'polite');
  // Opening a case is not a change to it.
  await expect(news(page)).not.toContainText('now disagree');

  await tab(page, 'Statements');
  await button(page, 'Edit statement s8').focus();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('form', { name: 'Edit s8' });
  await expect(kind(editor)).toBeFocused();
  await typeInto(page, editor.getByLabel('Shown time'), '17:10');
  await page.keyboard.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(button(page, 'Edit statement s8')).toBeFocused();
  await expect(page.getByTestId('reading-s9').locator('.span')).toHaveCount(1);
  await expect(news(page)).toContainText('Done: edit s8.');

  await page.keyboard.press('ControlOrMeta+z');
  await expect(news(page)).toContainText('Undone: edit s8. This brought back a contradiction. The statements about Toy stall till now disagree');
  await expect(page.getByTestId('reading-s9').locator('.span')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(news(page)).toContainText('Redone: edit s8.');
  await expect(button(page, 'Edit statement s8')).toBeFocused();
});

test('tries, cancels and commits a time on a row with readings', async ({ page }) => {
  await sample(page, /model railway/);
  const handle = grip(page, 'Express derails');
  await button(page, 'Explain Express derails').focus();
  await tabTo(page, handle, { limit: 1 });
  await expect(page.locator('#handle-e2 + .ring')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuetext', /not possible/);
  await page.keyboard.press('Escape');
  await expect(handle).toHaveAttribute('aria-valuetext', /^A range, not one time: earliest Day 1 14:04, latest Day 1 14:07/);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('window-e2')).toHaveText('exactly Day 1 14:05');
  await expect(handle).toBeFocused();
});

test('confirms or backs out of a reset without a mouse', async ({ page }) => {
  await sample(page, /model railway/);
  const original = await stored(page);
  await tab(page, 'Statements');
  await button(page, 'Delete statement s1').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Edit statement s2')).toBeFocused();
  const edited = await stored(page);
  const askToReset = async () => {
    await page.locator('#case').focus();
    await page.keyboard.press('Enter');
    await tabTo(page, button(page, 'Reset this sample'), { limit: 6 });
    await page.keyboard.press('Enter');
    await expect(button(dialog(page), 'Discard my changes')).toBeFocused();
  };
  await askToReset();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('#case')).toBeFocused();
  expect(await stored(page)).toEqual(edited);
  await askToReset();
  await page.keyboard.press('Enter');
  expect(await stored(page)).toEqual(original);
  await expect(undo(page)).toBeFocused();
});

test('fits a clock’s table on a narrow screen, so none of it needs a mouse to scroll to', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await sample(page, /model railway/);
  await tab(page, 'Events');
  await button(page, 'Rename event Express derails').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('W'.repeat(60));
  await page.keyboard.press('Enter');
  await expect(button(page, `Rename event ${'W'.repeat(60)}`)).toBeFocused();
  await tab(page, 'Clocks');
  await button(page, 'Hall camera').focus();
  await page.keyboard.press('Enter');
  const table = page.getByRole('group', { name: 'About Hall camera' }).locator('.scroll');
  await expect(table).toContainText('W'.repeat(60));
  expect(await table.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
});
